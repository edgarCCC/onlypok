// La pastille d'une touche. Une fois la réponse donnée, elle porte la coche ou la croix du résultat : la couleur n'est jamais seule à dire juste ou faux.
// « accepted » : ta touche est admise sans être la réponse exacte (drill, main à la frontière) ; elle garde la coche.
// Partagée par le drill sur les spots et le quiz de mains.
import { Check, X } from 'lucide-react'

const MARK_SIZE = 16
const MARK_STROKE = 3.5

export type KeyMarkKind = 'right' | 'accepted' | 'wrong' | null

export default function KeyMark({ mark }: { mark: KeyMarkKind }) {
  return (
    <i aria-hidden="true">
      {(mark === 'right' || mark === 'accepted') && <Check size={MARK_SIZE} strokeWidth={MARK_STROKE} />}
      {mark === 'wrong' && <X size={MARK_SIZE} strokeWidth={MARK_STROKE} />}
    </i>
  )
}
