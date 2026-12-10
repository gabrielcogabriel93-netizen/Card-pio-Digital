import { cache } from 'react'
import { createPublicClient } from '@/lib/supabase/public'
import type { PublicEstablishment } from '@/types'

// Uma consulta por request, compartilhada entre página, metadados,
// imagem de prévia e manifest (React cache deduplica).
export const getPublicEstablishment = cache(async (slug: string): Promise<PublicEstablishment | null> => {
  const supabase = createPublicClient()
  const { data } = await supabase.from('public_establishments').select('*').eq('slug', slug).maybeSingle()
  return (data as PublicEstablishment | null) || null
})

// Link trocado pelo lojista (migration 068): devolve o slug atual de um
// slug antigo, para o cardápio redirecionar QR codes e links já divulgados.
export async function resolveRenamedSlug(slug: string): Promise<string | null> {
  try {
    const supabase = createPublicClient()
    const { data, error } = await supabase.rpc('resolve_store_slug', { p_slug: slug })
    if (error || typeof data !== 'string' || !data || data === slug) return null
    return data
  } catch {
    return null
  }
}
