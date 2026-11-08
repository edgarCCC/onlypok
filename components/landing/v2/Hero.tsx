// Hero centré : une phrase en deux tons, un seul bouton plein, puis le vrai trainer plutôt qu'une illustration : on joue une main avant de lire la suite.
import type { Scenario } from '@/components/trainer/scenario'
import Button from '@/components/ui/Button'
import { LANDING_ROUTES } from '@/lib/routes'
import HeroTrainer from './HeroTrainer'

interface HeroProps {
  /** Au-dessus du seuil de contenus : « Voir les formations » ; sinon « Voir le trainer », qui descend à sa section : le trainer demande un compte (D2, Q2). */
  showFormationsLink: boolean
  /** Main du jour, tirée par le serveur : le premier spot est identique avant et après l'hydratation. */
  firstSpot: Scenario
}

export default function Hero({ showFormationsLink, firstSpot }: HeroProps) {
  return (
    <section className="lp-hero" aria-labelledby="hero-title">
      <div className="ui-wrap lp-hero-grid">
        <div className="lp-hero-copy">
          <p className="lp-hero-kicker">Formations · Vidéos · Coaching · Trainer · Tracker</p>
          <h1 id="hero-title" className="t-display"><span>Arrête de deviner.</span><span>Apprends à décider.</span></h1>
          <p className="lp-hero-sub">Des formations vidéo, du coaching 1:1 en visio, un trainer de ranges et un tracker gratuits. Tu paies ce que tu choisis&nbsp;: pas d’abonnement.</p>
          <div className="lp-cta-row">
            <Button variant="primary" size="lg" href={LANDING_ROUTES.register}>Créer mon compte</Button>
            {showFormationsLink
              ? <Button variant="link" arrow="right" href={LANDING_ROUTES.formations}>Voir les formations</Button>
              : <Button variant="link" arrow="right" href="#entrainer">Voir le trainer</Button>}
          </div>
          <ul className="lp-facts" aria-label="Trois faits">
            <li>Inscription gratuite</li>
            <li>Trainer et tracker inclus</li>
            <li>Paiement sécurisé par Stripe</li>
          </ul>
        </div>
        <HeroTrainer firstSpot={firstSpot} />
      </div>
    </section>
  )
}
