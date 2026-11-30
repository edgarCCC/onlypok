/* ─── Images de preuves des coachs de démonstration ───────────────────────────
   Une courbe de gains cumulés, sans texte, en 640 × 360, dessinée en SVG puis
   convertie en JPEG par sharp. Même coach et même catégorie : même courbe.

   Pourquoi pas picsum.photos (l'ancien seed) : next/image n'accepte que les
   images Supabase et YouTube (next.config.ts), et la CSP ne laisse passer que
   ces hôtes. Une preuve sur picsum faisait planter toute la fiche (« Bad beat »).
   Les images vont dans le bucket coach-proofs, sous mock/ ; le nettoyage
   (scripts/cleanup-mock-data.mjs) retire ce dossier.
──────────────────────────────────────────────────────────────────────────────── */
import sharp from 'sharp'

const W = 640
const H = 360
const PAD = { top: 28, right: 24, bottom: 32, left: 24 }

/* Tirage reproductible (mulberry32) à partir d'un texte */
function seeded(text) {
  let a = [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* Gains cumulés : une pente, du bruit, et sur le long terme un downswing au milieu */
function curve(seed, category) {
  const random = seeded(`${seed}-${category}`)
  const points = category === 'longterme' ? 420 : 260
  const drift = category === 'longterme' ? 0.55 : 0.4
  const values = [0]
  for (let i = 1; i < points; i++) {
    const swing = category === 'longterme' && i > points * 0.45 && i < points * 0.6 ? -1.1 : 0
    values.push(values[i - 1] + drift + swing + (random() - 0.5) * 6)
  }
  return values
}

function svg(values) {
  const min = Math.min(...values)
  const max = Math.max(...values)
  const x = (i) => PAD.left + (i / (values.length - 1)) * (W - PAD.left - PAD.right)
  const y = (v) => PAD.top + (1 - (v - min) / (max - min || 1)) * (H - PAD.top - PAD.bottom)
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const area = `${line} L${x(values.length - 1).toFixed(1)},${H - PAD.bottom} L${PAD.left},${H - PAD.bottom} Z`
  const grid = [0, 1, 2, 3, 4].map((k) => {
    const gy = PAD.top + (k / 4) * (H - PAD.top - PAD.bottom)
    return `<line x1="${PAD.left}" y1="${gy}" x2="${W - PAD.right}" y2="${gy}" stroke="#2B2F26" stroke-width="1"/>`
  }).join('')
  const zero = min < 0 && max > 0 ? `<line x1="${PAD.left}" y1="${y(0)}" x2="${W - PAD.right}" y2="${y(0)}" stroke="#6E7364" stroke-width="1" stroke-dasharray="4 4"/>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3DDC84" stop-opacity=".28"/><stop offset="1" stop-color="#3DDC84" stop-opacity="0"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="#121410"/>
  ${grid}${zero}
  <path d="${area}" fill="url(#fill)"/>
  <path d="${line}" fill="none" stroke="#3DDC84" stroke-width="2.5" stroke-linejoin="round"/>
</svg>`
}

/** L'image d'une preuve, en JPEG. */
export async function mockProofImage(seed, category) {
  return sharp(Buffer.from(svg(curve(seed, category)))).jpeg({ quality: 86 }).toBuffer()
}

/** Dépose l'image dans coach-proofs/mock/ et renvoie son adresse publique. */
export async function uploadMockProof(admin, seed, category) {
  const path = `mock/${seed}-${category}.jpg`
  const body = await mockProofImage(seed, category)
  const { error } = await admin.storage.from('coach-proofs').upload(path, body, { contentType: 'image/jpeg', upsert: true })
  if (error) throw new Error(`preuve ${path} : ${error.message}`)
  return admin.storage.from('coach-proofs').getPublicUrl(path).data.publicUrl
}
