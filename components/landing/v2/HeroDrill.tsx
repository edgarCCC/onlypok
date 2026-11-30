'use client'
// Le drill du hero, côté navigateur. La première main se tire parmi quatre ouvertures à 100 bb, livrées avec la page : rien à attendre.
// Pendant qu'elle se joue, le jeu complet de spots se charge : les mains suivantes mêlent ouvertures, réponses à une ouverture et 3-bets (heroPlan).
import { useEffect, useMemo, useState } from 'react'
import SpotDrill from '@/components/trainer/SpotDrill'
import type { SpotDeal } from '@/components/trainer/spot-drill'
import { loadSpots, readSpot, type RawSpot, type Spot } from '@/lib/ranges/spots'
import { LANDING_ROUTES } from '@/lib/routes'
import { FIRST_FILTER, HERO_FILTER, HERO_HANDS, heroPitch, heroPlan } from './hero-drill'

const HERO_CTA = { href: LANDING_ROUTES.trainerRanges, label: 'Créer mon compte pour continuer' }

interface HeroDrillProps {
  /** Les ouvertures de la première main, livrées avec la page. */
  starters: RawSpot[]
}

export default function HeroDrill({ starters }: HeroDrillProps) {
  const first = useMemo(() => starters.map(readSpot), [starters])
  const [all, setAll] = useState<Spot[] | null>(null)

  // Si le chargement échoue, la série continue sur les ouvertures de départ : le module reste jouable, il n'y a rien à annoncer au visiteur.
  // L'erreur est tout de même consignée : sans ces spots, la landing ne montre plus de 3-bet.
  useEffect(() => {
    let alive = true
    loadSpots()
      .then((list) => { if (alive) setAll(list) })
      .catch((error: unknown) => console.error('[landing] spots du trainer non chargés :', error instanceof Error ? error.message : error))
    return () => { alive = false }
  }, [])

  // Donne fixe, jamais montrée : elle réserve la place du module avant le tirage, identique sur le serveur et dans le navigateur.
  const placeholder = useMemo<SpotDeal | undefined>(() => {
    const spot = first.find((item) => item.hero === 'BTN') ?? first[0]
    return spot ? { spot, hand: 'AKs', cards: ['A h', 'K h'] } : undefined
  }, [first])

  return (
    <SpotDrill
      spots={all ?? first}
      filter={all ? HERO_FILTER : FIRST_FILTER}
      plan={heroPlan}
      placeholder={placeholder}
      count={HERO_HANDS}
      keyScope="tool"
      cta={HERO_CTA}
      pitch={heroPitch}
      withRange={false}
    />
  )
}
