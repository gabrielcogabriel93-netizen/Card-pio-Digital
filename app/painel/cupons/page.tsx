'use client'

import { PageSkeleton } from '@/components/PageLoading'
import { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import { log, logError } from '@/lib/logger'
import { useEscapeKey } from '@/lib/useEscapeKey'
import type { Coupon } from '@/types'
import { FeatureGate } from '@/components/FeatureGate'
import { useSubscription } from '@/contexts/SubscriptionContext'
import { Plus, Edit2, Trash2, X, Loader2, Tag, ToggleLeft, ToggleRight } from 'lucide-react'
import { toast, confirmDialog } from '@/components/Feedback'

export default function CuponsPage() {
  const { hasCompletoAccess } = useSubscription()
  const [coupons, setCoupons] = useState<Coupon[]>([])
  const [establishmentId, setEstablishmentId] = useState('')
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingCoupon, setEditingCoupon] = useState<Coupon | null>(null)
  const [saving, setSaving] = useState(false)
  const [formData, setFormData] = useState({
    code: '',
    discount_type: 'percent' as 'percent' | 'fixed' | 'free_shipping',
    discount_value: '',
    expires_at: '',
    max_uses: '',
    max_uses_per_customer: '',
    is_active: true,
    show_on_menu: false,
  })

  useEscapeKey(() => setShowModal(false), showModal)

  useEffect(() => {
    loadData()
  }, [])

  const loadData = async () => {
    log('painel:cupons', 'carregando cupons...')
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const { data: est, error: estError } = await supabase
        .from('establishments')
        .select('id')
        .eq('owner_id', user.id)
        .single()

      if (estError) logError('painel:cupons', 'erro ao buscar estabelecimento', estError)
      if (!est) return
      setEstablishmentId(est.id)

      const { data, error } = await supabase
        .from('coupons')
        .select('*')
        .eq('establishment_id', est.id)
        .order('created_at', { ascending: false })

      if (error) logError('painel:cupons', 'erro ao carregar cupons', error)
      if (data) setCoupons(data)
      log('painel:cupons', 'cupons carregados', { total: data?.length || 0 })
    } catch (error) {
      logError('painel:cupons', 'exceção ao carregar cupons', error)
    } finally {
      setLoading(false)
    }
  }

  const openNewCoupon = () => {
    setEditingCoupon(null)
    setFormData({
      code: '',
      discount_type: 'percent',
      discount_value: '',
      expires_at: '',
      max_uses: '',
      max_uses_per_customer: '',
      is_active: true,
      show_on_menu: false,
    })
    setShowModal(true)
  }

  const openEditCoupon = (coupon: Coupon) => {
    setEditingCoupon(coupon)
    setFormData({
      code: coupon.code,
      discount_type: coupon.discount_type,
      discount_value: String(coupon.discount_value),
      expires_at: coupon.expires_at ? coupon.expires_at.slice(0, 10) : '',
      max_uses: coupon.max_uses ? String(coupon.max_uses) : '',
      max_uses_per_customer: coupon.max_uses_per_customer ? String(coupon.max_uses_per_customer) : '',
      is_active: coupon.is_active,
      show_on_menu: coupon.show_on_menu ?? false,
    })
    setShowModal(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    log('painel:cupons', editingCoupon ? 'salvando edição de cupom' : 'criando cupom', { code: formData.code })

    try {
      const supabase = createClient()
      const couponData = {
        establishment_id: establishmentId,
        code: formData.code.trim().toUpperCase(),
        discount_type: formData.discount_type,
        discount_value: formData.discount_type === 'free_shipping' ? 0 : (parseFloat(formData.discount_value) || 0),
        expires_at: formData.expires_at ? new Date(formData.expires_at + 'T23:59:59').toISOString() : null,
        max_uses: formData.max_uses ? parseInt(formData.max_uses) : null,
        max_uses_per_customer: formData.max_uses_per_customer ? parseInt(formData.max_uses_per_customer) : null,
        is_active: formData.is_active,
        show_on_menu: formData.show_on_menu,
      }
      // Sem a migration 060 a coluna não existe: salva sem ela.
      const noMenu = (e: { message?: string } | null) => !!e && /show_on_menu/.test(e.message || '')
      const { show_on_menu: _m, ...couponBase } = couponData

      if (editingCoupon) {
        let { error } = await supabase.from('coupons').update(couponData).eq('id', editingCoupon.id)
        if (noMenu(error)) ({ error } = await supabase.from('coupons').update(couponBase).eq('id', editingCoupon.id))
        if (error) throw error
      } else {
        let { error } = await supabase.from('coupons').insert(couponData)
        if (noMenu(error)) ({ error } = await supabase.from('coupons').insert(couponBase))
        if (error) throw error
      }

      log('painel:cupons', 'cupom salvo com sucesso')
      await loadData()
      setShowModal(false)
    } catch (error: any) {
      logError('painel:cupons', 'erro ao salvar cupom', error)
      const message = error.code === '23505' ? 'Já existe um cupom com esse código.' : error.message
      toast.error('Erro ao salvar: ' + message)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (coupon: Coupon) => {
    if (!(await confirmDialog(`Excluir o cupom "${coupon.code}"?`))) return
    try {
      const supabase = createClient()
      const { error } = await supabase.from('coupons').delete().eq('id', coupon.id)
      if (error) throw error
      await loadData()
    } catch (error: any) {
      logError('painel:cupons', 'erro ao excluir cupom', error)
      toast.error('Erro ao excluir: ' + error.message)
    }
  }

  const toggleActive = async (coupon: Coupon) => {
    try {
      const supabase = createClient()
      const { error } = await supabase.from('coupons').update({ is_active: !coupon.is_active }).eq('id', coupon.id)
      if (error) throw error
      await loadData()
    } catch (error: any) {
      logError('painel:cupons', 'erro ao alterar status do cupom', error)
      toast.error('Erro ao alterar status: ' + error.message)
    }
  }

  const formatDiscount = (coupon: Coupon) => {
    if (coupon.discount_type === 'free_shipping') return 'Frete grátis'
    return coupon.discount_type === 'percent'
      ? `${coupon.discount_value}%`
      : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(coupon.discount_value)
  }

  const isExpired = (coupon: Coupon) => coupon.expires_at && new Date(coupon.expires_at) < new Date()
  const isExhausted = (coupon: Coupon) => coupon.max_uses !== undefined && coupon.max_uses !== null && coupon.used_count >= coupon.max_uses

  if (loading) {
    return (
      <PageSkeleton />
    )
  }

  if (!hasCompletoAccess) {
    return <FeatureGate featureName="Cupons de desconto" description="Crie cupons por código, com validade e limite de uso por cliente." />
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Cupons</h1>
          <p className="page-subtitle">Crie cupons de desconto para o seu cardápio online.</p>
        </div>
        <button onClick={openNewCoupon} className="btn-primary">
          <Plus size={18} />
          Novo Cupom
        </button>
      </div>

      {coupons.length === 0 ? (
        <div className="card text-center py-12">
          <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <Tag size={32} className="text-gray-400" />
          </div>
          <p className="text-gray-600 mb-2">Nenhum cupom criado.</p>
          <p className="text-sm text-gray-500 mb-4">Crie cupons como &quot;10OFF&quot; ou &quot;PRIMEIRACOMPRA&quot; para promoções.</p>
          <button onClick={openNewCoupon} className="btn-primary">
            <Plus size={18} />
            Criar primeiro cupom
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {coupons.map((coupon) => {
            const expired = isExpired(coupon)
            const exhausted = isExhausted(coupon)
            const inactive = !coupon.is_active || expired || exhausted
            return (
              <div key={coupon.id} className={`card-hover ${inactive ? 'opacity-60' : ''}`}>
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Tag size={18} className="text-primary-500" />
                    <span className="font-mono font-bold text-gray-900">{coupon.code}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => toggleActive(coupon)}
                      className="p-1.5 hover:bg-gray-100 rounded"
                      aria-label={coupon.is_active ? 'Desativar cupom' : 'Ativar cupom'}
                      title={coupon.is_active ? 'Desativar' : 'Ativar'}
                    >
                      {coupon.is_active ? (
                        <ToggleRight size={18} className="text-primary-500" />
                      ) : (
                        <ToggleLeft size={18} className="text-gray-400" />
                      )}
                    </button>
                    <button
                      onClick={() => openEditCoupon(coupon)}
                      className="p-1.5 hover:bg-gray-100 rounded"
                      aria-label="Editar cupom"
                    >
                      <Edit2 size={16} className="text-gray-400" />
                    </button>
                    <button
                      onClick={() => handleDelete(coupon)}
                      className="p-1.5 hover:bg-red-50 rounded"
                      aria-label="Excluir cupom"
                    >
                      <Trash2 size={16} className="text-red-400" />
                    </button>
                  </div>
                </div>

                <p className="text-2xl font-bold text-primary-600 mb-2">
                  {formatDiscount(coupon)}{coupon.discount_type !== 'free_shipping' ? ' de desconto' : ''}
                </p>

                <div className="text-xs text-gray-500 space-y-0.5">
                  <p>Usos: {coupon.used_count}{coupon.max_uses ? ` / ${coupon.max_uses}` : ''}</p>
                  {coupon.max_uses_per_customer && (
                    <p>Limite por cliente: {coupon.max_uses_per_customer}x</p>
                  )}
                  {coupon.expires_at && (
                    <p>Válido até: {new Date(coupon.expires_at).toLocaleDateString('pt-BR')}</p>
                  )}
                  {expired && <p className="text-red-500 font-medium">Expirado</p>}
                  {exhausted && !expired && <p className="text-red-500 font-medium">Limite de usos atingido</p>}
                  {!coupon.is_active && <p className="text-gray-500 font-medium">Desativado</p>}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={() => setShowModal(false)} />
          <div className="relative bg-white pb-safe rounded-t-3xl sm:rounded-2xl shadow-xl w-full max-w-md max-h-[92dvh] sm:max-h-[90vh] overflow-y-auto animate-slide-up sm:animate-fade-in">
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <h2 className="text-lg font-semibold text-gray-900">
                {editingCoupon ? 'Editar Cupom' : 'Novo Cupom'}
              </h2>
              <button onClick={() => setShowModal(false)} className="p-1 hover:bg-gray-100 rounded" aria-label="Fechar">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Código *</label>
                <input
                  type="text"
                  className="input-field font-mono uppercase"
                  value={formData.code}
                  onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                  placeholder="Ex: 10OFF"
                  required
                  autoFocus
                />
                <p className="text-xs text-gray-500 mt-1">O cliente vai digitar esse código no carrinho.</p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Tipo</label>
                  <select
                    className="input-field"
                    value={formData.discount_type}
                    onChange={(e) => setFormData({ ...formData, discount_type: e.target.value as 'percent' | 'fixed' | 'free_shipping' })}
                  >
                    <option value="percent">Percentual (%)</option>
                    <option value="fixed">Valor fixo (R$)</option>
                    <option value="free_shipping">Frete grátis</option>
                  </select>
                </div>
                {formData.discount_type === 'free_shipping' ? (
                  <div className="flex items-end">
                    <p className="text-xs text-gray-500 pb-2.5">
                      Zera a taxa de entrega do pedido — não desconta o valor dos produtos.
                    </p>
                  </div>
                ) : (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      {formData.discount_type === 'percent' ? 'Desconto (%)' : 'Desconto (R$)'} *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max={formData.discount_type === 'percent' ? '100' : undefined}
                      className="input-field"
                      value={formData.discount_value}
                      onChange={(e) => setFormData({ ...formData, discount_value: e.target.value })}
                      required
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Validade (opcional)</label>
                  <input
                    type="date"
                    className="input-field"
                    value={formData.expires_at}
                    onChange={(e) => setFormData({ ...formData, expires_at: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Limite de usos (total)</label>
                  <input
                    type="number"
                    min="1"
                    className="input-field"
                    value={formData.max_uses}
                    onChange={(e) => setFormData({ ...formData, max_uses: e.target.value })}
                    placeholder="Sem limite"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Limite de usos por cliente</label>
                <input
                  type="number"
                  min="1"
                  className="input-field max-w-[160px]"
                  value={formData.max_uses_per_customer}
                  onChange={(e) => setFormData({ ...formData, max_uses_per_customer: e.target.value })}
                  placeholder="Sem limite"
                />
                <p className="text-xs text-gray-500 mt-1">
                  Quantas vezes o MESMO telefone pode usar esse cupom. Deixe em branco pra não limitar. Use &quot;1&quot; em
                  cupons de primeira compra, por exemplo.
                </p>
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.is_active}
                  onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                  className="rounded border-gray-300 text-primary-500 focus:ring-primary-500"
                />
                <span className="text-sm text-gray-700">Cupom ativo</span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.show_on_menu}
                  onChange={(e) => setFormData({ ...formData, show_on_menu: e.target.checked })}
                  className="mt-0.5 rounded border-gray-300 text-primary-500 focus:ring-primary-500"
                />
                <span className="text-sm text-gray-700">Divulgar no banner do cardápio <span className="block text-xs text-gray-500">O cliente vê o cupom no topo do cardápio e aplica com um toque. Deixe desmarcado para cupons secretos (parceiros, influenciadores).</span></span>
              </label>

              <div className="flex gap-3 pt-4 border-t border-gray-200">
                <button type="button" onClick={() => setShowModal(false)} className="btn-secondary flex-1">
                  Cancelar
                </button>
                <button type="submit" className="btn-primary flex-1" disabled={saving}>
                  {saving ? <Loader2 size={18} className="animate-spin" /> : editingCoupon ? 'Salvar' : 'Criar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
