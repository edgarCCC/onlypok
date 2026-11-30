import type { Metadata } from 'next'
import Link from 'next/link'
import { CONTACT_EMAIL } from '@/lib/constants'

export const metadata: Metadata = {
  title: 'Politique de confidentialité',
  description: 'Politique de protection des données personnelles de la plateforme OnlyPok.',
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

export default function ConfidentialitePage() {
  return (
    <article>
      <h1>Politique de confidentialité</h1>
      <p className="legal-updated">Dernière mise à jour : 30 novembre 2026</p>

      <p>
        Cette politique décrit comment OnlyPok collecte et traite tes données personnelles, conformément au
        Règlement général sur la protection des données (RGPD) et à la loi Informatique et Libertés.
      </p>

      <h2>1. Responsable du traitement</h2>
      <p>
        Le responsable du traitement est l&apos;éditeur du Site, identifié dans les{' '}
        <Link href="/legal/mentions-legales">mentions légales</Link>. Contact : <Contact />.
      </p>

      <h2>2. Données collectées</h2>
      <ul>
        <li><strong>Compte</strong> : email, mot de passe (chiffré par notre prestataire d&apos;authentification), pseudo, avatar, rôle (élève ou coach). Si tu te connectes avec Google, nous recevons de Google ton email et les informations de profil que tu autorises.</li>
        <li><strong>Profil coach</strong> : nom, biographie, tarifs, coordonnées de paiement (IBAN ou équivalent) fournies volontairement pour recevoir les reversements.</li>
        <li><strong>Achats et réservations</strong> : historique des formations et vidéos achetées et des sessions de coaching réservées. Les données bancaires de paiement sont traitées exclusivement par <strong>Stripe</strong> et ne transitent jamais par nos serveurs.</li>
        <li><strong>Messagerie</strong> : messages échangés entre élèves et coachs sur la plateforme.</li>
        <li><strong>Notes de séance</strong> : notes que tu prends pendant une vidéo ou une séance, et notes privées d&apos;un coach sur un élève.</li>
        <li><strong>Tracker</strong> : historiques de mains (Winamax, Betclic) que tu importes, et les statistiques et sessions qui en découlent. Ces fichiers peuvent contenir les pseudos d&apos;autres joueurs.</li>
        <li><strong>Usage</strong> : progression dans les cours, visites des profils de coachs (voir ci-dessous), mesure d&apos;audience et de performance du Site.</li>
      </ul>
      <p>
        <strong>Vues de profil</strong> : quand une page de profil de coach est consultée, un simple compteur
        journalier du coach augmente. Aucune information sur le visiteur n&apos;est conservée dans ce
        compteur ; ton adresse IP n&apos;est utilisée que brièvement, en mémoire, pour ne compter une même
        visite qu&apos;une fois par heure.
      </p>

      <h2>3. Finalités et bases légales</h2>
      <ul>
        <li><strong>Fourniture du service</strong> (compte, formations, coaching, visio, messagerie, notes, tracker) — exécution du contrat.</li>
        <li><strong>Paiement et reversement aux coachs</strong> — exécution du contrat et obligations légales (comptabilité).</li>
        <li><strong>Emails transactionnels</strong> (confirmations, notifications de réservation, rappels de séance envoyés avant l&apos;heure prévue) — exécution du contrat, envoyés via <strong>Resend</strong>.</li>
        <li><strong>Synthèse par IA</strong> : si tu la demandes, tes notes de vidéo sont envoyées à Anthropic pour produire une carte mentale — exécution du contrat, à ta demande.</li>
        <li><strong>Statistiques de visite des profils, mesure d&apos;audience et de performance</strong> — intérêt légitime (améliorer le Site et informer les coachs).</li>
        <li><strong>Sécurité et prévention de la fraude</strong> — intérêt légitime.</li>
      </ul>

      <h2>4. Destinataires et sous-traitants</h2>
      <ul>
        <li><strong>Supabase</strong> (base de données, authentification, stockage de fichiers) — région : <Placeholder>région du projet Supabase (UE attendue) et entité contractante ; si l&apos;entité est américaine, mentionner les Clauses Contractuelles Types</Placeholder>.</li>
        <li><strong>Vercel</strong> (hébergement du Site, mesure d&apos;audience et de performance) — États-Unis, transfert hors UE encadré par les Clauses Contractuelles Types.</li>
        <li><strong>Stripe</strong> (paiements) — transfert possible hors UE (États-Unis), encadré par les Clauses Contractuelles Types.</li>
        <li><strong>Resend</strong> (envoi d&apos;emails transactionnels) — États-Unis, transfert hors UE encadré par les Clauses Contractuelles Types <Placeholder>à vérifier dans le contrat de traitement des données (DPA) de Resend</Placeholder>.</li>
        <li><strong>Daily.co</strong> (visioconférence des séances de coaching) — États-Unis, transfert hors UE encadré par les Clauses Contractuelles Types <Placeholder>à vérifier dans le DPA de Daily.co ; indiquer si les séances sont enregistrées (le Site n&apos;enregistre pas les séances à ce jour, à confirmer)</Placeholder>.</li>
        <li><strong>Anthropic</strong> (synthèse IA de tes notes, uniquement quand tu la lances) — États-Unis, transfert hors UE encadré par les Clauses Contractuelles Types <Placeholder>à vérifier dans le DPA d&apos;Anthropic</Placeholder>.</li>
        <li><strong>YouTube (Google) et Vimeo</strong> (lecteurs vidéo intégrés) — quand tu lis une vidéo hébergée chez eux, ton navigateur contacte ces services, qui peuvent recevoir ton adresse IP. Transfert possible hors UE (États-Unis).</li>
        <li><strong>Google</strong> (connexion avec ton compte Google, si tu choisis cette option) — États-Unis, transfert hors UE encadré par les Clauses Contractuelles Types.</li>
      </ul>
      <p>Aucune donnée n&apos;est vendue ni transmise à des tiers à des fins publicitaires.</p>

      <h2>5. Durées de conservation</h2>
      <ul>
        <li>Données de compte et de profil : durée de vie du compte, puis suppression <Placeholder>durée après clôture (proposition : 30 jours)</Placeholder>.</li>
        <li>Données de facturation et d&apos;achat : 10 ans à compter de la clôture de l&apos;exercice (obligation légale comptable).</li>
        <li>Messages : <Placeholder>durée (proposition : durée de vie du compte, puis suppression avec lui)</Placeholder>.</li>
        <li>Notes de séance : <Placeholder>durée (proposition : durée de vie du compte)</Placeholder>.</li>
        <li>Historiques de mains et données du tracker : <Placeholder>durée (proposition : durée de vie du compte)</Placeholder>.</li>
        <li>Compteur de vues de profil : <Placeholder>durée (proposition : 13 mois, durée de référence de la CNIL pour la mesure d&apos;audience)</Placeholder>.</li>
        <li>Journaux techniques de l&apos;hébergeur et des prestataires : <Placeholder>durée (proposition : 12 mois maximum)</Placeholder>.</li>
        <li>Emails de rappel et emails transactionnels (historique d&apos;envoi chez Resend) : <Placeholder>durée (proposition : 30 jours)</Placeholder>.</li>
        <li>Notes envoyées à l&apos;IA pour une synthèse : <Placeholder>durée de conservation chez Anthropic, à relever dans ses conditions en vigueur ; OnlyPok ne conserve pas la synthèse au-delà de ton compte</Placeholder>.</li>
      </ul>

      <h2>6. Cookies et traceurs</h2>
      <p>
        Le Site n&apos;utilise que des cookies nécessaires à son fonctionnement (session) et une mesure
        d&apos;audience sans cookie. Le détail est dans la{' '}
        <Link href="/legal/cookies">politique de cookies</Link>.
      </p>

      <h2>7. Tes droits</h2>
      <p>
        Tu disposes des droits d&apos;accès, de rectification, d&apos;effacement, de portabilité, de
        limitation et d&apos;opposition sur tes données, ainsi que du droit de définir des directives sur
        leur sort après ton décès. Pour les exercer, écris à <Contact />. Nous répondons dans un délai
        d&apos;un mois. Tu peux également introduire une réclamation auprès de la CNIL (
        <a href="https://www.cnil.fr" target="_blank" rel="noopener noreferrer">cnil.fr</a>).
      </p>

      <h2>8. Sécurité</h2>
      <p>
        Les échanges avec le Site sont chiffrés (HTTPS). L&apos;accès aux données est restreint et les mots
        de passe ne sont jamais stockés en clair.
      </p>
    </article>
  )
}
