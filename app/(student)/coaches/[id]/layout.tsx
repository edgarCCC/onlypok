import type { Metadata } from 'next'
import { createServerSupabaseClient } from '@/lib/supabase/server'
import { clip, TITLE_MAX, DESCRIPTION_MAX } from '@/lib/seo'
import { getAppUrl } from '@/lib/app-origin'
import JsonLd from '@/components/seo/JsonLd'

/* page.tsx est un composant client : generateMetadata vit donc dans ce layout, sans toucher au rendu. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const supabase = await createServerSupabaseClient()
  const { data: c } = await supabase
    .from('profiles')
    .select('username, bio, avatar_url, variants, onboarding_completed')
    .eq('id', id)
    .eq('role', 'coach')
    .maybeSingle()

  if (!c) return { robots: { index: false, follow: false } }

  const name = c.username ?? 'Coach'
  const variants = ((c.variants as string[] | null) ?? []).join(', ')
  const title = clip(`${name}, coach de poker`, TITLE_MAX)
  const description = clip(
    c.bio?.trim() || `${name} te coache au poker${variants ? ` (${variants})` : ''} sur OnlyPok. Apprends des meilleurs, progresse vite.`,
    DESCRIPTION_MAX,
  )

  return {
    title,
    description,
    alternates: { canonical: `/coaches/${id}` },
    robots: c.onboarding_completed ? undefined : { index: false, follow: false },
    openGraph: {
      title,
      description,
      url: `/coaches/${id}`,
      type: 'profile',
      ...(c.avatar_url ? { images: [{ url: c.avatar_url }] } : {}),
    },
  }
}

/* Person (schema.org) en composant serveur : page.tsx est client. Même lecture que generateMetadata, uniquement pour un coach au profil terminé. */
async function CoachJsonLd({ id }: { id: string }) {
  const supabase = await createServerSupabaseClient()
  const { data: c } = await supabase
    .from('profiles')
    .select('username, bio, avatar_url, onboarding_completed')
    .eq('id', id)
    .eq('role', 'coach')
    .maybeSingle()
  if (!c?.onboarding_completed) return null

  return (
    <JsonLd
      data={{
        '@context': 'https://schema.org',
        '@type': 'Person',
        name: c.username ?? 'Coach',
        jobTitle: 'Coach de poker',
        url: `${getAppUrl()}/coaches/${encodeURIComponent(id)}`,
        ...(c.bio?.trim() ? { description: c.bio.trim() } : {}),
        ...(c.avatar_url ? { image: c.avatar_url } : {}),
        worksFor: { '@type': 'Organization', name: 'OnlyPok', url: getAppUrl() },
      }}
    />
  )
}

export default async function CoachProfileLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params
  return (
    <>
      <CoachJsonLd id={id} />
      {children}
    </>
  )
}
