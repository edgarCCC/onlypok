import type { Metadata } from 'next'
import Link from 'next/link'
import { COACHING_FEE_PCT, CONTACT_EMAIL, CONTENT_FEE_PCT } from '@/lib/constants'

export const metadata: Metadata = {
  title: 'Conditions générales d’utilisation',
  description: 'Conditions générales d’utilisation de la plateforme OnlyPok.',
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

export default function CguPage() {
  return (
    <article>
      <h1>Conditions générales d&apos;utilisation</h1>
      <p className="legal-updated">Dernière mise à jour : 30 novembre 2026</p>

      <h2>1. Objet</h2>
      <p>
        Les présentes conditions régissent l&apos;utilisation de la plateforme <strong>OnlyPok</strong>{' '}
        (le « Site »), qui met en relation des joueurs de poker (« Élèves ») et des formateurs
        (« Coachs ») pour l&apos;achat de formations vidéo, de vidéos et de sessions de coaching. En créant
        un compte, tu acceptes ces conditions sans réserve.
      </p>
      <p>
        OnlyPok est une plateforme <strong>éducative</strong>. Elle ne propose aucun jeu d&apos;argent et
        ne permet aucune mise en argent réel.
      </p>
      <p>
        Les conditions de vente (prix, paiement, rétractation, annulation, remboursements) sont
        détaillées dans les conditions générales de vente (<Link href="/legal/cgv">/legal/cgv</Link>, à
        venir). L&apos;éditeur du Site est identifié dans les{' '}
        <Link href="/legal/mentions-legales">mentions légales</Link>.
      </p>

      <h2>2. Compte</h2>
      <ul>
        <li>L&apos;inscription est réservée aux personnes majeures.</li>
        <li>Tu es responsable de la confidentialité de tes identifiants et de l&apos;activité de ton compte.</li>
        <li>Un compte est personnel : le partage d&apos;accès aux contenus payants est interdit.</li>
        <li>OnlyPok peut suspendre un compte en cas de fraude, de partage de contenu ou de comportement abusif envers d&apos;autres utilisateurs.</li>
      </ul>

      <h2>3. Achats des Élèves</h2>
      <p>
        Les formations et les vidéos sont des contenus numériques ; les sessions de coaching sont
        réservées via le calendrier du Coach. Certains Coachs valident les demandes manuellement
        (« sur dossier »). Le prix, le paiement par <strong>Stripe</strong>, le droit de rétractation, les
        annulations et les remboursements relèvent des conditions générales de vente (
        <Link href="/legal/cgv">/legal/cgv</Link>, à venir).
      </p>

      <h2>4. Conditions applicables aux Coachs</h2>
      <ul>
        <li>Le Coach certifie l&apos;exactitude des informations et justificatifs fournis lors de son inscription (résultats, identité, statut professionnel).</li>
        <li>Le Coach est un <strong>prestataire indépendant</strong> : il est seul responsable de ses obligations fiscales et sociales et de la qualité de ses contenus.</li>
        <li>Le Coach conserve la propriété intellectuelle de ses contenus et concède à OnlyPok une licence de diffusion sur la plateforme.</li>
        <li>
          <strong>Frais de service</strong> : pour le coaching, OnlyPok ajoute des frais de service de{' '}
          <strong>{COACHING_FEE_PCT}&nbsp;%</strong> au tarif fixé par le Coach. Ces frais sont payés par l&apos;Élève et compris dans
          le prix affiché ; le Coach perçoit l&apos;intégralité de son tarif. Pour les formations et les vidéos,
          OnlyPok prélève une commission de <strong>{CONTENT_FEE_PCT}&nbsp;%</strong> sur le prix de vente, déduite du montant reversé
          au Coach. Les frais de paiement sont à la charge d&apos;OnlyPok.
        </li>
        <li>
          <strong>Reversements</strong> : les gains des Coachs sont reversés sur les coordonnées bancaires
          renseignées dans le profil coach, selon les modalités précisées dans les conditions générales de
          vente (<Link href="/legal/cgv">/legal/cgv</Link>, à venir). Le Coach est responsable de
          l&apos;exactitude de ses coordonnées bancaires.
        </li>
      </ul>

      <h2>5. Contenus et comportement</h2>
      <ul>
        <li>Les contenus publiés (formations, messages, avis) ne doivent être ni illicites, ni trompeurs, ni contrefaisants.</li>
        <li>Les avis publiés par les Élèves doivent refléter une expérience réelle d&apos;achat.</li>
        <li>Le contournement de la plateforme pour éviter les frais de service (paiement direct entre Élève et Coach pour un service initié sur OnlyPok) est interdit.</li>
      </ul>

      <h2>6. Responsabilité</h2>
      <p>
        OnlyPok fournit la mise en relation et l&apos;infrastructure technique. OnlyPok ne garantit aucun
        résultat aux jeux de poker : les gains passés des Coachs ne préjugent pas des résultats des
        Élèves. Le poker en argent réel comporte des risques financiers — joue de manière responsable
        (<a href="https://www.joueurs-info-service.fr" target="_blank" rel="noopener noreferrer">joueurs-info-service.fr</a> — 09 74 75 13 13).
      </p>
      <p>
        OnlyPok s&apos;efforce d&apos;assurer la disponibilité du service mais ne saurait être tenue
        responsable des interruptions temporaires liées à la maintenance ou à des causes extérieures.
      </p>

      <h2>7. Résiliation</h2>
      <p>
        Tu peux supprimer ton compte à tout moment en écrivant à <Contact />. Les formations achetées
        cessent d&apos;être accessibles à la clôture du compte. Les soldes de gains des Coachs sont
        reversés lors du dernier cycle de paiement. Le traitement de tes données à la clôture est décrit
        dans la <Link href="/legal/confidentialite">politique de confidentialité</Link>.
      </p>

      <h2>8. Droit applicable</h2>
      <p>
        Les présentes conditions sont soumises au droit français. En cas de litige, une solution amiable
        sera recherchée avant toute action judiciaire. Conformément aux articles L611-1 et suivants du
        Code de la consommation, l&apos;Élève consommateur peut recourir gratuitement à un médiateur de la
        consommation : <Placeholder>nom et coordonnées du médiateur de la consommation choisi par l&apos;éditeur</Placeholder>.
      </p>
    </article>
  )
}
