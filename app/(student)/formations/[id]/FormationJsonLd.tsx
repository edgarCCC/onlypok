import JsonLd from '@/components/seo/JsonLd'
import { getAppUrl } from '@/lib/app-origin'
import { publicPrice } from '@/lib/fees'

interface FormationJsonLdProps {
  id: string
  formation: { title?: string | null; description?: string | null; price?: number | string | null; content_type?: string | null; coach?: { id?: string; username?: string | null } | null }
}

/* Course (schema.org) : fournisseur = le coach, offre en EUR au prix payé par l'élève. */
export default function FormationJsonLd({ id, formation }: FormationJsonLdProps) {
  const base = getAppUrl()
  const url = `${base}/formations/${encodeURIComponent(id)}`
  const price = Number(formation.price)
  const coach = formation.coach
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Course',
    name: formation.title ?? 'Formation poker',
    ...(formation.description?.trim() ? { description: formation.description.trim() } : {}),
    url,
    inLanguage: 'fr',
    provider: coach?.username
      ? { '@type': 'Person', name: coach.username, ...(coach.id ? { url: `${base}/coaches/${encodeURIComponent(coach.id)}` } : {}) }
      : { '@type': 'Organization', name: 'OnlyPok', url: base },
    ...(Number.isFinite(price)
      ? { offers: { '@type': 'Offer', price: publicPrice(formation.content_type, price).toFixed(2), priceCurrency: 'EUR', url, availability: 'https://schema.org/InStock' } }
      : {}),
  }
  return <JsonLd data={data} />
}
