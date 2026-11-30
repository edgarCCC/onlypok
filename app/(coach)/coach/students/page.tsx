'use client'
// Élèves : la liste, avec une recherche. Chaque ligne mène à la fiche de l'élève.
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import FourAcesLoader from '@/components/FourAcesLoader'
import { CoachAvatar } from '../../CoachAccountMenu'
import { searchStudents } from './students'
import { dateTimeText, dayText, euro, useStudents } from './useStudents'
import './students.css'

export default function CoachStudents() {
  const { loading, error, students } = useStudents()
  const [query, setQuery] = useState('')
  const shown = useMemo(() => searchStudents(students, query), [students, query])

  if (loading) return <FourAcesLoader fullPage={false} />

  const withSession = students.filter((student) => student.nextSessionAt).length
  const completed = students.reduce((sum, student) => sum + student.completed, 0)

  return (
    <div className="cs">
      <header className="cs-head">
        <div>
          <h1 className="t-title">Élèves</h1>
          <p className="t-2">
            {students.length === 0 ? 'Personne pour l’instant.' : `${students.length} ${students.length > 1 ? 'élèves' : 'élève'}, ${withSession} avec une séance à venir, ${completed} ${completed > 1 ? 'séances terminées' : 'séance terminée'}.`}
          </p>
        </div>
        {students.length > 0 && (
          <label className="cs-search">
            <Search size={15} aria-hidden="true" />
            <span className="sr">Rechercher un élève</span>
            <input type="search" placeholder="Rechercher un élève" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
        )}
      </header>

      {error && <p className="ui-field-error" role="alert">{error}</p>}

      {students.length === 0 && !error ? (
        <div className="cs-empty">
          <p className="t-heading">Pas encore d’élève</p>
          <p className="t-2">Dès qu’un joueur achète un de tes contenus ou réserve une séance, il apparaît ici avec son historique.</p>
          <div className="cs-actions">
            <Link href="/coach/formations" className="ui-btn ui-btn-secondary">Mes contenus</Link>
            <Link href="/coach/agenda?tab=availability" className="ui-btn ui-btn-secondary">Ouvrir des créneaux</Link>
          </div>
        </div>
      ) : shown.length === 0 ? (
        <p className="cs-none t-2">Aucun élève ne correspond à « {query} ».</p>
      ) : (
        <ul className="cs-list">
          {shown.map((student) => (
            <li key={student.id}>
              <Link href={`/coach/students/${student.id}`} className="cs-row">
                <CoachAvatar url={student.avatarUrl} name={student.username} size={40} />
                <span className="cs-row-main">
                  <b>{student.username}</b>
                  <span>{student.sessions.length} {student.sessions.length > 1 ? 'séances' : 'séance'} · {student.purchases.length} {student.purchases.length > 1 ? 'achats' : 'achat'}</span>
                </span>
                <span className="cs-row-next">
                  {student.nextSessionAt ? <><b>Prochaine séance</b><span>{dateTimeText(student.nextSessionAt)}</span></> : <><b className="dim">Dernière activité</b><span>{student.lastActivityAt ? dayText(student.lastActivityAt) : '—'}</span></>}
                </span>
                <span className="cs-row-num num">{euro(student.spent)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
