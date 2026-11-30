/* M1 — packs de coaching (formations.coaching_packs, jsonb écrit par le coach
   depuis le navigateur) : jamais lus tels quels côté serveur. `hours` borne la
   boucle de création des séances (lib/bookings.ts) et `price` fixe le montant
   Stripe (checkout). Sans réseau : testé seul (tests/e2e/coaching-packs.spec.ts). */

export const PACK_MAX_HOURS = 20
export const PACK_MAX_PRICE = 10_000

export interface CoachingPack { hours: number; price: number; label: string | null }
export type PackCheck = { ok: true; pack: CoachingPack } | { ok: false; reason: string }

/** Pack validé : `hours` entier de 1 à 20 (absent = 1 séance, comme avant),
    `price` nombre fini, > 0 et ≤ 10 000. Aucune conversion de chaîne. */
export function checkPack(raw: unknown): PackCheck {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'pack absent ou mal formé' }
  const { hours = 1, price, label } = raw as { hours?: unknown; price?: unknown; label?: unknown }
  if (typeof hours !== 'number' || !Number.isInteger(hours) || hours < 1 || hours > PACK_MAX_HOURS) {
    return { ok: false, reason: `hours invalide (${String(hours).slice(0, 20)})` }
  }
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0 || price > PACK_MAX_PRICE) {
    return { ok: false, reason: `price invalide (${String(price).slice(0, 20)})` }
  }
  return { ok: true, pack: { hours, price, label: typeof label === 'string' ? label : null } }
}
