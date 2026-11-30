import type { Metadata } from 'next'
import Link from 'next/link'
import {
  COACHING_FEE_PCT,
  COACH_TERMS_VERSION,
  CONTACT_EMAIL,
  CONTENT_FEE_PCT,
  PAYOUT_COACHING_HOLD_HOURS,
  PAYOUT_CONTENT_HOLD_DAYS,
} from '@/lib/constants'

export const metadata: Metadata = {
  title: 'Conditions coach',
  description: 'Conditions applicables aux coachs de la plateforme OnlyPok : frais, versements, remboursements, obligations.',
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

export default function ConditionsCoachPage() {
  return (
    <article>
      <h1>Conditions coach</h1>
      <p className="legal-updated">
        Version {COACH_TERMS_VERSION} (brouillon, en attente de relecture juridique) · Dernière mise à jour : 30 novembre 2026
      </p>

      <h2>1. Objet et statut du Coach</h2>
      <p>
        Les présentes conditions régissent la relation entre <strong>OnlyPok</strong> (la « Plateforme »,
        identifiée dans les <Link href="/legal/mentions-legales">mentions légales</Link>) et toute personne
        qui propose des formations, des vidéos ou des sessions de coaching sur la Plateforme (le « Coach »).
        Elles complètent les <Link href="/legal/cgu">conditions générales d&apos;utilisation</Link>, dont
        la section 4 concerne aussi les Coachs. En cas de contradiction sur un point propre aux Coachs, les
        présentes conditions prévalent.
      </p>
      <p>
        Le Coach est un <strong>prestataire indépendant</strong>. Il n&apos;est ni salarié, ni mandataire,
        ni associé d&apos;OnlyPok. Il fixe librement ses contenus, ses tarifs et ses disponibilités, et il
        gère lui-même ses déclarations et ses obligations sociales et fiscales (URSSAF, impôt sur le revenu,
        TVA le cas échéant). <Placeholder>statut exigé du Coach pour vendre sur la Plateforme (micro-entreprise, société, autre) et justificatif demandé</Placeholder>
      </p>

      <h2>2. Prix et frais</h2>
      <ul>
        <li>
          <strong>Coaching</strong> : le Coach fixe son tarif. L&apos;Élève paie en plus des frais de service de{' '}
          <strong>{COACHING_FEE_PCT}&nbsp;%</strong>. Le Coach perçoit l&apos;intégralité de son tarif.
        </li>
        <li>
          <strong>Formations et vidéos</strong> : le Coach fixe le prix de vente. OnlyPok retient{' '}
          <strong>{CONTENT_FEE_PCT}&nbsp;%</strong> de ce prix ; le Coach perçoit le solde.
        </li>
        <li>Les frais de paiement sont à la charge d&apos;OnlyPok.</li>
        <li>Les taux applicables à une vente sont ceux en vigueur au jour du paiement. Un changement de taux est notifié au Coach et ne vaut que pour l&apos;avenir (voir la section 7).</li>
      </ul>

      <h2>3. Versements</h2>
      <ul>
        <li>OnlyPok verse les sommes dues par <strong>virement manuel</strong> sur l&apos;IBAN renseigné dans le profil du Coach. Le Coach est responsable de l&apos;exactitude de ses coordonnées bancaires.</li>
        <li>
          Une séance de coaching devient due <strong>{PAYOUT_COACHING_HOLD_HOURS}&nbsp;heures</strong> après son
          heure, si elle a eu lieu. Une formation ou une vidéo devient due{' '}
          <strong>{PAYOUT_CONTENT_HOLD_DAYS}&nbsp;jours</strong> après l&apos;achat, s&apos;il n&apos;a pas été remboursé.
        </li>
        <li>Fréquence des virements : <Placeholder>mensuelle ? jour du mois, montant minimum éventuel</Placeholder></li>
        <li>Le Coach consulte à tout moment, dans son espace, le solde dû, versé et à venir, ainsi que la liste des virements.</li>
        <li>Si un achat est remboursé après un virement, le montant correspondant est <strong>retenu sur les versements suivants</strong>. Si aucun versement ne suit, le Coach rembourse la somme à OnlyPok sur demande.</li>
      </ul>

      <h2>4. Remboursements imputés au Coach</h2>
      <p>Les sommes suivantes sont remboursées à l&apos;Élève et ne sont pas dues au Coach :</p>
      <ul>
        <li><strong>Refus d&apos;une demande</strong> de coaching par le Coach : l&apos;Élève est remboursé de la séance concernée.</li>
        <li><strong>Absence de réponse</strong> à une demande de coaching sous 48&nbsp;h, ou à l&apos;heure du créneau si celle-ci arrive avant : remboursement automatique.</li>
        <li><strong>Annulation par le Coach</strong> d&apos;une séance réservée : remboursement de la séance. <Placeholder>préavis et pénalités éventuelles en cas d&apos;annulation tardive ou de non-présentation</Placeholder></li>
        <li><strong>Pack non consommé</strong> : les séances d&apos;un pack non réservées ou non jouées sont remboursées selon les conditions générales de vente (<Link href="/legal/cgv">/legal/cgv</Link>, à venir).</li>
      </ul>
      <p>
        Le droit de rétractation et les autres remboursements dus à l&apos;Élève relèvent des conditions
        générales de vente. <Placeholder>sort des frais de service en cas de remboursement (rendus à l&apos;Élève ou conservés)</Placeholder>
      </p>

      <h2>5. Obligations du Coach</h2>
      <ul>
        <li><strong>Pas de contournement</strong> : le Coach ne demande ni n&apos;accepte de paiement direct d&apos;un Élève rencontré sur OnlyPok pour un service initié sur la Plateforme, afin d&apos;éviter les frais de service.</li>
        <li><strong>Qualité et légalité</strong> : les contenus et les séances sont conformes à leur description, exacts, loyaux et licites. Le Coach garantit détenir les droits sur ce qu&apos;il publie.</li>
        <li><strong>Aucune promesse de gains</strong> : le Coach ne garantit ni ne laisse entendre aucun résultat ni revenu aux jeux. Les résultats qu&apos;il présente sont exacts et vérifiables.</li>
        <li><strong>Jeu responsable et mineurs</strong> : le Coach ne s&apos;adresse pas aux mineurs, n&apos;incite pas à jouer au-delà de ses moyens et rappelle les risques du jeu (<a href="https://www.joueurs-info-service.fr" target="_blank" rel="noopener noreferrer">joueurs-info-service.fr</a> — 09 74 75 13 13).</li>
        <li>
          <strong>Propriété intellectuelle</strong> : le Coach conserve ses droits sur ses contenus. Il concède à
          OnlyPok une licence non exclusive de diffusion, de reproduction et de présentation de ces contenus sur
          la Plateforme, pour la durée de leur publication. <Placeholder>étendue de la licence (territoire, usage promotionnel, durée après dépublication)</Placeholder>
        </li>
      </ul>

      <h2>6. Suspension et fin</h2>
      <ul>
        <li>OnlyPok peut suspendre le compte d&apos;un Coach en cas de manquement à ces conditions, de fraude ou de plainte sérieuse. Ses contenus sont alors <strong>dépubliés</strong> et ne sont plus vendus.</li>
        <li>Les sommes dues au Coach pour des ventes régulières restent versées, déduction faite des remboursements et des retenues prévus plus haut.</li>
        <li><Placeholder>sort des séances déjà réservées lors d&apos;une suspension (honorées, annulées et remboursées) et préavis éventuel</Placeholder></li>
        <li>Le Coach peut mettre fin à son activité en écrivant à <Contact />. Les Élèves qui ont acheté un contenu gardent leur accès. <Placeholder>durée de maintien d&apos;un contenu acheté après la fin du compte coach</Placeholder></li>
      </ul>

      <h2>7. Modification des conditions et version</h2>
      <p>
        La version en vigueur est indiquée en haut de cette page ({COACH_TERMS_VERSION}). OnlyPok peut
        modifier ces conditions ; le Coach est prévenu par email. <Placeholder>délai de préavis avant l&apos;entrée en vigueur d&apos;une nouvelle version</Placeholder>{' '}
        Si le Coach refuse la nouvelle version, il cesse son activité ; les ventes antérieures restent régies
        par la version qu&apos;il a acceptée.
      </p>

      <h2>8. Droit applicable et médiation</h2>
      <p>
        Les présentes conditions sont soumises au droit français. En cas de litige, une solution amiable sera
        recherchée avant toute action judiciaire. <Placeholder>médiateur ou mode de règlement amiable, et tribunal compétent entre professionnels</Placeholder>
      </p>
    </article>
  )
}
