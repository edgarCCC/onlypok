import type { Metadata } from 'next'
import Link from 'next/link'
import { CONTACT_EMAIL } from '@/lib/constants'

export const metadata: Metadata = {
  title: 'Mentions légales',
  description: 'Mentions légales de la plateforme OnlyPok.',
  robots: { index: false },
}

const Placeholder = ({ children }: { children: React.ReactNode }) => (
  <span className="legal-placeholder">[À COMPLÉTER : {children}]</span>
)

const isContactMissing = CONTACT_EMAIL.startsWith('[')

export default function MentionsLegalesPage() {
  return (
    <article>
      <h1>Mentions légales</h1>
      <p className="legal-updated">Dernière mise à jour : 30 novembre 2026</p>

      <h2>1. Éditeur du site</h2>
      <p>
        Le site <strong>OnlyPok</strong> (ci-après « le Site »), accessible à l&apos;adresse{' '}
        <Placeholder>nom de domaine définitif, une fois acquis</Placeholder>, est édité par :
      </p>
      <ul>
        <li><strong>Dénomination sociale</strong> : <Placeholder>raison sociale de la société, ou nom et prénom de l&apos;entrepreneur individuel</Placeholder></li>
        <li><strong>Forme juridique</strong> : <Placeholder>SAS, SARL, SASU, micro-entreprise…</Placeholder></li>
        <li><strong>Capital social</strong> : <Placeholder>montant en euros ; mention à supprimer si entreprise individuelle</Placeholder></li>
        <li><strong>Siège social</strong> : <Placeholder>adresse postale complète du siège, avec code postal et ville</Placeholder></li>
        <li><strong>SIREN / RCS</strong> : <Placeholder>numéro SIREN à 9 chiffres et ville du greffe d&apos;immatriculation (RCS), ou mention « RNE » pour une micro-entreprise</Placeholder></li>
        <li><strong>Numéro de TVA intracommunautaire</strong> : <Placeholder>numéro FR + 11 chiffres, ou « TVA non applicable, art. 293 B du CGI » en cas de franchise en base</Placeholder></li>
        <li><strong>Directeur de la publication</strong> : <Placeholder>nom, prénom et qualité (président, gérant…) de la personne responsable</Placeholder></li>
        <li>
          <strong>Contact</strong> :{' '}
          {isContactMissing ? (
            <Placeholder>adresse email de contact, à renseigner dans CONTACT_EMAIL (lib/constants.ts)</Placeholder>
          ) : (
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          )}
        </li>
        <li><strong>Téléphone</strong> : <Placeholder>numéro de téléphone, ou supprimer la ligne si l&apos;éditeur est une personne morale ayant fourni un autre moyen de contact direct</Placeholder></li>
      </ul>

      <h2>2. Hébergement</h2>
      <p>
        Le Site est hébergé par <strong>Vercel Inc.</strong>, 440 N Barranca Ave #4133, Covina, CA 91723,
        États-Unis ;{' '}
        <a href="https://vercel.com" target="_blank" rel="noopener noreferrer">vercel.com</a>.
      </p>
      <p>
        La base de données (comptes, contenus) est fournie par <strong>Supabase</strong> ;{' '}
        <a href="https://supabase.com" target="_blank" rel="noopener noreferrer">supabase.com</a>.
        Entité contractante et adresse : <Placeholder>entité juridique exacte (Supabase, Inc. ou Supabase Pte. Ltd.) et adresse, à relever dans la politique de confidentialité et les conditions de service de Supabase en vigueur ; ajouter la région choisie pour le projet</Placeholder>.
      </p>

      <h2>3. Nature du service</h2>
      <p>
        OnlyPok est une plateforme de <strong>formation et de coaching au poker</strong> : formations
        vidéo, vidéos, séances de coaching individuelles et outils d&apos;entraînement. OnlyPok{' '}
        <strong>ne propose aucun jeu d&apos;argent</strong>, ne permet aucune mise en argent réel et
        n&apos;est pas un opérateur de jeux au sens de la loi n° 2010-476 du 12 mai 2010.
      </p>

      <h2>4. Propriété intellectuelle</h2>
      <p>
        La marque OnlyPok, le logo, la structure du Site, les textes, les graphismes et les outils
        d&apos;entraînement sont protégés par le droit de la propriété intellectuelle. Toute reproduction,
        représentation ou diffusion, totale ou partielle, sans autorisation écrite préalable de
        l&apos;éditeur est interdite.
      </p>
      <p>
        Les contenus publiés par les coachs (formations, vidéos, descriptions) restent la propriété de
        leurs auteurs, qui concèdent à OnlyPok une licence de diffusion sur la plateforme dans les
        conditions prévues par les{' '}
        <Link href="/legal/cgu">conditions générales</Link>. Leur reproduction ou leur partage en dehors
        de la plateforme est interdit.
      </p>

      <h2>5. Données personnelles</h2>
      <p>
        Le traitement des données personnelles, les durées de conservation et les droits d&apos;accès, de
        rectification, d&apos;effacement et d&apos;opposition sont détaillés dans la{' '}
        <Link href="/legal/confidentialite">politique de confidentialité</Link>. Pour toute demande, le
        contact indiqué à l&apos;article 1 peut être utilisé. En cas de difficulté, une réclamation peut
        être adressée à la CNIL (cnil.fr).
      </p>

      <h2>6. Signalement de contenu</h2>
      <p>
        Tout contenu manifestement illicite, tout contenu portant atteinte aux droits d&apos;un tiers ou
        tout dysfonctionnement peut être signalé à l&apos;éditeur via le contact indiqué à l&apos;article 1.
        Le signalement doit préciser l&apos;adresse de la page concernée, la description du contenu, les
        motifs du signalement et l&apos;identité de son auteur. Les contenus signalés à bon droit sont retirés
        dans les meilleurs délais.
      </p>
    </article>
  )
}
