'use client'
// Cash : le journal des sessions, leurs totaux, et l'ajout d'une session.
import { useMemo, useState, type FormEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { cashProfit } from '@/lib/tracker/stats'
import { dayText, durationText, euro, pnlClass, signedEuro, today } from '../_parts/format'
import { useTracker } from '../_parts/TrackerData'

const emptyForm = () => ({ date: today(), stakes: '', variant: 'NLH', location: 'online', buyIn: '', cashOut: '', minutes: '', notes: '' })
const LOCATION_LABEL: Record<string, string> = { online: 'En ligne', live: 'En salle' }

export default function TrackerCash() {
  const { sessions, addSession, removeSession } = useTracker()
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const totals = useMemo(() => {
    const profit = sessions.reduce((sum, session) => sum + cashProfit(session), 0)
    const minutes = sessions.reduce((sum, session) => sum + (session.duration ?? 0), 0)
    const won = sessions.filter((session) => cashProfit(session) > 0).length
    return { profit, minutes, won, hourly: minutes > 0 ? profit / (minutes / 60) : null }
  }, [sessions])

  const set = (key: keyof ReturnType<typeof emptyForm>) => (event: { target: { value: string } }) => setForm((previous) => ({ ...previous, [key]: event.target.value }))
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const buyIn = Number(form.buyIn.replace(',', '.'))
    const cashOut = Number(form.cashOut.replace(',', '.'))
    if (!form.date || !Number.isFinite(buyIn) || !Number.isFinite(cashOut) || form.buyIn === '' || form.cashOut === '' || buyIn < 0 || cashOut < 0) {
      setError('Indique la date, la cave et le montant de sortie.')
      return
    }
    setBusy(true)
    setError('')
    // Les montants de cash sont enregistrés en euros entiers
    const failure = await addSession({
      date: form.date, stakes: form.stakes.trim() || 'Cash', variant: form.variant, location: form.location,
      buy_in: Math.round(buyIn), cash_out: Math.round(cashOut), duration: form.minutes ? Math.max(0, Math.round(Number(form.minutes))) : null, notes: form.notes.trim() || null,
    })
    setBusy(false)
    if (failure) { setError(failure); return }
    setForm(emptyForm())
    setAdding(false)
  }
  const remove = async (id: string) => { const failure = await removeSession(id); setError(failure ?? '') }

  return (
    <>
      <section className="tk-section" aria-labelledby="tk-cash">
        <div className="tk-section-head">
          <h2 id="tk-cash" className="t-heading">Sessions de cash</h2>
          {!adding && <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => setAdding(true)}><Plus size={14} aria-hidden="true" /> Ajouter une session</button>}
        </div>

        {adding && (
          <form className="tk-form" onSubmit={submit}>
            <label className="ui-field"><span className="ui-field-label">Date</span><input className="ui-input" type="date" required value={form.date} max={today()} onChange={set('date')} /></label>
            <label className="ui-field"><span className="ui-field-label">Limite</span><input className="ui-input" placeholder="25NL" value={form.stakes} onChange={set('stakes')} /></label>
            <label className="ui-field"><span className="ui-field-label">Cave, en euros</span><input className="ui-input" inputMode="decimal" required value={form.buyIn} onChange={set('buyIn')} /></label>
            <label className="ui-field"><span className="ui-field-label">Sortie, en euros</span><input className="ui-input" inputMode="decimal" required value={form.cashOut} onChange={set('cashOut')} /></label>
            <label className="ui-field"><span className="ui-field-label">Variante</span>
              <select className="ui-input" value={form.variant} onChange={set('variant')}><option value="NLH">Hold’em no limit</option><option value="PLO">Omaha pot limit</option></select>
            </label>
            <label className="ui-field"><span className="ui-field-label">Lieu</span>
              <select className="ui-input" value={form.location} onChange={set('location')}><option value="online">En ligne</option><option value="live">En salle</option></select>
            </label>
            <label className="ui-field"><span className="ui-field-label">Durée, en minutes</span><input className="ui-input" inputMode="numeric" value={form.minutes} onChange={set('minutes')} /></label>
            <label className="ui-field"><span className="ui-field-label">Note</span><input className="ui-input" value={form.notes} onChange={set('notes')} /></label>
            <div className="tk-form-actions">
              <button type="button" className="ui-btn ui-btn-secondary" onClick={() => { setAdding(false); setError('') }}>Annuler</button>
              <button type="submit" className="ui-btn ui-btn-primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer la session'}</button>
            </div>
          </form>
        )}
        {error && <p className="ui-field-error" role="alert">{error}</p>}

        {sessions.length === 0 ? (
          <p className="t-2 tk-chart-empty">Aucune session notée. Ajoute ta première session pour suivre ton cash à côté de tes tournois.</p>
        ) : (
          <>
            <dl className="tk-kpis">
              <div className="tk-kpi"><dt>Profit</dt><dd className={pnlClass(totals.profit)}>{signedEuro(totals.profit, 0)}</dd><span className="tk-kpi-sub">{sessions.length} {sessions.length > 1 ? 'sessions' : 'session'}</span></div>
              <div className="tk-kpi"><dt>Sessions gagnantes</dt><dd>{totals.won} sur {sessions.length}</dd></div>
              <div className="tk-kpi"><dt>Temps de jeu</dt><dd>{durationText(totals.minutes * 60)}</dd></div>
              <div className="tk-kpi"><dt>Gain horaire</dt><dd className={pnlClass(totals.hourly ?? 0)}>{totals.hourly === null ? '—' : signedEuro(totals.hourly)}</dd></div>
            </dl>
            <div className="tk-scroll">
              <table className="tk-table">
                <thead><tr><th>Date</th><th>Limite</th><th>Lieu</th><th className="r">Cave</th><th className="r">Sortie</th><th className="r">Durée</th><th className="r">Résultat</th><th><span className="sr">Actions</span></th></tr></thead>
                <tbody>
                  {sessions.map((session) => {
                    const profit = cashProfit(session)
                    return (
                      <tr key={session.id}>
                        <td className="dim">{dayText(session.date)}</td>
                        <td className="name" title={session.notes ?? undefined}>{[session.stakes, session.variant].filter(Boolean).join(' · ') || 'Cash'}</td>
                        <td className="dim">{LOCATION_LABEL[session.location ?? ''] ?? session.location ?? '—'}</td>
                        <td className="r">{euro(Number(session.buy_in), 0)}</td>
                        <td className="r">{euro(Number(session.cash_out), 0)}</td>
                        <td className="r dim">{durationText((session.duration ?? 0) * 60)}</td>
                        <td className={`r ${pnlClass(profit)}`}>{signedEuro(profit, 0)}</td>
                        <td className="r"><button type="button" className="tk-icon" aria-label={`Supprimer la session du ${dayText(session.date)}`} onClick={() => remove(session.id)}><Trash2 size={14} aria-hidden="true" /></button></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </>
  )
}
