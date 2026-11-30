import { cache } from 'react'
import { createServerSupabaseClient } from '@/lib/supabase/server'

/* Une seule lecture par requête, partagée par generateMetadata, la page, le JSON-LD et l'image Open Graph. */
export const getFormation = cache(async (id: string) => {
  const supabase = await createServerSupabaseClient()
  return supabase
    .from('formations')
    .select('*, coach:profiles(id, username, bio, avatar_url, created_at, variants, years_experience, rooms, advantages, target_players, is_pro)')
    .eq('id', id)
    .single()
})
