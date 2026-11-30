'use client'
// Les données du tracker, chargées une fois pour les quatre écrans : tournois, sessions de cash, dépôts et retraits, bankroll de départ.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { createClient } from '@/lib/supabase/client'
import { MISSING_TABLE, fromRow, savePositionStats, toRow, type CashSession, type PositionCounts, type Played, type TournamentRow, type Transaction } from '@/lib/tracker/stats'
import type { Tournament } from '@/lib/tracker/types'

type Status = 'loading' | 'signed-out' | 'ready' | 'error'
/** Stats par position : à part, pour qu'une table absente (sql/tracker-positions.sql pas encore passé) ne bloque rien. */
export interface PositionData { status: 'loading' | 'ready' | 'missing' | 'error'; rows: PositionCounts[] }
export interface NewSession { date: string; stakes: string; variant: string; location: string; buy_in: number; cash_out: number; duration: number | null; notes: string | null }
export interface NewTransaction { date: string; type: 'deposit' | 'withdrawal'; amount: number; notes: string | null }

interface TrackerState {
  status: Status
  tournaments: Played[]
  sessions: CashSession[]
  transactions: Transaction[]
  initialBankroll: number
  positions: PositionData
  /** Enregistre des tournois lus dans des fichiers. Renvoie un message d'erreur, ou `null` si tout s'est bien passé. */
  saveTournaments: (list: readonly Tournament[]) => Promise<string | null>
  addSession: (session: NewSession) => Promise<string | null>
  removeSession: (id: string) => Promise<string | null>
  addTransaction: (transaction: NewTransaction) => Promise<string | null>
  removeTransaction: (id: string) => Promise<string | null>
  saveInitialBankroll: (value: number) => Promise<string | null>
}

const TrackerContext = createContext<TrackerState | null>(null)

/* PostgREST plafonne chaque réponse à 1 000 lignes : on lit page par page, avec un tri stable. */
const PAGE = 1000
/* Un envoi trop gros dépasse la taille de requête acceptée : les tournois partent par lots. */
const SAVE_BATCH = 500
const ROW_COLUMNS = 'id, tournament_id, tournament_name, room, date, buy_in_prize, buy_in_bounty, buy_in_rake, buy_in_total, placement, total_players, prize_pool, prize_won, bounties_won, net_profit, duration_secs, hands_played, vpip_pct, pfr_pct, three_bet_pct, type, speed, hero_name'
const POSITION_COLUMNS = 'position, table_size, format, played_on, hands, vpip, pfr, threebet_opp, threebet, steal_opp, steal'
const SAVE_ERROR = 'L’enregistrement a échoué. Vérifie ta connexion et réessaie.'

