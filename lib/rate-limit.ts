/**
 * Rate-limiter.
 *
 * rateLimit : bucket mémoire par clé, synchrone. Non partagé entre instances
 * serverless : suffit pour les routes publiques peu sensibles.
 * rateLimitShared : compteur partagé dans Supabase (sql/rate-limit.sql), avec
 * repli sur le bucket mémoire si la RPC manque ou échoue (fail-open : une
 * panne Supabase ne doit pas bloquer un paiement). Avec { failClosed: true },
 * un échec de la RPC refuse la requête (routes coûteuses : IA).
 */

interface Bucket {
  count: number
  reset: number
}

const buckets = new Map<string, Bucket>()

export interface RateLimitResult {
  ok: boolean
  retryAfter: number // secondes avant la prochaine tentative autorisée
}

export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now()

  // Purge opportuniste des buckets expirés (borne la taille de la Map)
  if (buckets.size > 5000) {
    for (const [k, b] of buckets) {
      if (now > b.reset) buckets.delete(k)
    }
  }

  const bucket = buckets.get(key)
  if (!bucket || now > bucket.reset) {
    buckets.set(key, { count: 1, reset: now + windowMs })
    return { ok: true, retryAfter: 0 }
  }

  if (bucket.count >= limit) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((bucket.reset - now) / 1000)) }
  }

  bucket.count += 1
  return { ok: true, retryAfter: 0 }
}

/** Limites des routes branchées sur rateLimitShared (clé : `nom:userId`). */
export const RATE_LIMITS = {
  checkout:            { limit: 10, windowMs: 60_000 },
  verifySession:       { limit: 10, windowMs: 60_000 },  // C1 : retour de paiement, relu chez Stripe
  bookingAction:       { limit: 20, windowMs: 60_000 },  // confirm-slot, accept, decline, cancel
  upload:              { limit: 20, windowMs: 600_000 },
  coachApply:          { limit: 5,  windowMs: 60_000 },
  coachOnboarding:     { limit: 10, windowMs: 60_000 },
  synthesize:          { limit: 15, windowMs: 60_000 },
  enhanceThumbnail:    { limit: 10, windowMs: 60_000 },  // fetch + sharp, lourd
  progress:            { limit: 90, windowMs: 60_000 },  // progression vidéo : un envoi toutes les 15 s, plus pause, fin et fermeture
} as const

type RateLimitRpc = (fn: 'rate_limit_hit', args: { p_key: string; p_limit: number; p_window_seconds: number }) =>
  PromiseLike<{ data: unknown; error: { message: string } | null }>

const FALLBACK_LOG_INTERVAL_MS = 60_000
let lastFallbackLog = 0

/**
 * Limite partagée entre instances (table public.rate_limits). `rpc` n'est
 * passé que par les tests ; par défaut, client service role.
 */
export async function rateLimitShared(
  key: string, limit: number, windowMs: number, rpc?: RateLimitRpc,
  opts: { failClosed?: boolean } = {},
): Promise<RateLimitResult> {
  try {
    if (!rpc) {
      // Import tardif : lib/supabase/server tire next/headers, inutile hors requête.
      const { createAdminSupabaseClient } = await import('./supabase/server')
      const admin = createAdminSupabaseClient()
      rpc = (fn, args) => admin.rpc(fn, args)
    }
    const { data, error } = await rpc('rate_limit_hit', {
      p_key: key, p_limit: limit, p_window_seconds: Math.max(1, Math.ceil(windowMs / 1000)),
    })
    if (error) throw new Error(error.message)
    const row = (Array.isArray(data) ? data[0] : data) as { ok?: unknown; retry_after?: unknown } | null
    if (typeof row?.ok !== 'boolean') throw new Error('réponse inattendue')
    return { ok: row.ok, retryAfter: row.ok ? 0 : Math.max(1, Number(row.retry_after) || 1) }
  } catch (err) {
    const now = Date.now()
    if (now - lastFallbackLog >= FALLBACK_LOG_INTERVAL_MS) {
      lastFallbackLog = now
      console.warn(`[rate-limit] rate_limit_hit indisponible (lance sql/rate-limit.sql ?), ${opts.failClosed ? 'refus (failClosed)' : 'repli sur la mémoire'} :`,
        err instanceof Error ? err.message : err)
    }
    if (opts.failClosed) return { ok: false, retryAfter: 30 }
    return rateLimit(key, limit, windowMs)
  }
}

/** Réponse 429 standard (à renvoyer telle quelle depuis une route). */
export function tooManyRequests(retryAfter: number): Response {
  return new Response(
    JSON.stringify({ error: 'Trop de requêtes, réessaie dans un instant.' }),
    { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': String(retryAfter) } },
  )
}
