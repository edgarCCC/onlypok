import { test, expect } from '@playwright/test'
import { createMeetingRoom } from '../../lib/bookings'

/* Salle Daily créée à l'acceptation. Sans serveur ni appel réseau (fetch simulé) :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test meeting-room --workers=1 --reporter=list */

const ID = 'c20274c4-4bde-4007-bb95-1e99c13fecb9'
const ROOM = 'onlypok-c20274c44bde4007'
const SLOT = '2026-12-10T13:00:00.000Z'
const EXP = Date.parse(SLOT) / 1000 + 2 * 3600

type Call = { url: string; body: { name?: string; properties: { exp: number } } }

function stubFetch(responses: Array<{ status: number; json: unknown } | Error>): Call[] {
  const calls: Call[] = []
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) })
    const next = responses.shift()!
    if (next instanceof Error) throw next
    return new Response(JSON.stringify(next.json), { status: next.status })
  }) as typeof fetch
  return calls
}

test.describe('createMeetingRoom', () => {
  const realFetch = globalThis.fetch
  test.beforeEach(() => { process.env.DAILY_API_KEY = 'test-key' })
  test.afterEach(() => { globalThis.fetch = realFetch })

  test('crée la salle avec une expiration 2 h après le créneau', async () => {
    const calls = stubFetch([{ status: 200, json: { url: `https://onlypok.daily.co/${ROOM}` } }])
    expect(await createMeetingRoom(ID, SLOT)).toBe(`https://onlypok.daily.co/${ROOM}`)
    expect(calls).toHaveLength(1)
    expect(calls[0].body.name).toBe(ROOM)
    expect(calls[0].body.properties.exp).toBe(EXP)
  })

  test('séance replanifiée : la salle existante est recalée sur le nouveau créneau', async () => {
    const calls = stubFetch([
      { status: 400, json: { error: 'invalid-request-error', info: `a room named ${ROOM} already exists` } },
      { status: 200, json: { url: `https://onlypok.daily.co/${ROOM}` } },
    ])
    expect(await createMeetingRoom(ID, SLOT)).toBe(`https://onlypok.daily.co/${ROOM}`)
    expect(calls[1].url).toBe(`https://api.daily.co/v1/rooms/${ROOM}`)
    expect(calls[1].body.properties.exp).toBe(EXP)
  })

  test('Daily en panne : repli Jitsi, l’acceptation continue', async () => {
    stubFetch([new Error('The operation was aborted due to timeout')])
    expect(await createMeetingRoom(ID, SLOT)).toMatch(/^https:\/\/meet\.jit\.si\/onlypok-/)
  })
})
