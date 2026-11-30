import type { Metadata } from 'next'

/* page.tsx est un composant client : les métadonnées vivent dans ce layout. */
export const metadata: Metadata = {
  title: 'Devenir coach de poker',
  description: 'Publie tes formations, tes vidéos et tes offres de coaching 1:1 sur OnlyPok. Tu gères ton agenda, tes élèves réservent et paient en ligne.',
  alternates: { canonical: '/become-coach' },
}

export default function BecomeCoachLayout({ children }: { children: React.ReactNode }) {
  return children
}
