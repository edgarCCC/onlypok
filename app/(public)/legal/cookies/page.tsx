import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Politique de cookies',
  description: 'Utilisation des cookies sur la plateforme OnlyPok.',
  robots: { index: false },
}

export default function CookiesPage() {
  return (
    <article>
      <h1>Politique de cookies</h1>
      <p className="legal-updated">Dernière mise à jour : 30 novembre 2026</p>

      <h2>1. Qu&apos;est-ce qu&apos;un cookie&nbsp;?</h2>
      <p>
        Un cookie est un petit fichier déposé sur ton appareil lors de la visite d&apos;un site. Il permet
        notamment de te maintenir connecté d&apos;une page à l&apos;autre.
      </p>

      <h2>2. Cookies utilisés par OnlyPok</h2>
      <p>
        OnlyPok utilise uniquement des <strong>cookies strictement nécessaires</strong> au fonctionnement
        du service :
      </p>
      <ul>
        <li>
          <strong>Cookies d&apos;authentification</strong> (préfixés <code>sb-</code>, déposés par
          Supabase) : maintiennent ta session connectée. Durée : jusqu&apos;à déconnexion ou expiration de
          la session.
        </li>
        <li>
          <strong>Paiement</strong> : lors d&apos;un paiement, Stripe peut déposer des cookies ou des
          traceurs nécessaires à la sécurisation de la transaction et à la prévention de la fraude.
        </li>
        <li>
          <strong>Visio</strong> : pendant une séance de coaching, le service de visioconférence
          (Daily.co) peut stocker sur ton appareil des données techniques nécessaires à la connexion.
        </li>
      </ul>
      <p>
        Ces traceurs étant indispensables au service, ils ne nécessitent pas de consentement préalable
        (article 82 de la loi Informatique et Libertés).
      </p>

      <h2>3. Mesure d&apos;audience et de performance</h2>
      <p>
        OnlyPok utilise <strong>Vercel Web Analytics</strong> et <strong>Vercel Speed Insights</strong>{' '}
        pour mesurer la fréquentation et la vitesse du Site. Ces outils ne déposent{' '}
        <strong>aucun cookie</strong> sur ton appareil et ne te suivent pas d&apos;un site à l&apos;autre.
        Ils sont limités à la mesure d&apos;audience et de performance du Site.
      </p>
      <p>
        OnlyPok n&apos;utilise <strong>aucun cookie publicitaire ni outil de suivi tiers</strong> (pas de
        Google Analytics, pas de pixel publicitaire).
      </p>

      <h2>4. Vidéos intégrées</h2>
      <p>
        Certaines vidéos sont lues grâce aux lecteurs de YouTube ou de Vimeo. Ces services reçoivent ton
        adresse IP quand la vidéo se charge. Nous ne maîtrisons pas les cookies que ces services
        pourraient déposer lors de la lecture ; leurs politiques respectives s&apos;appliquent alors.
      </p>

      <h2>5. Gérer les cookies</h2>
      <p>
        Tu peux supprimer les cookies à tout moment depuis les réglages de ton navigateur. Attention : la
        suppression des cookies d&apos;authentification te déconnectera de ton compte. Pour plus
        d&apos;informations sur tes données, consulte la{' '}
        <Link href="/legal/confidentialite">politique de confidentialité</Link>.
      </p>

      <h2>6. Évolution</h2>
      <p>
        Si OnlyPok venait à intégrer des outils de mesure d&apos;audience avec cookies ou tout autre
        cookie non essentiel, cette page serait mise à jour et une bannière de consentement serait mise
        en place au préalable.
      </p>
    </article>
  )
}
