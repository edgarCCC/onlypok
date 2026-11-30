// S3 — trois façons de travailler : chaque offre décrite par ce qu'elle fait, avec un fragment d'interface réel
// (libellés neutres, jamais un pseudo, un prix ou un titre inventé). Les fragments sont des illustrations : aria-hidden.
import Button from '@/components/ui/Button'
import Section from '@/components/ui/Section'
import type { OpeningRange } from '@/lib/ranges/drill'
import { LANDING_ROUTES } from '@/lib/routes'
import RangeGrid from './RangeGrid'

interface OfferCellsProps {
  /** Range BTN 100 bb : le même composant de grille que l'exercice, en fragment statique. */
  btnRange: OpeningRange
}

export default function OfferCells({ btnRange }: OfferCellsProps) {
  return (
    <Section id="offres" title="Trois façons de travailler." spacing="lg" divider contained>
      <div className="lp-cells">
        <article className="lp-cell">
          <p className="t-caps">01 · Formations vidéo</p>
          <h3 className="t-heading">Des cours par chapitres</h3>
          <p>Des leçons gratuites pour te faire une idée avant d’acheter. Tu coches tes leçons et tu retrouves où tu en es.</p>
          <div className="ui-card ui-card-pad-sm" aria-hidden="true">
            <div className="lp-lesson"><span>Leçon 3 · <span className="num">9 min</span></span><span className="ok">Faite ✓</span></div>
            <div className="lp-lesson lp-lesson-wrap"><span>Leçon 4 · <span className="num">12 min</span></span><span className="t-2">En cours</span><span className="lp-bar"><i /></span></div>
            <div className="lp-lesson"><span className="soon">Leçon 5 · <span className="num">8 min</span></span><span className="soon">Suivante</span></div>
          </div>
          <Button variant="link" arrow="right" href={LANDING_ROUTES.formations}>Voir les formations</Button>
        </article>
        <article className="lp-cell">
          <p className="t-caps">02 · Coaching 1:1</p>
          <h3 className="t-heading">Un coach, un pack, un créneau</h3>
          <p>Tu choisis un coach et un pack de séances, tu paies, tu réserves dans son agenda. La séance se passe en visio, avec une page pour préparer tes questions et tes mains.</p>
          <div className="ui-card ui-card-pad-sm" aria-hidden="true">
            <div className="lp-session"><span><span className="ui-dot" />jeu. 31 oct. · <span className="num">20:00</span></span><span className="t-2">Planifiée</span></div>
            <div className="lp-session"><span className="t-2">Préparer mes questions</span><span className="t-2">→</span></div>
          </div>
          <Button variant="link" arrow="right" href={LANDING_ROUTES.coaches}>Voir les coachs</Button>
        </article>
        <article className="lp-cell">
          <p className="t-caps">03 · Trainer</p>
          <h3 className="t-heading">Des ranges, par position et par profondeur</h3>
          <p>Ranges d’open de 10 à 100 bb, calcul d’équité, quiz de mains. Gratuit, sans compte.</p>
          <div className="ui-card ui-card-pad-sm" aria-hidden="true">
            <RangeGrid range={btnRange} revealed mini />
            <p className="lp-frag-meta num">BTN · 100 bb · 6-max</p>
          </div>
          <Button variant="link" arrow="right" href={LANDING_ROUTES.trainer}>Ouvrir le trainer</Button>
        </article>
      </div>
      <p className="lp-tracker-line">Le tracker de sessions est inclus&nbsp;: import Winamax et Betclic, courbe de bankroll.</p>
    </Section>
  )
}
