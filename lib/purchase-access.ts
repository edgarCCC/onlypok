import type { SupabaseClient } from '@supabase/supabase-js'

/* Contrôle d'accès à un achat, sans aucun import serveur : utilisable depuis un composant client
   (learn/page.tsx) comme depuis le serveur. lib/purchases.ts le réexporte. */

/* refunded_at absente = sql/purchase-refunds.sql pas encore exécuté. */
export const isRefundColumnMissing = (err: { code?: string; message?: string } | null): boolean =>
  !!err && (err.code === '42703' || err.code === 'PGRST204') && (err.message ?? '').includes('refunded_at')

/* Achat valable (non remboursé) de ce contenu par cet utilisateur. Avant le
   SQL, repli explicite sans le filtre (loggué) : comportement d'avant R9.
   Lève une erreur si la lecture échoue : l'appelant décide quoi en faire. */
export async function hasActivePurchase(
  client: SupabaseClient,
  formationId: string,
  userId: string,
): Promise<boolean> {
  const base = () => client.from('formation_purchases').select('id')
    .eq('formation_id', formationId).eq('user_id', userId).limit(1)
  const { data, error } = await base().is('refunded_at', null)
  if (!error) return (data?.length ?? 0) > 0
  if (!isRefundColumnMissing(error)) throw new Error(error.message)
  console.error('[purchases] refunded_at absente (sql/purchase-refunds.sql à exécuter) : achats remboursés non filtrés')
  const legacy = await base()
  if (legacy.error) throw new Error(legacy.error.message)
  return (legacy.data?.length ?? 0) > 0
}

