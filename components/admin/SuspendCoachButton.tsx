'use client'
// Rétrograde un coach en élève et le suspend (POST /api/admin/coaches, N3b).
import { useState } from 'react'

interface SuspendCoachButtonProps {
  coachId: string
  username: string
  onDone?: () => void
}

export default function SuspendCoachButton({ coachId, username, onDone }: SuspendCoachButtonProps) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const suspend = async () => {
    if (!window.confirm(`Rétrograder ${username} en élève ? Il ne pourra plus redevenir coach seul.`)) return
    setBusy(true)
    setMessage('')
    const res = await fetch('/api/admin/coaches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: coachId }),
    }).catch(() => null)
    const json = res ? await res.json().catch(() => ({})) : {}
    setBusy(false)
    if (!res?.ok) { setMessage(json.error ?? 'Rétrogradation impossible'); return }
    const unpublished = `${json.unpublished ?? 0} contenu(s) dépublié(s).`
    setMessage(json.suspended ? `Rétrogradé et suspendu, ${unpublished}` : `Rétrogradé, ${unpublished} NON suspendu : lance sql/coach-suspension.sql.`)
    onDone?.()
  }

  return (
    <span>
      <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" disabled={busy} onClick={suspend}>
        {busy ? 'Rétrogradation…' : 'Rétrograder et suspendre'}
      </button>
      {message && <span role="status" style={{ marginLeft: 8, fontSize: 13 }}>{message}</span>}
    </span>
  )
}
