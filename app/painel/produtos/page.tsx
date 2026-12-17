'use client'

import { PageSkeleton } from '@/components/PageLoading'
import { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import { log, logError } from '@/lib/logger'
import { ImageUpload } from '@/components/ImageUpload'
import { Model3DField } from '@/components/painel/Model3DField'
import { endOfTodayIso, isSoldOut } from '@/lib/soldOut'
import { useEscapeKey } from '@/lib/useEscapeKey'
import type { Product, Category, VariationGroup, VariationOption } from '@/types'
import { FeatureGateInline } from '@/components/FeatureGate'
import { useSubscription } from '@/contexts/SubscriptionContext'
import { Plus, Search, Edit2, Trash2, ChevronDown, ChevronUp, X, GripVertical, Loader2, ToggleLeft, ToggleRight, Layers, Copy, Pencil } from 'lucide-react'
import { toast, confirmDialog } from '@/components/Feedback'
import { cardFeeRuleText, unitCardFee, type CardFeeRule } from '@/lib/cardFee'

type GroupWithOptions = VariationGroup & { options: VariationOption[] }

export default function ProdutosPage() {
  const { hasCompletoAccess } = useSubscription()
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [establishmentId, setEstablishmentId] = useState('')
  const [search, setSearch] = useState('')
  const [filterCategory, setFilterCategory] = useState('all')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [saving, setSaving] = useState(false)
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    price: '',
    category_id: '',
    stock_qty: '0',
    track_stock: true,
    is_active: true,
    is_featured: false,
    image_url: '',
    promo_price: '',
    promo_until: '',
    cost_price: '',
    card_fee_custom: false,
    card_fee: '',
  })
  const [cardRule, setCardRule] = useState<CardFeeRule | null>(null)

  // Variações
  const [variationGroups, setVariationGroups] = useState<GroupWithOptions[]>([])
  const [loadingVariations, setLoadingVariations] = useState(false)
  const [variationsLoadError, setVariationsLoadError] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [newGroupRequired, setNewGroupRequired] = useState(false)
  const [newGroupMultiple, setNewGroupMultiple] = useState(false)
  const [optionDrafts, setOptionDrafts] = useState<Record<string, { name: string; price: string }>>({})

  useEffect(() => {
    loadData()
  }, [])

  useEscapeKey(() => setShowModal(false), showModal)

  const loadData = async () => {
    log('painel:produtos', 'carregando produtos e categorias...')
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        log('painel:produtos', 'sem usuário logado')
        return
      }

      const { data: est, error: estError } = await supabase
        .from('establishments')
        .select('*')
        .eq('owner_id', user.id)
        .single()

      if (estError) logError('painel:produtos', 'erro ao buscar estabelecimento', estError)
      if (!est) return
      setEstablishmentId(est.id)
      setCardRule(est as CardFeeRule)

      // Carregar categorias
      const { data: cats, error: catsError } = await supabase
        .from('categories')
        .select('*')
        .eq('establishment_id', est.id)
        .order('display_order')

      if (catsError) logError('painel:produtos', 'erro ao carregar categorias', catsError)
      if (cats) setCategories(cats)

      // Carregar produtos
      const { data: prods, error: prodsError } = await supabase
        .from('products')
        .select('*')
        .eq('establishment_id', est.id)
        .order('display_order')

      if (prodsError) logError('painel:produtos', 'erro ao carregar produtos', prodsError)
      if (prods) setProducts(prods)

      log('painel:produtos', 'dados carregados', { categorias: cats?.length || 0, produtos: prods?.length || 0 })
    } catch (error) {
      logError('painel:produtos', 'exceção ao carregar dados', error)
    } finally {
      setLoading(false)
    }
  }

  const openNewProduct = () => {
    setEditingProduct(null)
    setFormData({
      name: '',
      description: '',
      price: '',
      category_id: '',
      stock_qty: '0',
      track_stock: true,
      is_active: true,
      is_featured: false,
      image_url: '',
      promo_price: '',
      promo_until: '',
      cost_price: '',
      card_fee_custom: false,
      card_fee: '',
    })
    setVariationGroups([])
    setShowModal(true)
  }

  const openEditProduct = (product: Product) => {
    setEditingProduct(product)
    setFormData({
      name: product.name,
      description: product.description || '',
      price: String(product.price),
      category_id: product.category_id || '',
      stock_qty: String(product.stock_qty),
      track_stock: product.track_stock,
      is_active: product.is_active,
      is_featured: product.is_featured ?? false,
      image_url: product.image_url || '',
      promo_price: product.promo_price != null ? String(product.promo_price) : '',
      promo_until: product.promo_until ? product.promo_until.slice(0, 10) : '',
      cost_price: product.cost_price != null ? String(product.cost_price) : '',
      card_fee_custom: product.card_fee != null,
      card_fee: product.card_fee != null ? String(product.card_fee) : '',
    })
    setShowModal(true)
    loadVariations(product.id)
  }

  const loadVariations = async (productId: string) => {
    setLoadingVariations(true)
    setVariationsLoadError(false)
    try {
      const supabase = createClient()
      const { data, error } = await supabase
        .from('variation_groups')
        .select('*, options:variation_options(*)')
        .eq('product_id', productId)
        .order('display_order')
      if (error) throw error

      if (data) {
        setVariationGroups(
          (data as GroupWithOptions[]).map((g) => ({
            ...g,
            options: [...g.options].sort((a, b) => a.display_order - b.display_order),
          }))
        )
      }
    } catch (error) {
      logError('painel:produtos', 'erro ao carregar variações', error)
      setVariationsLoadError(true)
    } finally {
      setLoadingVariations(false)
    }
  }

  const handleAddGroup = async () => {
    if (!editingProduct || !newGroupName.trim()) return
    try {
      const supabase = createClient()
      const maxOrder = variationGroups.reduce((max, g) => Math.max(max, g.display_order), -1)
      const { error } = await supabase.from('variation_groups').insert({
        product_id: editingProduct.id,
        name: newGroupName.trim(),
        is_required: newGroupRequired,
        allow_multiple: newGroupMultiple,
        display_order: maxOrder + 1,
      })
      if (error) throw error

      setNewGroupName('')
      setNewGroupRequired(false)
      setNewGroupMultiple(false)
      await loadVariations(editingProduct.id)
    } catch (error: any) {
      toast.error('Erro ao criar grupo de variação: ' + error.message)
    }
  }

  const handleDeleteGroup = async (group: GroupWithOptions) => {
    if (!editingProduct) return
    if (!(await confirmDialog(`Excluir o grupo "${group.name}" e todas as suas opções?`))) return
    try {
      const supabase = createClient()
      const { error } = await supabase.from('variation_groups').delete().eq('id', group.id)
      if (error) throw error
      await loadVariations(editingProduct.id)
    } catch (error: any) {
      toast.error('Erro ao excluir grupo: ' + error.message)
    }
  }

  const handleToggleGroupFlag = async (group: GroupWithOptions, field: 'is_required' | 'allow_multiple') => {
    if (!editingProduct) return
    try {
      const supabase = createClient()
      const { error } = await supabase
        .from('variation_groups')
        .update({ [field]: !group[field] })
        .eq('id', group.id)
      if (error) throw error
      await loadVariations(editingProduct.id)
    } catch (error: any) {
      toast.error('Erro ao atualizar grupo: ' + error.message)
    }
  }

  const handleSetGroupMax = async (group: GroupWithOptions, value: string) => {
    if (!editingProduct) return
    const max = value ? Math.max(1, parseInt(value)) : null
    const supabase = createClient()
    const { error } = await supabase.from('variation_groups').update({ max_select: max }).eq('id', group.id)
    if (error) toast.error('Erro ao atualizar grupo: ' + error.message)
    else await loadVariations(editingProduct.id)
  }

  const handleSetGroupMin = async (group: GroupWithOptions, value: string) => {
    if (!editingProduct) return
    const min = value ? Math.max(1, parseInt(value)) : null
    const { error } = await createClient().from('variation_groups').update({ min_select: min }).eq('id', group.id)
    if (error) toast.error('Erro ao atualizar grupo: ' + error.message)
    else await loadVariations(editingProduct.id)
  }

  // "Acabou hoje" desta opção (vale só para este prato; para todos, use o Cardápio do dia).
  const handleToggleOptionAvailable = async (option: VariationOption) => {
    if (!editingProduct) return
    const { error } = await createClient().from('variation_options').update({ sold_out_until: isSoldOut(option.sold_out_until) ? null : endOfTodayIso() }).eq('id', option.id)
    if (error) toast.error('Erro ao atualizar opção: ' + error.message)
    else await loadVariations(editingProduct.id)
  }

  // Copia todos os grupos e opções de outro prato (acompanhamentos, saladas...).
  const [copyFrom, setCopyFrom] = useState('')
  const handleCopyOptions = async () => {
    if (!editingProduct || !copyFrom) return
    try {
      const supabase = createClient()
      const { data: groups, error } = await supabase
        .from('variation_groups')
        .select('*, options:variation_options(*)')
        .eq('product_id', copyFrom)
        .order('display_order')
      if (error) throw error
      let order = variationGroups.reduce((max, g) => Math.max(max, g.display_order), -1)
      for (const g of (groups || []) as GroupWithOptions[]) {
        const { data: created, error: gErr } = await supabase
          .from('variation_groups')
          .insert({ product_id: editingProduct.id, name: g.name, is_required: g.is_required, allow_multiple: g.allow_multiple, max_select: g.max_select ?? null, min_select: g.min_select ?? null, display_order: ++order })
          .select('id')
          .single()
        if (gErr) throw gErr
        if (g.options.length) {
          const { error: oErr } = await supabase.from('variation_options').insert(
            g.options.map((o) => ({ variation_group_id: created.id, name: o.name, price_delta: o.price_delta, display_order: o.display_order }))
          )
          if (oErr) throw oErr
        }
      }
      toast.success(`${(groups || []).length} grupo(s) copiado(s).`)
      setCopyFrom('')
      await loadVariations(editingProduct.id)
    } catch (error: any) {
      toast.error('Erro ao copiar opções: ' + error.message)
    }
  }

  const handleAddOption = async (group: GroupWithOptions) => {
    if (!editingProduct) return
    const draft = optionDrafts[group.id]
    if (!draft || !draft.name.trim()) return

    try {
      const supabase = createClient()
      const maxOrder = group.options.reduce((max, o) => Math.max(max, o.display_order), -1)
      const { error } = await supabase.from('variation_options').insert({
        variation_group_id: group.id,
        name: draft.name.trim(),
        price_delta: parseFloat(draft.price) || 0,
        display_order: maxOrder + 1,
      })
      if (error) throw error

      setOptionDrafts({ ...optionDrafts, [group.id]: { name: '', price: '' } })
      await loadVariations(editingProduct.id)
    } catch (error: any) {
      toast.error('Erro ao adicionar opção: ' + error.message)
    }
  }

  // Editar opção/grupo: só neste prato ou em todos os pratos que têm o mesmo
  // grupo e a mesma opção (mesmo nome, sem diferenciar maiúsculas).
  const [optEdit, setOptEdit] = useState<{ id: string; name: string; price: string; others: string[] | null } | null>(null)
  const [groupEdit, setGroupEdit] = useState<{ id: string; name: string; others: string[] | null } | null>(null)
  const [savingEdit, setSavingEdit] = useState(false)
  const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
  const loadStoreGroups = async () => {
    const { data, error } = await createClient()
      .from('variation_groups')
      .select('id, name, products!inner(establishment_id), options:variation_options(id, name)')
      .eq('products.establishment_id', establishmentId)
    if (error) throw error
    return (data || []) as unknown as { id: string; name: string; options: { id: string; name: string }[] }[]
  }

  const startEditOption = async (group: GroupWithOptions, option: VariationOption) => {
    setGroupEdit(null)
    setOptEdit({ id: option.id, name: option.name, price: Number(option.price_delta) ? String(Number(option.price_delta)) : '', others: null })
    try {
      const others = (await loadStoreGroups())
        .filter((g) => g.id !== group.id && sameName(g.name, group.name))
        .flatMap((g) => g.options.filter((o) => sameName(o.name, option.name)).map((o) => o.id))
      setOptEdit((cur) => (cur && cur.id === option.id ? { ...cur, others } : cur))
    } catch {
      setOptEdit((cur) => (cur && cur.id === option.id ? { ...cur, others: [] } : cur))
    }
  }

  const saveOption = async (all: boolean) => {
    if (!editingProduct || !optEdit || !optEdit.name.trim()) return
    const price = parseFloat(optEdit.price.replace(',', '.')) || 0
    if (price < 0) return toast.error('O acréscimo não pode ser negativo.')
    setSavingEdit(true)
    const ids = [optEdit.id, ...(all ? optEdit.others || [] : [])]
    const { error } = await createClient().from('variation_options').update({ name: optEdit.name.trim(), price_delta: price }).in('id', ids)
    setSavingEdit(false)
    if (error) return toast.error('Erro ao salvar opção: ' + error.message)
    toast.success(all && ids.length > 1 ? `Opção atualizada em ${ids.length} pratos.` : 'Opção atualizada.')
    setOptEdit(null)
    await loadVariations(editingProduct.id)
  }

  const startEditGroup = async (group: GroupWithOptions) => {
    setOptEdit(null)
    setGroupEdit({ id: group.id, name: group.name, others: null })
    try {
      const others = (await loadStoreGroups()).filter((g) => g.id !== group.id && sameName(g.name, group.name)).map((g) => g.id)
      setGroupEdit((cur) => (cur && cur.id === group.id ? { ...cur, others } : cur))
    } catch {
      setGroupEdit((cur) => (cur && cur.id === group.id ? { ...cur, others: [] } : cur))
    }
  }

  const saveGroup = async (all: boolean) => {
    if (!editingProduct || !groupEdit || !groupEdit.name.trim()) return
    setSavingEdit(true)
    const ids = [groupEdit.id, ...(all ? groupEdit.others || [] : [])]
    const { error } = await createClient().from('variation_groups').update({ name: groupEdit.name.trim() }).in('id', ids)
    setSavingEdit(false)
    if (error) return toast.error('Erro ao renomear grupo: ' + error.message)
    toast.success(all && ids.length > 1 ? `Grupo renomeado em ${ids.length} pratos.` : 'Grupo renomeado.')
    setGroupEdit(null)
    await loadVariations(editingProduct.id)
  }

  const handleDeleteOption = async (option: VariationOption) => {
    if (!editingProduct) return
    try {
      const supabase = createClient()
      const { error } = await supabase.from('variation_options').delete().eq('id', option.id)
      if (error) throw error
      await loadVariations(editingProduct.id)
    } catch (error: any) {
      toast.error('Erro ao excluir opção: ' + error.message)
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    log('painel:produtos', editingProduct ? 'salvando edição de produto' : 'criando novo produto', { name: formData.name })

    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const { data: est } = await supabase
        .from('establishments')
        .select('id')
        .eq('owner_id', user.id)
        .single()

      if (!est) return

      const productData = {
        establishment_id: est.id,
        name: formData.name,
        description: formData.description || null,
        price: parseFloat(formData.price),
        category_id: formData.category_id || null,
        stock_qty: parseInt(formData.stock_qty) || 0,
        // Loja essencial não vê o controle de estoque (JSX abaixo) --
        // força false aqui pra não deixar track_stock=true "vazar" do
        // valor padrão do formData (openNewProduct) sem o lojista ter
        // decidido nada, o que deixaria o produto marcado como
        // esgotado (stock_qty=0) sem ele saber por quê.
        track_stock: hasCompletoAccess ? formData.track_stock : false,
        is_active: formData.is_active,
        is_featured: formData.is_featured,
        image_url: formData.image_url || null,
        // Oferta "de/por" e custo (migration 060).
        promo_price: formData.promo_price ? parseFloat(formData.promo_price) : null,
        promo_until: formData.promo_price && formData.promo_until ? new Date(`${formData.promo_until}T23:59:59`).toISOString() : null,
        cost_price: formData.cost_price ? parseFloat(formData.cost_price) : null,
        // Acréscimo no cartão deste produto (migration 069); vazio = regra geral.
        card_fee: formData.card_fee_custom ? Math.max(0, parseFloat(formData.card_fee.replace(',', '.')) || 0) : null,
      }
      if (productData.promo_price != null && productData.promo_price >= productData.price) {
        toast.error('O preço da oferta precisa ser menor que o preço normal.')
        return
      }
      const withoutNew = (d: typeof productData) => {
        const { promo_price: _a, promo_until: _b, cost_price: _c, card_fee: _d, ...rest } = d
        return rest
      }
      const missingColumns = (e: { message?: string } | null) => !!e && /promo_price|promo_until|cost_price|card_fee/.test(e.message || '')

      if (editingProduct) {
        let { error } = await supabase.from('products').update(productData).eq('id', editingProduct.id)
        if (missingColumns(error)) ({ error } = await supabase.from('products').update(withoutNew(productData)).eq('id', editingProduct.id))
        if (error) throw error
        log('painel:produtos', 'produto salvo com sucesso')
        await loadData()
        setShowModal(false)
      } else {
        let { data: created, error } = await supabase.from('products').insert(productData).select().single()
        if (missingColumns(error)) ({ data: created, error } = await supabase.from('products').insert(withoutNew(productData)).select().single())
        if (error) throw error
        await loadData()
        // Continua aberto para cadastrar as opções (tamanho, acompanhamentos...).
        setEditingProduct(created as Product)
        setVariationGroups([])
        toast.success('Produto criado. Agora adicione as opções logo abaixo, se tiver.')
      }
    } catch (error: any) {
      logError('painel:produtos', 'erro ao salvar produto', error)
      toast.error('Erro ao salvar: ' + error.message)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (product: Product) => {
    if (!(await confirmDialog(`Tem certeza que deseja excluir "${product.name}"?`))) return
    log('painel:produtos', 'excluindo produto', { id: product.id, name: product.name })

    try {
      const supabase = createClient()
      const { error } = await supabase
        .from('products')
        .delete()
        .eq('id', product.id)

      if (error) throw error
      log('painel:produtos', 'produto excluído com sucesso')
      await loadData()
    } catch (error: any) {
      logError('painel:produtos', 'erro ao excluir produto', error)
      toast.error('Erro ao excluir: ' + error.message)
    }
  }

  const handleDuplicate = async (product: Product) => {
    log('painel:produtos', 'duplicando produto', { id: product.id, name: product.name })
    try {
      const supabase = createClient()
      const maxOrder = products.reduce((max, p) => Math.max(max, p.display_order), -1)

      const { data: newProduct, error } = await supabase
        .from('products')
        .insert({
          establishment_id: product.establishment_id,
          category_id: product.category_id,
          name: `${product.name} (cópia)`,
          description: product.description,
          price: product.price,
          image_url: product.image_url,
          stock_qty: product.stock_qty,
          track_stock: product.track_stock,
          is_active: false,
          display_order: maxOrder + 1,
        })
        .select()
        .single()

      if (error) throw error

      // Copia os grupos de variação e opções também
      const { data: groups } = await supabase
        .from('variation_groups')
        .select('*, options:variation_options(*)')
        .eq('product_id', product.id)

      if (groups && newProduct) {
        for (const group of groups as any[]) {
          const { data: newGroup, error: groupError } = await supabase
            .from('variation_groups')
            .insert({
              product_id: newProduct.id,
              name: group.name,
              is_required: group.is_required,
              allow_multiple: group.allow_multiple,
              max_select: group.max_select ?? null,
              display_order: group.display_order,
            })
            .select()
            .single()

          if (groupError) throw groupError

          if (group.options?.length && newGroup) {
            const { error: optionsError } = await supabase.from('variation_options').insert(
              group.options.map((o: any) => ({
                variation_group_id: newGroup.id,
                name: o.name,
                price_delta: o.price_delta,
                display_order: o.display_order,
              }))
            )
            if (optionsError) throw optionsError
          }
        }
      }

      log('painel:produtos', 'produto duplicado com sucesso', { newId: newProduct?.id })
      await loadData()
    } catch (error: any) {
      logError('painel:produtos', 'erro ao duplicar produto', error)
      toast.error('Erro ao duplicar produto: ' + error.message)
    }
  }

  const moveProduct = async (index: number, direction: 'up' | 'down') => {
    const newIndex = direction === 'up' ? index - 1 : index + 1
    if (newIndex < 0 || newIndex >= filteredProducts.length) return

    const updated = [...filteredProducts]
    const temp = updated[index]
    updated[index] = updated[newIndex]
    updated[newIndex] = temp

    try {
      const supabase = createClient()
      for (let i = 0; i < updated.length; i++) {
        const { error } = await supabase.from('products').update({ display_order: i }).eq('id', updated[i].id)
        if (error) throw error
      }
      log('painel:produtos', 'ordem de produtos atualizada')
      await loadData()
    } catch (error: any) {
      logError('painel:produtos', 'erro ao reordenar produtos', error)
      toast.error('Erro ao reordenar produtos: ' + error.message)
    }
  }

  // "Acabou hoje": some do cardápio como esgotado até a 0h de amanhã
  // (horário de Brasília) e volta sozinho, sem mexer no estoque.
  const isSoldOutToday = (product: Product) => !!product.sold_out_until && new Date(product.sold_out_until) > new Date()
  const toggleSoldOutToday = async (product: Product) => {
    let until: string | null = null
    if (!isSoldOutToday(product)) {
      const now = new Date()
      const brt = new Date(now.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }))
      const offsetMs = now.getTime() - brt.getTime()
      const midnightBrt = new Date(brt.getFullYear(), brt.getMonth(), brt.getDate() + 1, 0, 0, 0)
      until = new Date(midnightBrt.getTime() + offsetMs).toISOString()
    }
    const supabase = createClient()
    const { error } = await supabase.from('products').update({ sold_out_until: until }).eq('id', product.id)
    if (error) {
      toast.error('Erro ao atualizar produto: ' + error.message)
      return
    }
    await loadData()
  }

  const toggleActive = async (product: Product) => {
    try {
      const supabase = createClient()
      const { error } = await supabase
        .from('products')
        .update({ is_active: !product.is_active })
        .eq('id', product.id)
      if (error) throw error

      await loadData()
    } catch (error: any) {
      logError('painel:produtos', 'erro ao alterar status do produto', error)
      toast.error('Erro ao alterar status do produto: ' + error.message)
    }
  }

  const filteredProducts = products.filter((p) => {
    const matchesSearch = p.name.toLowerCase().includes(search.toLowerCase()) ||
      (p.description?.toLowerCase() || '').includes(search.toLowerCase())
    const matchesCategory = filterCategory === 'all' || p.category_id === filterCategory
    return matchesSearch && matchesCategory
  })

  // Paginação só na RENDERIZAÇÃO — a lista completa filtrada continua
  // existindo (moveProduct precisa dela pra reindexar display_order certo,
  // ver comentário lá), só a grade de cards é fatiada. Evita catálogo
  // grande virar milhares de nós de DOM na tela de uma vez.
  const PAGE_SIZE = 24
  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const pagedProducts = filteredProducts
    .map((product, index) => ({ product, index }))
    .slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  useEffect(() => {
    setPage(1)
  }, [search, filterCategory])

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }).format(value)
  }

  if (loading) {
    return (
      <PageSkeleton />
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Produtos</h1>
          <p className="page-subtitle">Gerencie seu cardápio.</p>
        </div>
        <button onClick={openNewProduct} className="btn-primary">
          <Plus size={18} />
          Novo Produto
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Buscar produtos..."
            className="input-field pl-10"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="input-field sm:w-48"
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
        >
          <option value="all">Todas categorias</option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>{cat.name}</option>
          ))}
        </select>
      </div>

      {/* Products Grid */}
      {filteredProducts.length === 0 ? (
        <div className="card text-center py-12">
          <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <Package size={32} className="text-gray-400" />
          </div>
          <p className="text-gray-600 mb-2">Nenhum produto encontrado.</p>
          <button onClick={openNewProduct} className="btn-primary">
            <Plus size={18} />
            Adicionar primeiro produto
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {pagedProducts.map(({ product, index }) => {
            const category = categories.find((c) => c.id === product.category_id)
            return (
              <div key={product.id} className={`card-hover ${!product.is_active ? 'opacity-60' : ''}`}>
                <div className="flex flex-wrap items-start justify-between gap-y-1 mb-3">
                  <div className="flex-1 min-w-[10rem]">
                    <h3 className="font-medium text-gray-900 truncate flex items-center gap-1.5">
                      {product.name}
                      {product.pizza_flavor_id && (
                        <span className="text-xs bg-primary-50 text-primary-600 px-1.5 py-0.5 rounded flex-shrink-0" title="Produto de pizza">
                          🍕 Pizza
                        </span>
                      )}
                    </h3>
                    {category && (
                      <span className="text-xs text-gray-500">{category.name}</span>
                    )}
                    {isSoldOutToday(product) && (
                      <span className="ml-1.5 text-[11px] font-semibold text-red-700 bg-red-50 px-1.5 py-0.5 rounded">Esgotado hoje</span>
                    )}
                  </div>
                  <div className="flex items-center gap-0.5 ml-auto flex-wrap justify-end">
                    <button
                      onClick={() => moveProduct(index, 'up')}
                      disabled={index === 0}
                      className="p-1.5 hover:bg-gray-100 rounded disabled:opacity-30"
                      aria-label="Mover para cima"
                      title="Mover para cima"
                    >
                      <ChevronUp size={16} className="text-gray-400" />
                    </button>
                    <button
                      onClick={() => moveProduct(index, 'down')}
                      disabled={index === filteredProducts.length - 1}
                      className="p-1.5 hover:bg-gray-100 rounded disabled:opacity-30"
                      aria-label="Mover para baixo"
                      title="Mover para baixo"
                    >
                      <ChevronDown size={16} className="text-gray-400" />
                    </button>
                    <button
                      onClick={() => toggleActive(product)}
                      className="p-1.5 hover:bg-gray-100 rounded"
                      aria-label={product.is_active ? 'Desativar produto' : 'Ativar produto'}
                      title={product.is_active ? 'Desativar' : 'Ativar'}
                    >
                      {product.is_active ? (
                        <ToggleRight size={18} className="text-primary-500" />
                      ) : (
                        <ToggleLeft size={18} className="text-gray-400" />
                      )}
                    </button>
                    <button
                      onClick={() => toggleSoldOutToday(product)}
                      className={`px-2 py-1 text-[11px] font-semibold rounded ${isSoldOutToday(product) ? 'bg-red-50 text-red-700' : 'hover:bg-gray-100 text-gray-500'}`}
                      title={isSoldOutToday(product) ? 'Voltar a vender hoje' : 'Marcar como esgotado até amanhã'}
                    >
                      {isSoldOutToday(product) ? 'Voltou' : 'Acabou'}
                    </button>
                    <button
                      onClick={() => handleDuplicate(product)}
                      className="p-1.5 hover:bg-gray-100 rounded"
                      aria-label="Duplicar produto"
                      title="Duplicar"
                    >
                      <Copy size={16} className="text-gray-400" />
                    </button>
                    <button
                      onClick={() => openEditProduct(product)}
                      className="p-1.5 hover:bg-gray-100 rounded"
                      aria-label="Editar produto"
                      title="Editar"
                    >
                      <Edit2 size={16} className="text-gray-400" />
                    </button>
                    <button
                      onClick={() => handleDelete(product)}
                      className="p-1.5 hover:bg-red-50 rounded"
                      aria-label="Excluir produto"
                      title="Excluir"
                    >
                      <Trash2 size={16} className="text-red-400" />
                    </button>
                  </div>
                </div>

                {product.description && (
                  <p className="text-sm text-gray-600 mb-3 line-clamp-2">{product.description}</p>
                )}

                <div className="flex items-center justify-between pt-3 border-t border-gray-100">
                  <span className="text-lg font-bold text-primary-600">
                    {formatCurrency(product.price)}
                  </span>
                  <div className="text-xs text-gray-500">
                    {product.track_stock ? (
                      <span className={product.stock_qty <= 5 ? 'text-red-500 font-medium' : ''}>
                        Estoque: {product.stock_qty}
                      </span>
                    ) : (
                      <span title="Este produto não controla quantidade em estoque">Estoque livre</span>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Paginação */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <p className="text-sm text-gray-500">
            {filteredProducts.length} produto{filteredProducts.length !== 1 ? 's' : ''} · página {currentPage} de {totalPages}
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="btn-secondary px-3 py-1.5 disabled:opacity-40"
            >
              Anterior
            </button>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="btn-secondary px-3 py-1.5 disabled:opacity-40"
            >
              Próxima
            </button>
          </div>
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={() => setShowModal(false)} />
          <div className="relative bg-white pb-safe rounded-t-3xl sm:rounded-2xl shadow-xl w-full max-w-lg max-h-[92dvh] sm:max-h-[90vh] overflow-y-auto animate-slide-up sm:animate-fade-in">
            <div className="sticky top-0 bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between rounded-t-3xl sm:rounded-t-2xl">
              <h2 className="text-lg font-semibold text-gray-900">
                {editingProduct ? 'Editar Produto' : 'Novo Produto'}
              </h2>
              <button
                onClick={() => setShowModal(false)}
                className="p-1 hover:bg-gray-100 rounded"
                aria-label="Fechar"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Nome *</label>
                <input
                  type="text"
                  className="input-field"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  required
                  placeholder="Ex: Pizza Margherita"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Descrição</label>
                <textarea
                  className="input-field"
                  rows={3}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Ingredientes e detalhes do produto..."
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Preço *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="input-field"
                    value={formData.price}
                    onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                    required
                    placeholder="0,00"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Categoria</label>
                  <select
                    className="input-field"
                    value={formData.category_id}
                    onChange={(e) => setFormData({ ...formData, category_id: e.target.value })}
                  >
                    <option value="">Sem categoria</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>{cat.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="rounded-lg border border-gray-200 p-3 space-y-2">
                <p className="text-sm font-medium text-gray-700">Oferta e custo <span className="text-xs font-normal text-gray-500">(opcional)</span></p>
                <div className="grid grid-cols-3 gap-2">
                  <label className="text-xs text-gray-600">
                    Preço da oferta
                    <input type="number" step="0.01" min="0" className="input-field mt-1" value={formData.promo_price} onChange={(e) => setFormData({ ...formData, promo_price: e.target.value })} placeholder="Ex: 13,90" />
                  </label>
                  <label className="text-xs text-gray-600">
                    Oferta até
                    <input type="date" className="input-field mt-1" value={formData.promo_until} onChange={(e) => setFormData({ ...formData, promo_until: e.target.value })} disabled={!formData.promo_price} />
                  </label>
                  <label className="text-xs text-gray-600">
                    Custo do prato
                    <input type="number" step="0.01" min="0" className="input-field mt-1" value={formData.cost_price} onChange={(e) => setFormData({ ...formData, cost_price: e.target.value })} placeholder="Ex: 6,00" />
                  </label>
                </div>
                <p className="text-xs text-gray-500">
                  Com oferta, o cliente vê o preço riscado e o novo preço; sem data, vale até você tirar.
                  {formData.cost_price && formData.price && Number(formData.price) > 0 ? ` Margem: ${Math.round((1 - Number(formData.cost_price) / Number(formData.promo_price || formData.price)) * 100)}% por unidade.` : ' O custo (ingredientes + embalagem) ajuda nas Sugestões de promoções a calcular o lucro.'}
                </p>
              </div>

              <div className="rounded-lg border border-gray-200 p-3 space-y-2">
                <p className="text-sm font-medium text-gray-700">Preço no cartão <span className="text-xs font-normal text-gray-500">(crédito/débito)</span></p>
                {(() => {
                  const base = Number(formData.promo_price || formData.price) || 0
                  const ruleText = cardFeeRuleText(cardRule)
                  const own = formData.card_fee_custom ? (parseFloat(formData.card_fee.replace(',', '.')) || 0) : null
                  const fee = unitCardFee(cardRule, base, own)
                  return (
                    <>
                      <label className="flex items-start gap-2 text-sm text-gray-800">
                        <input
                          type="checkbox"
                          className="mt-0.5 rounded border-gray-300 text-primary-600"
                          checked={formData.card_fee_custom}
                          onChange={(e) => setFormData({ ...formData, card_fee_custom: e.target.checked })}
                        />
                        <span>
                          Acréscimo diferente para este produto
                          <span className="block text-xs text-gray-500">
                            {ruleText ? `Desmarcado, segue a regra geral: ${ruleText}.` : 'Desmarcado, segue a regra geral de Configurações (hoje: sem acréscimo).'}
                          </span>
                        </span>
                      </label>
                      {formData.card_fee_custom && (
                        <label className="block text-xs text-gray-600 max-w-[200px]">
                          Quanto a mais no cartão (R$)
                          <input type="number" step="0.01" min="0" className="input-field mt-1" value={formData.card_fee} onChange={(e) => setFormData({ ...formData, card_fee: e.target.value })} placeholder="Ex: 1,00 (0 = sem acréscimo)" />
                        </label>
                      )}
                      {base > 0 && (
                        <p className="text-xs text-gray-500">
                          {fee > 0 ? `No cartão este produto sai por ${formatCurrency(base + fee)} (${formatCurrency(fee)} a mais por unidade).` : 'No cartão este produto sai pelo mesmo preço.'}
                        </p>
                      )}
                    </>
                  )
                })()}
              </div>

              {hasCompletoAccess ? (
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.track_stock}
                      onChange={(e) => setFormData({ ...formData, track_stock: e.target.checked })}
                      className="rounded border-gray-300 text-primary-500 focus:ring-primary-500"
                    />
                    <span className="text-sm text-gray-700">Controlar estoque</span>
                  </label>
                  {formData.track_stock && (
                    <div className="flex-1">
                      <input
                        type="number"
                        min="0"
                        className="input-field"
                        value={formData.stock_qty}
                        onChange={(e) => setFormData({ ...formData, stock_qty: e.target.value })}
                        placeholder="Quantidade"
                      />
                    </div>
                  )}
                </div>
              ) : (
                <FeatureGateInline featureName="Controle de estoque" />
              )}

              <ImageUpload
                label="Foto do produto (opcional)"
                value={formData.image_url}
                onChange={(url) => setFormData({ ...formData, image_url: url })}
                establishmentId={establishmentId}
                folder="products"
              />

              {!editingProduct?.pizza_flavor_id && !hasCompletoAccess && <FeatureGateInline featureName="Prato em 3D e realidade aumentada" />}
              {!editingProduct?.pizza_flavor_id && hasCompletoAccess && (
                <Model3DField
                  establishmentId={establishmentId}
                  productId={editingProduct?.id || null}
                  productName={formData.name}
                  imageUrl={formData.image_url || null}
                  value={editingProduct?.model_3d_url || null}
                  iosValue={editingProduct?.model_3d_ios_url || null}
                  onChange={(next) => {
                    if (!editingProduct) return
                    const updated = { ...editingProduct, ...next }
                    setEditingProduct(updated)
                    setProducts((list) => list.map((p) => (p.id === updated.id ? { ...p, ...next } : p)))
                  }}
                />
              )}

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.is_active}
                  onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                  className="rounded border-gray-300 text-primary-500 focus:ring-primary-500"
                />
                <span className="text-sm text-gray-700">Produto ativo no cardápio</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.is_featured}
                  onChange={(e) => setFormData({ ...formData, is_featured: e.target.checked })}
                  className="rounded border-gray-300 text-primary-500 focus:ring-primary-500"
                />
                <span className="text-sm text-gray-700">Sugerir no carrinho do cliente (&quot;Que tal adicionar também?&quot;)</span>
              </label>

              {/* Variações — não se aplica a produtos de pizza, que têm tamanho/
                  sabor/adicionais geridos em Pizzas (uma estrutura só, reaproveitada
                  por todos os sabores, em vez de duplicar por produto). */}
              {editingProduct?.pizza_flavor_id ? (
                <div className="pt-4 border-t border-gray-200">
                  <div className="bg-primary-50 border border-primary-100 rounded-lg p-4">
                    <p className="text-sm text-gray-700">
                      🍕 Este produto é um <strong>sabor de pizza</strong>. Tamanhos, outros sabores pra
                      combinar e adicionais são gerenciados numa estrutura única, em <strong>Pizzas</strong>.
                    </p>
                    <a href="/painel/pizzas" className="inline-block mt-2 text-sm font-medium text-primary-600 hover:underline">
                      Ir para Pizzas →
                    </a>
                  </div>
                </div>
              ) : (
              <div className="pt-4 border-t border-gray-200">
                <div className="flex items-center gap-2 mb-3">
                  <Layers size={16} className="text-gray-400" />
                  <h3 className="text-sm font-medium text-gray-700">Opções (tamanho, acompanhamentos, carnes, adicionais...)</h3>
                </div>

                {!editingProduct ? (
                  <p className="text-sm text-gray-500 bg-gray-50 rounded-lg p-3">
                    Clique em &quot;Criar&quot;: a janela continua aberta para você adicionar as opções (ex.: Tamanho, Acompanhamentos, Salada).
                  </p>
                ) : loadingVariations ? (
                  <div className="flex justify-center py-4">
                    <Loader2 size={20} className="animate-spin text-primary-500" />
                  </div>
                ) : variationsLoadError ? (
                  <div className="text-sm text-red-600 bg-red-50 rounded-lg p-3 flex items-center justify-between gap-3">
                    <span>Não foi possível carregar as variações.</span>
                    <button
                      type="button"
                      onClick={() => loadVariations(editingProduct!.id)}
                      className="text-red-700 underline flex-shrink-0"
                    >
                      Tentar de novo
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {variationGroups.map((group) => (
                      <div key={group.id} className="border border-gray-200 rounded-lg p-3">
                        {groupEdit?.id === group.id ? (
                          <div className="mb-2 space-y-2 rounded-lg bg-primary-50/60 p-2">
                            <input
                              autoFocus
                              className="input-field text-sm py-1.5"
                              value={groupEdit.name}
                              onChange={(e) => setGroupEdit({ ...groupEdit, name: e.target.value })}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveGroup(false) } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOptEdit(null); setGroupEdit(null) } }}
                              aria-label="Nome do grupo"
                            />
                                <div className="flex flex-wrap items-center gap-2">
                                  <button type="button" disabled={savingEdit} onClick={() => saveGroup(false)} className="btn-secondary text-xs py-1 px-2.5">Salvar neste prato</button>
                                  {groupEdit.others === null ? (
                                    <span className="text-xs text-gray-400 flex items-center gap-1"><Loader2 size={12} className="animate-spin" /> procurando outros pratos…</span>
                                  ) : groupEdit.others.length > 0 ? (
                                    <button type="button" disabled={savingEdit} onClick={() => saveGroup(true)} className="btn-primary text-xs py-1 px-2.5">
                                      Salvar em todos os pratos ({groupEdit.others.length + 1})
                                    </button>
                                  ) : (
                                    <span className="text-xs text-gray-400">Nenhum outro prato tem um grupo com esse nome.</span>
                                  )}
                                  <button type="button" onClick={() => setGroupEdit(null)} className="text-xs text-gray-500 hover:underline">Cancelar</button>
                                </div>
                          </div>
                        ) : (
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-medium text-sm text-gray-900">{group.name}</span>
                          <div className="flex items-center gap-0.5">
                            <button type="button" onClick={() => startEditGroup(group)} className="p-1 hover:bg-gray-100 rounded" aria-label={`Renomear grupo ${group.name}`} title="Renomear grupo">
                              <Pencil size={14} className="text-gray-500" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteGroup(group)}
                              className="p-1 hover:bg-red-50 rounded"
                              aria-label={`Excluir grupo ${group.name}`}
                            >
                              <Trash2 size={14} className="text-red-400" />
                            </button>
                          </div>
                        </div>
                        )}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-2">
                          <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={group.is_required}
                              onChange={() => handleToggleGroupFlag(group, 'is_required')}
                              className="rounded border-gray-300 text-primary-500 focus:ring-primary-500"
                            />
                            Obrigatório
                          </label>
                          <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={group.allow_multiple}
                              onChange={() => handleToggleGroupFlag(group, 'allow_multiple')}
                              className="rounded border-gray-300 text-primary-500 focus:ring-primary-500"
                            />
                            Permitir múltiplas escolhas
                          </label>
                          {group.allow_multiple && (
                            <label className="flex items-center gap-1.5 text-xs text-gray-600">
                              De
                              <input
                                type="number"
                                min={1}
                                defaultValue={group.min_select ?? ''}
                                onBlur={(e) => handleSetGroupMin(group, e.target.value)}
                                className="w-14 rounded border-gray-300 text-xs py-1 px-1.5"
                                placeholder="0"
                                aria-label="Mínimo de escolhas"
                              />
                              até
                              <input
                                type="number"
                                min={1}
                                defaultValue={group.max_select ?? ''}
                                onBlur={(e) => handleSetGroupMax(group, e.target.value)}
                                className="w-14 rounded border-gray-300 text-xs py-1 px-1.5"
                                placeholder="∞"
                                aria-label="Máximo de escolhas"
                              />
                              escolhas
                            </label>
                          )}
                        </div>

                        <div className="space-y-1.5 mb-2">
                          {group.options.map((option) => optEdit?.id === option.id ? (
                            <div key={option.id} className="space-y-2 rounded-lg bg-primary-50/60 p-2">
                              <div className="flex gap-2">
                                <input
                                  autoFocus
                                  className="input-field text-sm py-1.5"
                                  value={optEdit.name}
                                  onChange={(e) => setOptEdit({ ...optEdit, name: e.target.value })}
                                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveOption(false) } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOptEdit(null); setGroupEdit(null) } }}
                                  aria-label="Nome da opção"
                                />
                                <input
                                  className="input-field text-sm py-1.5 w-28"
                                  inputMode="decimal"
                                  placeholder="+R$"
                                  value={optEdit.price}
                                  onChange={(e) => setOptEdit({ ...optEdit, price: e.target.value })}
                                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveOption(false) } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOptEdit(null); setGroupEdit(null) } }}
                                  aria-label="Acréscimo no preço"
                                />
                              </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button type="button" disabled={savingEdit} onClick={() => saveOption(false)} className="btn-secondary text-xs py-1 px-2.5">Salvar neste prato</button>
                                  {optEdit.others === null ? (
                                    <span className="text-xs text-gray-400 flex items-center gap-1"><Loader2 size={12} className="animate-spin" /> procurando outros pratos…</span>
                                  ) : optEdit.others.length > 0 ? (
                                    <button type="button" disabled={savingEdit} onClick={() => saveOption(true)} className="btn-primary text-xs py-1 px-2.5">
                                      Salvar em todos os pratos ({optEdit.others.length + 1})
                                    </button>
                                  ) : (
                                    <span className="text-xs text-gray-400">Nenhum outro prato tem essa opção nesse grupo.</span>
                                  )}
                                  <button type="button" onClick={() => setOptEdit(null)} className="text-xs text-gray-500 hover:underline">Cancelar</button>
                                </div>
                            </div>
                          ) : (
                            <div key={option.id} className={`flex items-center justify-between gap-2 rounded px-2 py-1.5 ${isSoldOut(option.sold_out_until) ? 'bg-gray-100 opacity-70' : 'bg-gray-50'}`}>
                              <span className={`text-sm text-gray-700 ${isSoldOut(option.sold_out_until) ? 'line-through' : ''}`}>
                                {option.name}
                                {Number(option.price_delta) > 0 && (
                                  <span className="text-primary-600 ml-1">
                                    (+R$ {Number(option.price_delta).toFixed(2)})
                                  </span>
                                )}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleToggleOptionAvailable(option)}
                                className={`ml-auto text-[11px] px-2 py-0.5 rounded-full ${isSoldOut(option.sold_out_until) ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800'}`}
                                title="Marque quando acabar hoje"
                              >
                                {isSoldOut(option.sold_out_until) ? 'Acabou hoje' : 'Disponível'}
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditOption(group, option)}
                                className="p-0.5 hover:bg-gray-100 rounded"
                                aria-label={`Editar opção ${option.name}`}
                                title="Editar"
                              >
                                <Pencil size={12} className="text-gray-500" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteOption(option)}
                                className="p-0.5 hover:bg-red-50 rounded"
                                aria-label={`Remover opção ${option.name}`}
                              >
                                <X size={12} className="text-red-400" />
                              </button>
                            </div>
                          ))}
                        </div>

                        <div className="flex gap-2">
                          <input
                            type="text"
                            placeholder="Nome da opção"
                            className="input-field text-sm py-1.5"
                            value={optionDrafts[group.id]?.name || ''}
                            onChange={(e) =>
                              setOptionDrafts({
                                ...optionDrafts,
                                [group.id]: { name: e.target.value, price: optionDrafts[group.id]?.price || '' },
                              })
                            }
                          />
                          <input
                            type="number"
                            step="0.01"
                            placeholder="+R$"
                            className="input-field text-sm py-1.5 w-24"
                            value={optionDrafts[group.id]?.price || ''}
                            onChange={(e) =>
                              setOptionDrafts({
                                ...optionDrafts,
                                [group.id]: { name: optionDrafts[group.id]?.name || '', price: e.target.value },
                              })
                            }
                          />
                          <button
                            type="button"
                            onClick={() => handleAddOption(group)}
                            className="btn-secondary text-sm py-1.5 px-3"
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>
                    ))}

                    {products.filter((p) => p.id !== editingProduct!.id && !p.pizza_flavor_id).length > 0 && (
                      <div className="flex gap-2 items-center">
                        <select className="input-field text-sm py-1.5" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} aria-label="Copiar opções de outro produto">
                          <option value="">Copiar opções de outro prato…</option>
                          {products.filter((p) => p.id !== editingProduct!.id && !p.pizza_flavor_id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                        <button type="button" onClick={handleCopyOptions} disabled={!copyFrom} className="btn-secondary text-sm py-1.5 px-3 whitespace-nowrap">Copiar</button>
                      </div>
                    )}

                    <div className="flex gap-2 items-start bg-gray-50 rounded-lg p-3">
                      <div className="flex-1 space-y-2">
                        <input
                          type="text"
                          placeholder="Ex: Tamanho, Acompanhamentos, Salada, Adicionais"
                          className="input-field text-sm py-1.5"
                          value={newGroupName}
                          onChange={(e) => setNewGroupName(e.target.value)}
                        />
                        <div className="flex items-center gap-4">
                          <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={newGroupRequired}
                              onChange={(e) => setNewGroupRequired(e.target.checked)}
                              className="rounded border-gray-300 text-primary-500 focus:ring-primary-500"
                            />
                            Obrigatório
                          </label>
                          <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={newGroupMultiple}
                              onChange={(e) => setNewGroupMultiple(e.target.checked)}
                              className="rounded border-gray-300 text-primary-500 focus:ring-primary-500"
                            />
                            Múltipla escolha
                          </label>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddGroup}
                        disabled={!newGroupName.trim()}
                        className="btn-primary text-sm py-1.5 px-3"
                      >
                        <Plus size={14} />
                        Grupo
                      </button>
                    </div>
                  </div>
                )}
              </div>
              )}

              <div className="flex gap-3 pt-4 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="btn-secondary flex-1"
                >
                  Cancelar
                </button>
                <button type="submit" className="btn-primary flex-1" disabled={saving}>
                  {saving ? <Loader2 size={18} className="animate-spin" /> : editingProduct ? 'Salvar' : 'Criar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

function Package(props: any) {
  return (
    <svg
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m7.5 4.27 9 5.15" />
      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
      <path d="M3.3 7 12 12l8.7-5" />
      <path d="M12 22V12" />
    </svg>
  )
}
