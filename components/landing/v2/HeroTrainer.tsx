// Le module du hero : le vrai drill du trainer, table comprise et sans la range (choix d'Edgar du 08/11), jouable sans compte sur cinq mains.
// Composant serveur : il ne livre avec la page que les quatre ouvertures à 100 bb de la première main. Le reste se charge dans le navigateur (HeroDrill).
import '@/components/trainer/trainer.css'
import data from '@/lib/ranges/spots-data'
import type { RawSpot } from '@/lib/ranges/spots'
import HeroDrill from './HeroDrill'
import { isStarter } from './hero-drill'

const STARTERS: RawSpot[] = (JSON.parse(data) as RawSpot[]).filter(isStarter)

export default function HeroTrainer() {
  return (
    <div className="lp-tool lp-trainer" id="exercice">
      <HeroDrill starters={STARTERS} />
    </div>
  )
}
