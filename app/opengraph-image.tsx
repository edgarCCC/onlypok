import { ImageResponse } from 'next/og'

export const alt = 'OnlyPok — Formations, coaching et outils pour progresser au poker'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

/* Image par défaut du site ; twitter-image la réexporte (summary_large_image). */
export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: '#0E0F0C', color: '#F4F6EE', padding: 80 }}>
        <div style={{ display: 'flex', alignItems: 'center', fontSize: 52, fontWeight: 800, letterSpacing: 6 }}>
          ONLYPOK
          <div style={{ width: 20, height: 20, borderRadius: 10, background: '#C8F031', marginLeft: 14, marginTop: 10 }} />
        </div>
        <div style={{ display: 'flex', fontSize: 76, fontWeight: 800, lineHeight: 1.1, maxWidth: 980 }}>
          Formations, coaching et outils pour progresser au poker
        </div>
      </div>
    ),
    { ...size },
  )
}
