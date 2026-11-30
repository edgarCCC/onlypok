import { getAppUrl } from '@/lib/app-origin'
import type { MetadataRoute } from 'next'
import { PUBLIC_ROUTES } from '@/lib/routes'
import { createAdminSupabaseClient } from '@/lib/supabase/server'

const BASE_URL = getAppUrl()

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticRoutes: MetadataRoute.Sitemap = PUBLIC_ROUTES.map(({ path, changeFrequency, priority }) => ({
    url: `${BASE_URL}${path}`,
    changeFrequency,
    priority,
  }))

  try {
    const admin = createAdminSupabaseClient()
    const { data: formations } = await admin
      .from('formations')
      .select('id, updated_at, created_at')
      .eq('published', true)
      .limit(500)

    const formationRoutes: MetadataRoute.Sitemap = (formations ?? []).map((f: { id: string; updated_at?: string | null; created_at?: string | null }) => ({
      url: `${BASE_URL}/formations/${f.id}`,
      lastModified: f.updated_at ?? f.created_at ?? undefined,
      changeFrequency: 'weekly',
      priority: 0.8,
    }))

    const { data: coaches } = await admin
      .from('profiles')
      .select('id, created_at')
      .eq('role', 'coach')
      .eq('onboarding_completed', true)
      .limit(500)

    const coachRoutes: MetadataRoute.Sitemap = (coaches ?? []).map((c: { id: string; created_at?: string | null }) => ({
      url: `${BASE_URL}/coaches/${c.id}`,
      lastModified: c.created_at ?? undefined,
      changeFrequency: 'weekly',
      priority: 0.7,
    }))

    return [...staticRoutes, ...formationRoutes, ...coachRoutes]
  } catch {
    return staticRoutes
  }
}
