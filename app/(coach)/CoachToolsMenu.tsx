'use client'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Wrench } from 'lucide-react'
import { COACH_TOOLS, isTabActive } from './coach-nav'

/* Sixième onglet : Trainer et Tracker réunis. S'ouvre au clic, se ferme au clic extérieur ou avec Échap. */
export default function CoachToolsMenu({ pathname }: { pathname: string }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const active = COACH_TOOLS.some(tool => isTabActive(tool, pathname))

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={rootRef} className="coach-tools">
      <button type="button" className="coach-tab coach-tab-btn" data-active={active || undefined}
        aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(o => !o)}>
        <Wrench size={14} strokeWidth={active ? 2.2 : 1.8} />
        Outils
        <ChevronDown size={12} className="coach-tools-chevron" style={{ transform: open ? 'rotate(180deg)' : 'none' }} />
      </button>
      {open && (
        <div className="coach-popover coach-tools-panel" role="menu">
          <div className="coach-menu-section">
            {COACH_TOOLS.map(tool => {
              const Icon = tool.icon
              const current = isTabActive(tool, pathname)
              return (
                <Link key={tool.href} href={tool.href} role="menuitem" className="coach-menu-item"
                  aria-current={current ? 'page' : undefined} onClick={() => setOpen(false)}>
                  <Icon size={15} strokeWidth={1.8} />
                  <span style={{ flex: 1 }}>{tool.label}</span>
                </Link>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
