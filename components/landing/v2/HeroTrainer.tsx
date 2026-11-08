// Le module du hero : le vrai drill du trainer, table comprise et sans la range (choix d'Edgar du 08/11), jouable sans compte sur cinq mains.
// La main du jour est tirée par le serveur ; les suivantes au hasard, toutes positions, six profondeurs. La suite demande un compte.
import '@/components/trainer/trainer.css'
import { POSITIONS } from '@/components/trainer/actions'
import Drill from '@/components/trainer/Drill'
import type { Scenario } from '@/components/trainer/scenario'
import { LANDING_ROUTES } from '@/lib/routes'

const HERO_STACKS = [100, 50, 25, 20, 15, 10]
const HERO_HANDS = 5
const HERO_CTA = { href: LANDING_ROUTES.trainerRanges, label: 'Créer mon compte pour continuer' }

export default function HeroTrainer({ firstSpot }: { firstSpot: Scenario }) {
  return (
    <div className="lp-tool lp-trainer" id="exercice">
      <Drill positions={POSITIONS} stacks={HERO_STACKS} count={HERO_HANDS} initial={firstSpot} keyScope="tool" cta={HERO_CTA} withRange={false} />
    </div>
  )
}
