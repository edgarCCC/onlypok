import { ImageResponse } from 'next/og'
import { formatPrice, publicPrice } from '@/lib/fees'
import { clip } from '@/lib/seo'
import { getFormation } from './get-formation'

export const alt = 'Formation de poker sur OnlyPok'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

/* Aucune image externe : titre, coach et prix en texte, polices système de l'image. */
export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { data: f } = await getFormation(id)
  const title = clip(f?.title ?? 'Formation poker', 90)
  const coach: string | null = f?.coach?.username ?? null
  const price = f && Number.isFinite(Number(f.price)) ? Number(f.price) : null
  const priceLabel = price === null ? null : price === 0 ? 'Gratuit' : formatPrice(publicPrice(f?.content_type, price))

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: '#0E0F0C', color: '#F4F6EE', padding: 72 }}>
        <div style={{ display: 'flex', alignItems: 'center', fontSize: 34, fontWeight: 800, letterSpacing: 4 }}>
          ONLYPOK
          <div style={{ width: 14, height: 14, borderRadius: 7, background: '#C8F031', marginLeft: 10, marginTop: 6 }} />
        </div>
        <div style={{ display: 'flex', fontSize: 68, fontWeight: 800, lineHeight: 1.1 }}>{title}</div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 38 }}>
          <div style={{ display: 'flex' }}>{coach ? `par ${coach}` : ''}</div>
          {priceLabel ? <div style={{ display: 'flex', color: '#0E0F0C', background: '#C8F031', padding: '10px 28px', borderRadius: 999, fontWeight: 800 }}>{priceLabel}</div> : null}
        </div>
      </div>
    ),
    { ...size },
  )
}
