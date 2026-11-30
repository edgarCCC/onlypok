/* Annulation d'une séance de coaching (F1, décision X6). Sans réseau : testable seul
   (tests/e2e/cancel.spec.ts). La route app/api/bookings/cancel l'applique, l'interface l'affiche
   avant confirmation.
   - Élève, à CANCEL_FREE_HOURS ou plus du début : la séance est recréditée (retour en
     'paid_pending_schedule', créneau libéré, aucun remboursement).
   - Élève, à moins de CANCEL_FREE_HOURS : la séance est due ('cancelled_late'), pas de remboursement.
   - Élève, demande encore en attente du coach : toujours recréditée.
   - Coach, séance confirmée à venir : remboursée ('cancelled_by_coach').
   - Séance commencée ou passée : refusée.
   - Pack expiré (lib/packs.ts, même ancre que confirm-slot) : un recrédit ne servirait à rien.
     Demande en attente → remboursée comme une expiration ('expired_refund') ; séance planifiée
     à 24 h ou plus → refusée ('pack_expired'). Une séance due reste due. */

/** En dessous de ce délai avant le début, la séance annulée par l'élève est due. */
export const CANCEL_FREE_HOURS = 24

export type CancelActor = 'student' | 'coach'
export type CancellationOutcome = 'recredit' | 'late' | 'refund' | 'expired_refund' | 'past' | 'pack_expired' | 'not_cancellable'
export interface CancelInput { actor: CancelActor; status: string; scheduledAt: string | null; packExpired?: boolean }

const HOUR = 60 * 60 * 1000

export function cancellationOutcome({ actor, status, scheduledAt, packExpired = false }: CancelInput, now: Date): CancellationOutcome {
  if (actor === 'student' && status === 'pending_coach_approval') return packExpired ? 'expired_refund' : 'recredit'
  if (status !== 'scheduled') return 'not_cancellable'
  const start = scheduledAt ? new Date(scheduledAt).getTime() : NaN
  if (Number.isNaN(start)) return 'not_cancellable'
  if (start <= now.getTime()) return 'past'
  if (actor === 'coach') return 'refund'
  if (start - now.getTime() < CANCEL_FREE_HOURS * HOUR) return 'late'
  return packExpired ? 'pack_expired' : 'recredit'
}

/** Issues que l'élève confirme (envoyées en `expected` à la route). */
export type ConfirmableOutcome = 'recredit' | 'late' | 'expired_refund'

/** Message renvoyé quand l'issue a changé entre l'affichage et la confirmation : il décrit l'issue réelle. */
export function outcomeChangedMessage(outcome: CancellationOutcome): string {
  switch (outcome) {
    case 'late': return `Il reste moins de ${CANCEL_FREE_HOURS} h avant la séance : elle serait due. Confirme à nouveau.`
    case 'recredit': return 'La séance serait recréditée : tu pourras rechoisir un créneau. Confirme à nouveau.'
    case 'expired_refund': return 'Ton pack a expiré : la demande serait annulée et remboursée. Confirme à nouveau.'
    default: return 'Cette séance a changé entre-temps. Recharge la page.'
  }
}

/** Remboursement d'une annulation coach échoué : remettre la séance en 'scheduled' seulement si
    Stripe confirme qu'aucun remboursement n'existe pour elle (null = état illisible → on garde). */
export function coachCancelRollback(alreadyRefunded: boolean | null): 'keep' | 'revert' {
  return alreadyRefunded === false ? 'revert' : 'keep'
}
