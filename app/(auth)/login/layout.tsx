import type { Metadata } from 'next'

/* page.tsx est un composant client : les métadonnées vivent dans ce layout. */
export const metadata: Metadata = {
  title: 'Connexion',
  description: 'Connecte-toi à OnlyPok pour retrouver tes formations, tes sessions de coaching et ton tracker.',
  alternates: { canonical: '/login' },
  robots: { index: false, follow: true },
}

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children
}
