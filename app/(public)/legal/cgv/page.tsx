import type { Metadata } from 'next'
import Link from 'next/link'
import { CGV_VERSION, COACHING_FEE_PCT, CONTACT_EMAIL } from '@/lib/constants'
import { PACK_VALIDITY_MONTHS } from '@/lib/packs'
import { CANCEL_FREE_HOURS } from '@/lib/requests/cancel'
import { REQUEST_TTL_HOURS } from '@/lib/requests/expiry'

export const metadata: Metadata = {
  title: 'Conditions générales de vente',
  description: 'Conditions générales de vente de la plateforme OnlyPok : prix, paiement, annulation, remboursement, rétractation.',
  robots: { index: false },
}

const Placeholder = ({ children }: { children: React.ReactNode }) => (
  <span className="legal-placeholder">[À COMPLÉTER : {children}]</span>
)

const isContactMissing = CONTACT_EMAIL.startsWith('[')

const Contact = () =>
  isContactMissing ? (
    <Placeholder>adresse email de contact, à renseigner dans CONTACT_EMAIL (lib/constants.ts)</Placeholder>
  ) : (
    <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
  )

export default function CgvPage() {
  return (
    <article>
      <h1>Conditions générales de vente</h1>
      <p className="legal-updated">Version {CGV_VERSION} · Dernière mise à jour : 30 novembre 2026</p>

      <h2>1. Objet</h2>
      <p>
        Les présentes conditions régissent les ventes réalisées sur la plateforme <strong>OnlyPok</strong>{' '}
        entre les Coachs et les Élèves : formations, vidéos et séances de coaching. Elles complètent les{' '}
        <Link href="/legal/cgu">conditions générales d&apos;utilisation</Link>. L&apos;éditeur du Site est
        identifié dans les <Link href="/legal/mentions-legales">mentions légales</Link>.
      </p>

      <h2>2. Prix</h2>
      <ul>
        <li>Les prix sont affichés en euros, toutes taxes comprises (TTC).</li>
        <li>
          <strong>Coaching</strong> : l&apos;Élève paie le tarif fixé par le Coach, majoré de frais de service de{' '}
          <strong>{COACHING_FEE_PCT}&nbsp;%</strong>. Le prix affiché au moment de l&apos;achat inclut ces frais.
        </li>
        <li>
          <strong>Formations et vidéos</strong> : le prix affiché est le prix payé, sans frais supplémentaire pour l&apos;Élève.
        </li>
      </ul>

      <h2>3. Paiement</h2>
      <p>
        Le paiement s&apos;effectue par carte bancaire via <strong>Stripe</strong>. Le montant est débité au
        moment de l&apos;achat.
      </p>

      <h2>4. Demande de coaching</h2>
      <ul>
        <li>
          Si le Coach ne répond pas dans un délai de <strong>{REQUEST_TTL_HOURS}&nbsp;heures</strong>, ou au plus tard à
          l&apos;heure prévue du créneau, la demande expire et l&apos;Élève est remboursé intégralement, automatiquement.
        </li>
        <li>
          Un refus du Coach est également remboursé intégralement (au prorata pour une séance d&apos;un pack).
        </li>
      </ul>

      <h2>5. Validité d&apos;un pack</h2>
      <p>
        Un pack de séances de coaching est valable {PACK_VALIDITY_MONTHS}&nbsp;mois à compter de la date d&apos;achat,
        jusqu&apos;au même jour du {PACK_VALIDITY_MONTHS}e mois inclus, heure de Paris (dernier jour du mois si ce jour
        n&apos;existe pas). Chaque séance doit être planifiée sur un créneau situé avant cette échéance. Les séances
        non planifiées à l&apos;échéance sont perdues et ne donnent lieu à aucun remboursement automatique.
      </p>
      <p>Cette règle vaut aussi pour une séance achetée seule.</p>

      <h2>6. Annulation d&apos;une séance par l&apos;Élève</h2>
      <ul>
        <li>
          À <strong>{CANCEL_FREE_HOURS}&nbsp;heures ou plus</strong> du début, la séance est recréditée sans frais : un créneau
          est à rechoisir dans la validité du pack, sans remboursement en argent.
        </li>
        <li>
          À moins de {CANCEL_FREE_HOURS}&nbsp;heures du début, ou en cas d&apos;absence, la séance est due.
        </li>
        <li>
          Une demande pas encore acceptée par le Coach est annulable à tout moment ; la séance est recréditée.
        </li>
        <li>Une séance commencée ou passée ne peut plus être annulée.</li>
      </ul>

      <h2>7. Annulation d&apos;une séance par le Coach</h2>
      <p>
        Si le Coach annule une séance, elle est remboursée par le moyen de paiement d&apos;origine, en général
        sous 5 à 10 jours ouvrés.
      </p>

      <h2>8. Frais de service en cas de remboursement</h2>
      <p>
        <Placeholder>décision d&apos;Edgar ; aujourd&apos;hui le remboursement inclut les frais</Placeholder>
      </p>

      <h2>9. Droit de rétractation</h2>
      <h3>Formations et vidéos</h3>
      <p>
        L&apos;Élève consommateur dispose d&apos;un délai de <strong>14 jours</strong> pour se rétracter d&apos;un achat de
        contenu numérique (article L221-18 du Code de la consommation). Ce droit ne s&apos;applique plus lorsque
        l&apos;Élève a demandé l&apos;accès immédiat au contenu et renoncé expressément à son droit de rétractation
        (article L221-28 13° du même code). L&apos;acceptation et la renonciation sont recueillies au moment du
        paiement, au moyen d&apos;une case à cocher.
      </p>
      <h3>Coaching</h3>
      <p>
        Le coaching est une prestation de service à date déterminée. L&apos;exclusion du droit de rétractation
        (article L221-28 12°) est{' '}
        <Placeholder>à faire valider par un juriste</Placeholder>.
      </p>

      <h2>10. Accès aux contenus</h2>
      <p>
        Le contenu acheté reste accessible tant que ton compte existe. Le sort du contenu en cas de suppression
        du compte du Coach est <Placeholder>à définir</Placeholder>.
      </p>

      <h2>11. Réclamations et médiation</h2>
      <p>
        Pour toute réclamation, écris à <Contact />. Conformément aux articles L611-1 et suivants du Code de la
        consommation, l&apos;Élève consommateur peut recourir gratuitement à un médiateur de la consommation :{' '}
        <Placeholder>nom et coordonnées du médiateur de la consommation</Placeholder>.
      </p>

      <h2>12. Jeu responsable</h2>
      <p>
        OnlyPok ne promet aucun gain : les contenus et séances sont éducatifs et ne garantissent aucun résultat
        au poker. Le service est réservé aux personnes de 18 ans minimum. Joue de manière responsable (
        <a href="https://www.joueurs-info-service.fr" target="_blank" rel="noopener noreferrer">joueurs-info-service.fr</a> — 09 74 75 13 13).
      </p>

      <h2>13. Droit applicable</h2>
      <p>Les présentes conditions sont soumises au droit français.</p>
    </article>
  )
}
