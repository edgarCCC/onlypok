import type { Metadata } from 'next'

/* page.tsx est un composant client : les métadonnées vivent dans ce layout. */
export const metadata: Metadata = {
  title: 'Créer un compte gratuit',
  description: 'Crée ton compte OnlyPok : trainer de ranges, tracker, formations vidéo et coaching 1:1 au poker. Inscription gratuite, sans abonnement.',
  alternates: { canonical: '/register' },
}

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return children
}
