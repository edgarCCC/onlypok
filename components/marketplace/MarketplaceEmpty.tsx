'use client'
import EmptyState from '@/components/ui/EmptyState'
import Button from '@/components/ui/Button'

export type MarketplaceKind = 'formations' | 'videos' | 'coaching'
export type MarketplaceRole = 'coach' | 'student' | null

/** Seuil sous lequel une liste s'affiche en une seule rangée plutôt qu'en rangées thématiques
 *  qui répéteraient les mêmes cartes (aligné sur SHOWCASE_MIN_CONTENTS de lib/showcase.ts, serveur seulement). */
export const FEW_ITEMS = 6

const COPY: Record<MarketplaceKind, { title: string; body: string; noun: string }> = {
  formations: {
    title: 'Les premières formations arrivent',
    body: 'Les coachs préparent leurs formations. Elles apparaîtront ici dès leur publication.',
    noun: 'Aucune formation ne correspond à ces filtres pour l’instant.',
  },
  videos: {
    title: 'Les premières vidéos arrivent',
    body: 'Replays et analyses de mains apparaîtront ici dès que les coachs les mettront en ligne.',
    noun: 'Aucune vidéo ne correspond à ces filtres pour l’instant.',
  },
  coaching: {
    title: 'Les premiers coachs arrivent',
    body: 'Les coachs finalisent leur profil. Tu pourras réserver une séance dès qu’ils seront en ligne.',
    noun: 'Aucun coach ne correspond à cette recherche pour l’instant.',
  },
}

/* ─── État vide de la marketplace : catalogue vide, ou recherche sans résultat ─── */
export default function MarketplaceEmpty({ kind, role, filterLabel, onClearFilters }: {
  kind: MarketplaceKind
  role: MarketplaceRole
  /** Résumé des filtres actifs : présent = « Aucun résultat pour … ». */
  filterLabel?: string
  onClearFilters?: () => void
}) {
  const copy = COPY[kind]

  if (filterLabel) {
    return (
      <EmptyState
        titleAs="h2"
        title={`Aucun résultat pour « ${filterLabel} »`}
        action={onClearFilters ? <Button onClick={onClearFilters}>Effacer les filtres</Button> : undefined}>
        {copy.noun}
      </EmptyState>
    )
  }

  return (
    <EmptyState
      titleAs="h2"
      title={copy.title}
      action={
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px 20px', marginTop: 4 }}>
          {role === 'coach'
            ? <Button href="/coach/formations">Publie ton premier contenu</Button>
            : <Button href="/become-coach">Tu es coach ? Propose tes contenus</Button>}
          {role === 'student' && (
            <Button variant="link" href="/trainer" arrow="right">Travaille tes ranges au trainer</Button>
          )}
        </div>
      }>
      {copy.body}
    </EmptyState>
  )
}
