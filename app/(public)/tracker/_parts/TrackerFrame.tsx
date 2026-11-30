'use client'
// Le cadre des quatre écrans du tracker : le titre, les onglets, le bouton d'import, et les états sans données.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Upload } from 'lucide-react'
import FourAcesLoader from '@/components/FourAcesLoader'
import ImportDialog from './ImportDialog'
import { useTracker } from './TrackerData'
import './tracker.css'

const TABS = [
  { href: '/tracker', label: 'Vue d’ensemble' },
  { href: '/tracker/tournois', label: 'Tournois' },
  { href: '/tracker/cash', label: 'Cash' },
  { href: '/tracker/bankroll', label: 'Bankroll' },
  { href: '/tracker/stats', label: 'Positions' },
]

export default function TrackerFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const { status } = useTracker()
  const [importing, setImporting] = useState(false)
  const tabs = useRef<HTMLElement>(null)
  // Sur mobile la barre d'onglets défile : l'onglet ouvert reste visible
  useEffect(() => { tabs.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [pathname])

  return (
    <main className="tk">
      <header className="tk-head">
        <h1 className="t-title">Tracker</h1>
        {status === 'ready' && (
          <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" onClick={() => setImporting(true)}><Upload size={14} aria-hidden="true" /> Importer</button>
        )}
      </header>
      <nav ref={tabs} className="tk-tabs" aria-label="Sections du tracker">
        {TABS.map((tab) => <Link key={tab.href} href={tab.href} className="tk-tab" aria-current={pathname === tab.href ? 'page' : undefined}>{tab.label}</Link>)}
      </nav>

      {status === 'loading' && <FourAcesLoader fullPage={false} />}
      {status === 'error' && <p className="ui-field-error tk-state" role="alert">Tes données n’ont pas pu se charger. Recharge la page.</p>}
      {status === 'signed-out' && (
        <div className="tk-state">
          <p className="t-heading">Le tracker demande un compte</p>
          <p className="t-2">Tes tournois, tes sessions et ta bankroll sont enregistrés sur ton compte, pour les retrouver partout.</p>
          <div className="tk-state-actions">
            <Link href="/register?next=/tracker" className="ui-btn ui-btn-primary">Créer mon compte</Link>
            <Link href="/login?next=/tracker" className="ui-btn ui-btn-secondary">Me connecter</Link>
          </div>
        </div>
      )}
      {status === 'ready' && children}

      <ImportDialog open={importing} onClose={() => setImporting(false)} />
    </main>
  )
}

/** État vide commun : rien d'importé, on propose de commencer. */
export function EmptyTracker({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="tk-state">
      <p className="t-heading">{title}</p>
      <p className="t-2">{text}</p>
      {children && <div className="tk-state-actions">{children}</div>}
    </div>
  )
}
