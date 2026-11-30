import { test, expect } from '@playwright/test'
import { RATE_LIMITS, rateLimit, rateLimitShared, tooManyRequests } from '../../lib/rate-limit'

/* Rate limiting. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test rate-limit --reporter=list */

const okRpc = (rows: unknown) => async () => ({ data: rows, error: null })
const brokenRpc = async () => ({ data: null, error: { message: 'Could not find the function public.rate_limit_hit' } })

test.describe('Rate limiting', () => {
  test('bucket mémoire : laisse passer la limite, refuse au-delà', () => {
    const key = `t-mem:${Math.random()}`
    expect(rateLimit(key, 2, 60_000)).toEqual({ ok: true, retryAfter: 0 })
    expect(rateLimit(key, 2, 60_000).ok).toBe(true)
    const third = rateLimit(key, 2, 60_000)
    expect(third.ok).toBe(false)
    expect(third.retryAfter).toBeGreaterThanOrEqual(1)
    expect(third.retryAfter).toBeLessThanOrEqual(60)
  })

  test('429 avec Retry-After', async () => {
    const res = tooManyRequests(42)
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('42')
    expect((await res.json()).error).toBeTruthy()
  })

  test('partagé : suit la réponse de la RPC et passe la fenêtre en secondes', async () => {
    let args: unknown
    const rpc = async (_fn: string, a: unknown) => { args = a; return { data: [{ ok: false, retry_after: 17 }], error: null } }
    expect(await rateLimitShared('t-rpc:a', 10, 60_000, rpc)).toEqual({ ok: false, retryAfter: 17 })
    expect(args).toEqual({ p_key: 't-rpc:a', p_limit: 10, p_window_seconds: 60 })
    expect(await rateLimitShared('t-rpc:a', 10, 60_000, okRpc([{ ok: true, retry_after: 0 }]))).toEqual({ ok: true, retryAfter: 0 })
  })

  test('partagé : repli sur la mémoire quand la RPC échoue ou répond mal', async () => {
    const key = `t-fallback:${Math.random()}`
    expect((await rateLimitShared(key, 1, 60_000, brokenRpc)).ok).toBe(true)
    expect((await rateLimitShared(key, 1, 60_000, brokenRpc)).ok).toBe(false)
    const throwing = async () => { throw new Error('réseau') }
    expect((await rateLimitShared(`${key}:b`, 1, 60_000, throwing)).ok).toBe(true)
    expect((await rateLimitShared(`${key}:c`, 1, 60_000, okRpc([]))).ok).toBe(true)
    expect((await rateLimitShared(`${key}:c`, 1, 60_000, okRpc([]))).ok).toBe(false)
  })

  test('failClosed : refuse avec retryAfter 30 quand la RPC échoue, sans toucher la mémoire', async () => {
    const key = `t-closed:${Math.random()}`
    expect(await rateLimitShared(key, 5, 60_000, brokenRpc, { failClosed: true })).toEqual({ ok: false, retryAfter: 30 })
    const throwing = async () => { throw new Error('réseau') }
    expect(await rateLimitShared(key, 5, 60_000, throwing, { failClosed: true })).toEqual({ ok: false, retryAfter: 30 })
    // La RPC saine reste suivie normalement avec failClosed
    expect(await rateLimitShared(key, 5, 60_000, okRpc([{ ok: true }]), { failClosed: true })).toEqual({ ok: true, retryAfter: 0 })
  })

  test('journal du repli : au plus une fois par minute', async () => {
    const warn = console.warn
    const calls: unknown[] = []
    console.warn = (...a: unknown[]) => { calls.push(a) }
    const realNow = Date.now
    try {
      let t = realNow() + 10 * 60_000 // au-delà de tout log précédent
      Date.now = () => t
      await rateLimitShared('t-log:a', 5, 60_000, brokenRpc)
      await rateLimitShared('t-log:b', 5, 60_000, brokenRpc)
      expect(calls.length).toBe(1)
      t += 61_000
      await rateLimitShared('t-log:c', 5, 60_000, brokenRpc)
      expect(calls.length).toBe(2)
    } finally { console.warn = warn; Date.now = realNow }
  })

  test('entrée RATE_LIMITS.enhanceThumbnail définie', () => {
    expect(RATE_LIMITS.enhanceThumbnail.limit).toBeGreaterThan(0)
    expect(RATE_LIMITS.enhanceThumbnail.windowMs).toBeGreaterThan(0)
  })
})
