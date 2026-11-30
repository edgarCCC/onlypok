'use client'
// Bilan d'une série du drill : le score, les mains à revoir, et la suite. Partagé par le trainer et par le module du hero de la landing.
import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { cx } from '@/lib/cx'

/** Une main jouée, telle que le bilan de série la liste. */
export interface SummaryRow { hand: string; where: string; userAction: string; correctAction: string; pts: number }

export interface SummaryPitch { title: string; text: string }
interface SummaryProps {
  results: SummaryRow[]
  count: number
  onReplay: () => void
  onOpenSettings?: () => void
  /** Fin de série : un lien vers la suite à la place de « Réglages » (landing : créer un compte). */
  cta?: { href: string; label: string }
  /** Ce que la série dit au joueur, selon son score (landing). */
  pitch?: (good: number, count: number) => SummaryPitch
}

export default function Summary({ results, count, onReplay, onOpenSettings, cta, pitch }: SummaryProps) {
  const good = results.filter((result) => result.pts > 0).length
  const errors = results.filter((result) => result.userAction !== result.correctAction && result.pts < 1)
  const headline = `${Math.round((good / Math.max(1, results.length)) * 100)} %`
  const message = pitch?.(good, count)
  const rootRef = useRef<HTMLDivElement>(null)

  // Le bouton « Voir le résultat » vient de disparaître avec la dernière main : le bilan reprend le focus, sauf si le joueur est déjà ailleurs dans la page.
  useEffect(() => {
    if (document.activeElement === null || document.activeElement === document.body) rootRef.current?.focus({ preventScroll: true })
  }, [])

  return (
    <div ref={rootRef} className="tr-summary" role="region" aria-label="Résultat de la série" tabIndex={-1}>
      <header>
        <p className="t-caps">Série terminée</p>
        <p className={cx('tr-summary-num', good === count && 'is-perfect')}>{headline}</p>
        <p className="t-2">{good} justes sur {count} mains</p>
      </header>
      {message && (
        <div className="tr-pitch">
          <p className="tr-pitch-title">{message.title}</p>
          <p className="t-2">{message.text}</p>
        </div>
      )}
      {errors.length > 0 ? (
        <table className="tr-table-data">
          <caption className="t-caps">À revoir</caption>
          <thead><tr><th scope="col">Main</th><th scope="col">Spot</th><th scope="col">Ta réponse</th><th scope="col">La range</th></tr></thead>
          <tbody>
            {errors.map((row, i) => (
              <tr key={i}>
                <th scope="row">{row.hand}</th>
                <td>{row.where}</td>
                <td className="tr-cell-wrong">{row.userAction}</td>
                <td className="tr-cell-right">{row.correctAction}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="t-2">Aucune erreur sur cette série.</p>
      )}
      <div className="tr-summary-actions">
        {cta ? (
          <>
            <Link href={cta.href} className="ui-btn ui-btn-primary">{cta.label}<span aria-hidden="true"> →</span></Link>
            <button type="button" className="ui-btn ui-btn-secondary" onClick={onReplay}>Rejouer</button>
          </>
        ) : (
          <>
            <button type="button" className="ui-btn ui-btn-primary" onClick={onReplay}>Rejouer</button>
            {onOpenSettings && <button type="button" className="ui-btn ui-btn-secondary" onClick={onOpenSettings}>Réglages</button>}
          </>
        )}
      </div>
    </div>
  )
}
