'use client'

// Regra de acréscimo no cartão da loja (migration 069) para as prévias do
// painel (Balcão, editar pedido, trocar pagamento). O valor que vale é o do
// servidor; aqui é só para mostrar antes de salvar.
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { CardFeeRule } from '@/lib/cardFee'

export interface CardFeeData {
  rule: CardFeeRule | null
  productFees: Record<string, number>
}

const cache = new Map<string, CardFeeData>()

export function useCardFeeRule(establishmentId: string | null | undefined): CardFeeData {
  const [data, setData] = useState<CardFeeData>(() => (establishmentId && cache.get(establishmentId)) || { rule: null, productFees: {} })
  useEffect(() => {
    if (!establishmentId) return
    let alive = true
    const supabase = createClient()
    Promise.all([
      supabase.from('establishments').select('*').eq('id', establishmentId).maybeSingle(),
      // Sem a migration 069 a coluna não existe: fica só sem os acréscimos por produto.
      supabase.from('products').select('id, card_fee').eq('establishment_id', establishmentId).not('card_fee', 'is', null),
    ]).then(([e, p]) => {
      const next: CardFeeData = {
        rule: (e.data as CardFeeRule | null) || null,
        productFees: Object.fromEntries(((p.data as { id: string; card_fee: number }[] | null) || []).map((x) => [x.id, Number(x.card_fee)])),
      }
      cache.set(establishmentId, next)
      if (alive) setData(next)
    })
    return () => {
      alive = false
    }
  }, [establishmentId])
  return data
}
