'use client'

// Escolha de variações de um produto (Balcão e editar pedido).
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useEscapeKey } from '@/lib/useEscapeKey'
import type { Product, CartItem, VariationGroup, VariationOption } from '@/types'
import { X, Loader2, AlertCircle } from 'lucide-react'

// Variation Modal Component
export function VariationModal({
  product,
  onConfirm,
  onClose,
}: {
  product: Product
  onConfirm: (variations: CartItem['variations']) => void
  onClose: () => void
}) {
  const [groups, setGroups] = useState<(VariationGroup & { options: VariationOption[] })[]>([])
  const [selected, setSelected] = useState<Record<string, string[]>>({})
  const [loading, setLoading] = useState(true)
  const [attemptedConfirm, setAttemptedConfirm] = useState(false)

  useEscapeKey(onClose, true)

  useEffect(() => {
    // Definida dentro do efeito (em vez de uma função à parte referenciada
    // por nome) só pra deixar explícito de que `product.id` é a única
    // dependência real — evita o dilema de recriar a função a cada render
    // (entraria em loop se viesse do escopo do componente) vs. memoizar
    // com useCallback só por causa de um único uso.
    async function loadVariations() {
      const supabase = createClient()
      const { data } = await supabase
        .from('variation_groups')
        .select('*, options:variation_options(*)')
        .eq('product_id', product.id)
        .order('display_order')

      if (data) {
        setGroups(data)
        // Initialize selections
        const initial: Record<string, string[]> = {}
        data.forEach(g => {
          initial[g.id] = []
        })
        setSelected(initial)
      }
      setLoading(false)
    }

    loadVariations()
  }, [product.id])

  const toggleOption = (groupId: string, optionId: string, allowMultiple: boolean) => {
    setSelected(prev => {
      const current = [...(prev[groupId] || [])]
      if (allowMultiple) {
        const index = current.indexOf(optionId)
        if (index >= 0) {
          current.splice(index, 1)
        } else {
          current.push(optionId)
        }
      } else {
        return { ...prev, [groupId]: [optionId] }
      }
      return { ...prev, [groupId]: current }
    })
  }

  const handleConfirm = () => {
    const variations: CartItem['variations'] = []
    groups.forEach(group => {
      const selectedOptions = selected[group.id] || []
      selectedOptions.forEach(optId => {
        const option = group.options.find(o => o.id === optId)
        if (option) {
          variations.push({
            group_name: group.name,
            option_name: option.name,
            price_delta: Number(option.price_delta),
          })
        }
      })
    })
    onConfirm(variations)
  }

  const missingGroups = groups.filter((group) => group.is_required && (selected[group.id]?.length || 0) === 0)

  const handleConfirmClick = () => {
    if (missingGroups.length > 0) {
      setAttemptedConfirm(true)
      return
    }
    handleConfirm()
  }

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
        <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" />
        <div className="relative bg-white pb-safe animate-slide-up sm:animate-fade-in rounded-t-3xl sm:rounded-2xl p-6 max-h-[92dvh] sm:max-h-[90vh] overflow-y-auto">
          <Loader2 size={24} className="animate-spin text-primary-500" />
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative bg-white pb-safe rounded-t-3xl sm:rounded-2xl shadow-xl w-full max-w-md max-h-[80vh] overflow-y-auto animate-slide-up sm:animate-fade-in">
        <div className="sticky top-0 bg-white border-b border-gray-200 px-6 py-4 rounded-t-3xl sm:rounded-t-2xl flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">{product.name}</h2>
            <p className="text-sm text-gray-500">Selecione as variações</p>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-gray-100 rounded">
            <X size={20} />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {groups.map(group => {
            const groupMissing = attemptedConfirm && group.is_required && (selected[group.id]?.length || 0) === 0
            return (
            <div key={group.id} className={groupMissing ? 'border border-red-300 bg-red-50/50 rounded-lg p-3 -m-3' : ''}>
              <div className="flex items-center gap-2 mb-3">
                <h3 className="font-medium text-gray-900">{group.name}</h3>
                {group.is_required && (
                  <span className="text-xs text-red-500">*Obrigatório</span>
                )}
              </div>
              {groupMissing && (
                <p className="text-xs text-red-600 mb-2">Escolha uma opção para continuar.</p>
              )}
              <div className="space-y-2">
                {group.options.map(option => {
                  const isSelected = (selected[group.id] || []).includes(option.id)
                  return (
                    <button
                      key={option.id}
                      onClick={() => toggleOption(group.id, option.id, group.allow_multiple)}
                      className={`w-full flex items-center justify-between p-3 rounded-lg border-2 transition-colors ${
                        isSelected
                          ? 'border-primary-500 bg-primary-50'
                          : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <span className="font-medium text-sm">{option.name}</span>
                      {option.price_delta > 0 && (
                        <span className="text-sm text-primary-600">
                          + R$ {Number(option.price_delta).toFixed(2)}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
            )
          })}
        </div>

        <div className="sticky bottom-0 bg-white border-t border-gray-200 px-6 py-4">
          {attemptedConfirm && missingGroups.length > 0 && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-3 text-sm text-red-700 flex items-start gap-2">
              <AlertCircle size={16} className="flex-shrink-0 mt-0.5" />
              <span>Escolha uma opção em: <strong>{missingGroups.map((g) => g.name).join(', ')}</strong>.</span>
            </div>
          )}
          <button
            onClick={handleConfirmClick}
            className="btn-primary w-full"
          >
            Adicionar ao Carrinho
          </button>
        </div>
      </div>
    </div>
  )
}
