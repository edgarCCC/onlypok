'use client'
import { useEffect, useState } from 'react'
import { useUser } from '@/hooks/useUser'
import { groupStudents, type Student, type StudentBooking, type StudentPurchase } from './students'

/* Les élèves du coach, lus une fois sur /api/coach/students. */
export function useStudents(): { loading: boolean; error: string; students: Student[] } {
  const { user } = useUser()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [students, setStudents] = useState<Student[]>([])

  useEffect(() => {
    if (!user) return
    let alive = true
    fetch('/api/coach/students')
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status))
        const body = (await response.json()) as { purchases?: StudentPurchase[]; bookings?: StudentBooking[] }
        if (alive) setStudents(groupStudents(body.purchases ?? [], body.bookings ?? [], new Date()))
      })
      .catch((failure) => {
        console.error('[coach élèves]', failure instanceof Error ? failure.message : failure)
        if (alive) setError('Tes élèves n’ont pas pu se charger. Recharge la page.')
      })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [user])

  return { loading, error, students }
}

export const euro = (value: number): string => `${value.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €`
export const dayText = (iso: string): string => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
export const dateTimeText = (iso: string): string => `${new Date(iso).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} à ${new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