export function TrackerProvider({ children }: { children: ReactNode }) {
  const supabase = useMemo(() => createClient(), [])
  const [status, setStatus] = useState<Status>('loading')
  const [userId, setUserId] = useState<string | null>(null)
  const [tournaments, setTournaments] = useState<Played[]>([])
  const [sessions, setSessions] = useState<CashSession[]>([])
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [initialBankroll, setInitialBankroll] = useState(0)
  const [positions, setPositions] = useState<PositionData>({ status: 'loading', rows: [] })

  const loadTournaments = useCallback(async (id: string): Promise<Played[]> => {
    const rows: TournamentRow[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase.from('tournament_results').select(ROW_COLUMNS).eq('user_id', id)
        .order('date', { ascending: false }).order('id', { ascending: false }).range(from, from + PAGE - 1)
      if (error) throw new Error(error.message)
      const page = (data ?? []) as TournamentRow[]
      rows.push(...page)
      if (page.length < PAGE) break
    }
    return rows.map(fromRow)
  }, [supabase])

  const loadPositions = useCallback(async (id: string) => {
    const rows: PositionCounts[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase.from('tracker_position_stats').select(POSITION_COLUMNS).eq('user_id', id)
        .order('played_on').order('tournament_id').order('position').order('table_size').range(from, from + PAGE - 1)
      if (error) {
        const missing = Boolean(error.code && MISSING_TABLE.has(error.code))
        if (!missing) console.error('[tracker] stats par position', error.message)
        setPositions({ status: missing ? 'missing' : 'error', rows: [] })
        return
      }
      const page = (data ?? []) as PositionCounts[]
      rows.push(...page)
      if (page.length < PAGE) break
    }
    setPositions({ status: 'ready', rows })
  }, [supabase])

  useEffect(() => {
    let alive = true
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!alive) return
      if (!user) { setStatus('signed-out'); return }
      setUserId(user.id)
      void loadPositions(user.id).catch(() => { if (alive) setPositions({ status: 'error', rows: [] }) })
      try {
        const [list, sessionsRes, transactionsRes, settingsRes] = await Promise.all([
          loadTournaments(user.id),
          supabase.from('tracker_sessions').select('id, date, stakes, variant, location, buy_in, cash_out, duration, notes').eq('user_id', user.id).order('date', { ascending: false }),
          supabase.from('tracker_transactions').select('id, date, type, amount, notes').eq('user_id', user.id).order('date', { ascending: false }),
          supabase.from('tracker_settings').select('initial_bankroll').eq('user_id', user.id).maybeSingle(),
        ])
        if (!alive) return
        if (sessionsRes.error) throw new Error(sessionsRes.error.message)
        // Dépôts et bankroll de départ : une erreur ici ne doit pas cacher les tournois
        if (transactionsRes.error) console.error('[tracker] dépôts et retraits', transactionsRes.error.message)
        if (settingsRes.error) console.error('[tracker] réglages', settingsRes.error.message)
        setTournaments(list)
        setSessions((sessionsRes.data ?? []) as CashSession[])
        setTransactions((transactionsRes.data ?? []) as Transaction[])
        setInitialBankroll(Number((settingsRes.data as { initial_bankroll?: number | string } | null)?.initial_bankroll) || 0)
        setStatus('ready')
      } catch (error) {
        console.error('[tracker] chargement', error instanceof Error ? error.message : error)
        if (alive) setStatus('error')
      }
    }
    void load()
    return () => { alive = false }
  }, [supabase, loadTournaments, loadPositions])

  const saveTournaments = useCallback(async (list: readonly Tournament[]) => {
    if (!userId) return SAVE_ERROR
    const rows = list.map((tournament) => toRow(tournament, userId))
    for (let from = 0; from < rows.length; from += SAVE_BATCH) {
      const { error } = await supabase.from('tournament_results').upsert(rows.slice(from, from + SAVE_BATCH), { onConflict: 'user_id,tournament_id' })
      if (error) { console.error('[tracker] import', error.message); return SAVE_ERROR }
    }
    // Après les tournois (clé étrangère) ; n'échoue jamais, même si la table n'est pas encore créée
    await savePositionStats(supabase, list, userId)
    void loadPositions(userId).catch(() => setPositions({ status: 'error', rows: [] }))
    try { setTournaments(await loadTournaments(userId)) } catch { return 'Les tournois sont enregistrés. Recharge la page pour les voir.' }
    return null
  }, [supabase, userId, loadTournaments, loadPositions])

  const addSession = useCallback(async (session: NewSession) => {
    if (!userId) return SAVE_ERROR
    const { data, error } = await supabase.from('tracker_sessions').insert({ user_id: userId, ...session }).select('id, date, stakes, variant, location, buy_in, cash_out, duration, notes').single()
    if (error || !data) { console.error('[tracker] session', error?.message); return SAVE_ERROR }
    setSessions((previous) => [data as CashSession, ...previous].sort((a, b) => b.date.localeCompare(a.date)))
    return null
  }, [supabase, userId])

  const removeSession = useCallback(async (id: string) => {
    const { error } = await supabase.from('tracker_sessions').delete().eq('id', id)
    if (error) { console.error('[tracker] session', error.message); return 'La suppression a échoué. Réessaie.' }
    setSessions((previous) => previous.filter((session) => session.id !== id))
    return null
  }, [supabase])

  const addTransaction = useCallback(async (transaction: NewTransaction) => {
    if (!userId) return SAVE_ERROR
    const { data, error } = await supabase.from('tracker_transactions').insert({ user_id: userId, ...transaction }).select('id, date, type, amount, notes').single()
    if (error || !data) { console.error('[tracker] mouvement', error?.message); return SAVE_ERROR }
    setTransactions((previous) => [data as Transaction, ...previous].sort((a, b) => b.date.localeCompare(a.date)))
    return null
  }, [supabase, userId])

  const removeTransaction = useCallback(async (id: string) => {
    const { error } = await supabase.from('tracker_transactions').delete().eq('id', id)
    if (error) { console.error('[tracker] mouvement', error.message); return 'La suppression a échoué. Réessaie.' }
    setTransactions((previous) => previous.filter((transaction) => transaction.id !== id))
    return null
  }, [supabase])

  const saveInitialBankroll = useCallback(async (value: number) => {
    if (!userId) return SAVE_ERROR
    const { error } = await supabase.from('tracker_settings').upsert({ user_id: userId, initial_bankroll: value, updated_at: new Date().toISOString() })
    if (error) { console.error('[tracker] bankroll de départ', error.message); return SAVE_ERROR }
    setInitialBankroll(value)
    return null
  }, [supabase, userId])

  const value = useMemo<TrackerState>(() => ({
    status, tournaments, sessions, transactions, initialBankroll, positions,
    saveTournaments, addSession, removeSession, addTransaction, removeTransaction, saveInitialBankroll,
  }), [status, tournaments, sessions, transactions, initialBankroll, positions, saveTournaments, addSession, removeSession, addTransaction, removeTransaction, saveInitialBankroll])

  return <TrackerContext.Provider value={value}>{children}</TrackerContext.Provider>
}

export function useTracker(): TrackerState {
  const state = useContext(TrackerContext)
  if (!state) throw new Error('useTracker doit être appelé sous TrackerProvider')
  return state
}
