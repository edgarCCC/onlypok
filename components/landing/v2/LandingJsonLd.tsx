import JsonLd from '@/components/seo/JsonLd'
import { getAppUrl } from '@/lib/app-origin'

/* Organization + WebSite : un seul @graph, URL de base lue via getAppUrl(). */
export default function LandingJsonLd() {
  const base = getAppUrl()
  return (
    <JsonLd
      data={{
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'Organization',
            '@id': `${base}/#organization`,
            name: 'OnlyPok',
            url: base,
            description: 'Formations, coaching et outils pour progresser au poker.',
          },
          {
            '@type': 'WebSite',
            '@id': `${base}/#website`,
            name: 'OnlyPok',
            url: base,
            inLanguage: 'fr',
            publisher: { '@id': `${base}/#organization` },
          },
        ],
      }}
    />
  )
}
