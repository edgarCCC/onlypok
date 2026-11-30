'use client'
// Bankroll : d'où elle vient, sa courbe, la bankroll de départ, les dépôts et les retraits.
import { useMemo, useState, type FormEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { computeBankroll, transactionDelta } from '@/lib/tracker/stats'
import { dayText, euro, pnlClass, signedEuro, today } from '../_parts/format'
import LineChart from '../_parts/LineChart'
import { useTracker } from '../_parts/TrackerData'

const emptyForm = () => ({ type: 'deposit' as 'deposit' | 'withdrawal', date: today(), amount: '', notes: '' })

export default function TrackerBankroll() {
  const { tournaments, sessions, transactions, initialBankroll, saveInitialBankroll, addTransaction, removeTransaction } = useTracker()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const bankroll = useMemo(() => computeBankroll({ initial: initialBankroll, tournaments, sessions, transactions }), [initialBankroll, tournaments, sessions, transactions])

  const saveInitial = async (event: FormEvent) => {
    event.preventDefault()
    const value = Number(draft.replace(',', '.'))
    if (!Number.isFinite(value) || value < 0) { setError('Indique un montant positif.'); return }
    setBusy(true)
    const failure = await saveInitialBankroll(Math.round(value * 100) / 100)
    setBusy(false)
    setError(failure ?? '')
    if (!failure) setEditing(false)
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const amount = Number(form.amount.replace(',', '.'))
    if (!form.date || !Number.isFinite(amount) || amount <= 0) { setError('Indique la date et un montant supérieur à zéro.'); return }
    setBusy(true)
    setError('')
    const failure = await addTransaction({ date: form.date, type: form.type, amount: Math.round(amount * 100) / 100, notes: form.notes.trim() || null })
    setBusy(false)
    if (failure) { setError(failure); return }
    setForm(emptyForm())
    setAdding(false)
  }
  const remove = async (id: string) => { const failure = await removeTransaction(id); setError(failure ?? '') }

  return (
    <>
      <section className="tk-section" aria-labelledby="tk-br">
        <h2 id="tk-br" className="t-heading">Ta bankroll</h2>
        <div className="tk-hero">
          <div>
            <p className="tk-hero-num">{euro(bankroll.current, 0)}</p>
            <p className="tk-hero-sub">Le jeu t’a rapporté <b className={pnlClass(bankroll.played)}>{signedEuro(bankroll.played, 0)}</b></p>
            <dl className="tk-lines">
              <div><dt>Départ</dt><dd>{euro(bankroll.initial)}</dd></div>
              <div><dt>Tournois</dt><dd className={pnlClass(bankroll.tournaments)}>{signedEuro(bankroll.tournaments)}</dd></div>
              <div><dt>Cash</dt><dd className={pnlClass(bankroll.cash)}>{signedEuro(bankroll.cash)}</dd></div>
              <div><dt>Dépôts moins retraits</dt><dd>{signedEuro(bankroll.transfers)}</dd></div>
              <div className="is-total"><dt>Aujourd’hui</dt><dd>{euro(bankroll.current)}</dd></div>
            </dl>
          </div>
          <LineChart points={bankroll.curve} baseline={bankroll.initial} label="Bankroll" />
        </div>
      </section>

      <section className="tk-section" aria-labelledby="tk-start">
        <div className="tk-section-head">
          <h2 id="tk-start" className="t-heading">Bankroll de départ</h2>
          {!editing && <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => { setDraft(String(initialBankroll)); setEditing(true) }}>Modifier</button>}
        </div>
        {editing ? (
          <form className="tk-form" onSubmit={saveInitial}>
            <label className="ui-field wide"><span className="ui-field-label">Ce que tu avais avant ton premier tournoi suivi, en euros</span><input className="ui-input" inputMode="decimal" autoFocus value={draft} onChange={(event) => setDraft(event.target.value)} /></label>
            <div className="tk-form-actions">
              <button type="button" className="ui-btn ui-btn-secondary" onClick={() => { setEditing(false); setError('') }}>Annuler</button>
              <button type="submit" className="ui-btn ui-btn-primary" disabled={busy}>Enregistrer</button>
            </div>
          </form>
        ) : (
          <p className="t-2"><b style={{ color: 'var(--text)' }}>{euro(initialBankroll)}</b>. C’est le point de départ de la courbe : tout le reste s’y ajoute.</p>
        )}
      </section>

      <section className="tk-section" aria-labelledby="tk-moves">
        <div className="tk-section-head">
          <h2 id="tk-moves" className="t-heading">Dépôts et retraits</h2>
          {!adding && <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => setAdding(true)}><Plus size={14} aria-hidden="true" /> Ajouter un mouvement</button>}
        </div>
        {adding && (
          <form className="tk-form" onSubmit={submit}>
            <label className="ui-field"><span className="ui-field-label">Type</span>
              <select className="ui-input" value={form.type} onChange={(event) => setForm((previous) => ({ ...previous, type: event.target.value as 'deposit' | 'withdrawal' }))}><option value="deposit">Dépôt</option><option value="withdrawal">Retrait</option></select>
            </label>
            <label className="ui-field"><span className="ui-field-label">Date</span><input className="ui-input" type="date" required max={today()} value={form.date} onChange={(event) => setForm((previous) => ({ ...previous, date: event.target.value }))} /></label>
            <label className="ui-field"><span className="ui-field-label">Montant, en euros</span><input className="ui-input" inputMode="decimal" required value={form.amount} onChange={(event) => setForm((previous) => ({ ...previous, amount: event.target.value }))} /></label>
            <label className="ui-field"><span className="ui-field-label">Note</span><input className="ui-input" value={form.notes} onChange={(event) => setForm((previous) => ({ ...previous, notes: event.target.value }))} /></label>
            <div className="tk-form-actions">
              <button type="button" className="ui-btn ui-btn-secondary" onClick={() => { setAdding(false); setError('') }}>Annuler</button>
              <button type="submit" className="ui-btn ui-btn-primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
            </div>
          </form>
        )}
        {error && <p className="ui-field-error" role="alert">{error}</p>}
        {transactions.length === 0 ? (
          <p className="t-2 tk-chart-empty">Aucun dépôt ni retrait noté. Sans eux, la bankroll ne suit que tes résultats de jeu.</p>
        ) : (
          <div className="tk-scroll">
            <table className="tk-table">
              <thead><tr><th>Date</th><th>Type</th><th>Note</th><th className="r">Montant</th><th><span className="sr">Actions</span></th></tr></thead>
              <tbody>
                {transactions.map((transaction) => (
                  <tr key={transaction.id}>
                    <td className="dim">{dayText(transaction.date)}</td>
                    <td>{transaction.type === 'deposit' ? 'Dépôt' : 'Retrait'}</td>
                    <td className="name dim">{transaction.notes || '—'}</td>
                    <td className="r">{signedEuro(transactionDelta(transaction))}</td>
                    <td className="r"><button type="button" className="tk-icon" aria-label={`Supprimer le mouvement du ${dayText(transaction.date)}`} onClick={() => remove(transaction.id)}><Trash2 size={14} aria-hidden="true" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}
