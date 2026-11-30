'use client'
// Fiche d'un élève : ses chiffres, les notes privées du coach, ses séances et ses achats.
import Link from 'next/link'
import { use, useEffect, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import FourAcesLoader from '@/components/FourAcesLoader'
import { NOTE_MAX_LENGTH } from '@/lib/constants'
import { CoachAvatar } from '../../../CoachAccountMenu'
import { SESSION_STATUS, formationOf, purchaseAmount } from '../students'
import { dateTimeText, dayText, euro, useStudents } from '../useStudents'
import '../students.css'

const SAVE_DELAY = 800
type NoteState = 'idle' | 'saving' | 'saved' | 'error' | 'unavailable'
const NOTE_LABEL: Record<NoteState, string> = { idle: '', saving: 'Enregistrement…', saved: 'Enregistré', error: 'Non enregistré. Vérifie ta connexion.', unavailable: 'Tes notes n’ont pas pu se charger. Recharge la page avant d’écrire.' }

/** Notes privées du coach sur l'élève, enregistrées toutes seules un instant après la frappe. */
function PrivateNotes({ studentId }: { studentId: string }) {
  const [text, setText] = useState('')
  const [ready, setReady] = useState(false)
  const [state, setState] = useState<NoteState>('idle')
  const timer = useRef<number | null>(null)

  useEffect(() => {
    let alive = true
    fetch(`/api/coach/student-notes?student_id=${studentId}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((body: { content?: string }) => { if (alive) { setText(body.content ?? ''); setReady(true) } })
      .catch(() => { if (alive) setState('unavailable') })
    return () => { alive = false; if (timer.current) window.clearTimeout(timer.current) }
  }, [studentId])

  const change = (value: string) => {
    setText(value)
    setState('saving')
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      try {
        const response = await fetch('/api/coach/student-notes', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ student_id: studentId, content: value }) })
        setState(response.ok ? 'saved' : 'error')
      } catch {
        setState('error')
      }
    }, SAVE_DELAY)
  }

  return (
    <div className="cs-notes">
      <label className="sr" htmlFor="cs-notes">Notes privées</label>
      <textarea id="cs-notes" className="ui-input" rows={6} maxLength={NOTE_MAX_LENGTH} disabled={!ready} value={text}
        placeholder="Ses objectifs, ses fuites, ce que vous avez travaillé. Lui ne voit pas ces notes." onChange={(event) => change(event.target.value)} />
      <p className={state === 'error' || state === 'unavailable' ? 'ui-field-error' : 'cs-notes-state'} role="status">{NOTE_LABEL[state]}</p>
    </div>
  )
}

export default function CoachStudentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { loading, error, students } = useStudents()

  if (loading) return <FourAcesLoader fullPage={false} />
  const student = students.find((candidate) => candidate.id === id)

  if (!student) {
    return (
      <div className="cs">
        <Link href="/coach/students" className="cs-back"><ArrowLeft size={14} aria-hidden="true" /> Tous les élèves</Link>
        <div className="cs-empty">
          <p className="t-heading">{error ? 'Chargement impossible' : 'Élève introuvable'}</p>
          <p className="t-2">{error || 'Cet élève n’a ni achat ni séance chez toi.'}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="cs">
      <Link href="/coach/students" className="cs-back"><ArrowLeft size={14} aria-hidden="true" /> Tous les élèves</Link>
      <header className="cs-head">
        <div className="cs-who">
          <CoachAvatar url={student.avatarUrl} name={student.username} size={56} />
          <div>
            <h1 className="t-title">{student.username}</h1>
            <p className="t-2">{student.firstSeenAt ? `Élève depuis le ${dayText(student.firstSeenAt)}` : 'Élève'}</p>
          </div>
        </div>
        <div className="cs-actions">
          <Link href={`/coach/messages?student_id=${student.id}`} className="ui-btn ui-btn-primary ui-btn-sm">Lui écrire</Link>
          <Link href="/coach/agenda" className="ui-btn ui-btn-secondary ui-btn-sm">Voir l’agenda</Link>
        </div>
      </header>

      <dl className="cs-kpis">
        <div><dt>Prochaine séance</dt><dd className="cs-kpi-text">{student.nextSessionAt ? dateTimeText(student.nextSessionAt) : 'Aucune prévue'}</dd></div>
        <div><dt>Séances terminées</dt><dd>{student.completed}</dd></div>
        <div><dt>Achats</dt><dd>{student.purchases.length}</dd></div>
        <div><dt>Total payé</dt><dd>{euro(student.spent)}</dd></div>
      </dl>

      <section className="cs-section" aria-labelledby="cs-notes-title">
        <h2 id="cs-notes-title" className="t-heading">Notes privées</h2>
        <PrivateNotes studentId={student.id} />
      </section>

      <section className="cs-section" aria-labelledby="cs-sessions">
        <h2 id="cs-sessions" className="t-heading">Séances</h2>
        {student.sessions.length === 0 ? (
          <p className="cs-none t-2">Aucune séance avec cet élève pour l’instant.</p>
        ) : (
          <ul className="cs-list">
            {student.sessions.map((session) => (
              <li key={session.id} className="cs-item">
                <div className="cs-item-main">
                  <b>{session.scheduled_at ? dateTimeText(session.scheduled_at) : 'Créneau pas encore choisi'}</b>
                  <span>{session.formation?.title ?? 'Coaching'}</span>
                  {session.notes ? <p className="cs-item-notes">{session.notes}</p> : null}
                </div>
                <span className="cs-status" data-status={session.status}>{SESSION_STATUS[session.status] ?? session.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="cs-section" aria-labelledby="cs-purchases">
        <h2 id="cs-purchases" className="t-heading">Achats</h2>
        {student.purchases.length === 0 ? (
          <p className="cs-none t-2">Aucun achat de contenu.</p>
        ) : (
          <ul className="cs-list">
            {student.purchases.map((purchase) => (
              <li key={purchase.id} className="cs-item">
                <div className="cs-item-main">
                  <b>{formationOf(purchase)?.title ?? 'Contenu'}</b>
                  <span>{dayText(purchase.created_at)}</span>
                </div>
                <span className="num">{euro(purchaseAmount(purchase))}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
