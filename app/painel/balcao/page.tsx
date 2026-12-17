'use client'

import { PageSkeleton } from '@/components/PageLoading'
import { useState, useEffect } from 'react'
import { SmartImage } from '@/components/SmartImage'
import { createClient } from '@/lib/supabase/client'
import { log, logError, logCritical } from '@/lib/logger'
import { formatPhoneNumber, toWhatsAppNumber } from '@/lib/phone'
import { PhoneOrderDelivery, EMPTY_DELIVERY, useFeeRules, deliveryFeeOf, deliveryMissing, type DeliveryForm } from '@/components/painel/PhoneOrderDelivery'
import { PaymentSplitEditor, splitsPayload, splitsTotal, type SplitRow } from '@/components/painel/PaymentSplitEditor'
import { trackingMessage } from '@/lib/phoneOrder'
import { useEscapeKey } from '@/lib/useEscapeKey'
import { paymentMethodLabel } from '@/lib/paymentMethods'
import type { Product, Category, CartItem, Combo } from '@/types'
import { VariationModal } from '@/components/painel/VariationModal'
import { PizzaOrderModal, type PizzaOrderResult } from '@/components/PizzaOrderModal'
import { ComboOrderModal, type ComboOrderResult } from '@/components/ComboOrderModal'
import { FeatureGate } from '@/components/FeatureGate'
import { toast } from '@/components/Feedback'
import { useSubscription } from '@/contexts/SubscriptionContext'
import { Search, Plus, Minus, Trash2, ShoppingCart, X, Loader2, CheckCircle, AlertCircle, Layers, ChefHat, Bike, Store, MessageCircle } from 'lucide-react'
import { orderCardFee } from '@/lib/cardFee'
import { useCardFeeRule } from '@/lib/useCardFeeRule'

// Valor de filterCategory reservado pra mostrar a lista de combos em vez
// de produtos -- não colide com nenhum id real de categoria (UUID).
const COMBOS_FILTER = '__combos__'
const KITCHEN_KEY = 'painel:balcao-cozinha'

export default function BalcaoPage() {
  const { hasCompletoAccess } = useSubscription()
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [combos, setCombos] = useState<Combo[]>([])
  const [cart, setCart] = useState<CartItem[]>([])
  // Celular: o carrinho abre como folha inferior pela barra flutuante.
  const [cartOpen, setCartOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [filterCategory, setFilterCategory] = useState('all')
  const [loading, setLoading] = useState(true)
  const [showVariations, setShowVariations] = useState<Product | null>(null)
  const [showPizzaOrder, setShowPizzaOrder] = useState<Product | null>(null)
  const [showComboOrder, setShowComboOrder] = useState<Combo | null>(null)
  const [selectedVariations, setSelectedVariations] = useState<Record<string, string[]>>({})
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('dinheiro')
  const [discountInput, setDiscountInput] = useState('')
  const [cashReceived, setCashReceived] = useState('')
  const [showCheckout, setShowCheckout] = useState(false)
  const [attemptedSubmit, setAttemptedSubmit] = useState(false)
  const [saving, setSaving] = useState(false)
  const [lastSale, setLastSale] = useState<{ items: CartItem[]; paymentMethod: string; total: number; customerName: string; toKitchen: boolean; orderId?: string; phone?: string; delivery?: boolean } | null>(null)
  // Pedido por telefone (migration 065): retirada ou entrega, pagamento dividido.
  const [orderType, setOrderType] = useState<'pickup' | 'delivery'>('pickup')
  const [delivery, setDelivery] = useState<DeliveryForm>(EMPTY_DELIVERY)
  const [splitRows, setSplitRows] = useState<SplitRow[]>([])
  const [storeName, setStoreName] = useState('')
  const [establishmentId, setEstablishmentId] = useState<string>('')
  // Vai para a fila da aba Pedidos (cozinha) em vez de nascer concluída.
  // A escolha fica salva no aparelho.
  const [sendToKitchen, setSendToKitchen] = useState(true)

  useEffect(() => {
    try {
      if (localStorage.getItem(KITCHEN_KEY) === '0') setSendToKitchen(false)
    } catch {}
  }, [])

  const toggleKitchen = (next: boolean) => {
    setSendToKitchen(next)
    try {
      localStorage.setItem(KITCHEN_KEY, next ? '1' : '0')
    } catch {}
  }

  useEscapeKey(() => setShowCheckout(false), showCheckout)

  useEffect(() => {
    loadData()
  }, [])

  const loadData = async () => {
    log('painel:balcao', 'carregando produtos e categorias...')
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const { data: est, error: estError } = await supabase
        .from('establishments')
        .select('id, name')
        .eq('owner_id', user.id)
        .single()

      if (estError) logError('painel:balcao', 'erro ao buscar estabelecimento', estError)
      if (!est) return
      setEstablishmentId(est.id)
      setStoreName(est.name)

      const [catsRes, prodsRes, combosRes] = await Promise.all([
        supabase.from('categories').select('*').eq('establishment_id', est.id).order('display_order'),
        supabase.from('products').select('*').eq('establishment_id', est.id).eq('is_active', true).order('display_order'),
        supabase.from('combos').select('*').eq('establishment_id', est.id).eq('is_active', true).order('display_order'),
      ])

      if (catsRes.error) logError('painel:balcao', 'erro ao carregar categorias', catsRes.error)
      if (prodsRes.error) logError('painel:balcao', 'erro ao carregar produtos', prodsRes.error)
      if (combosRes.error) logError('painel:balcao', 'erro ao carregar combos', combosRes.error)
      if (catsRes.data) setCategories(catsRes.data)
      if (prodsRes.data) setProducts(prodsRes.data)
      if (combosRes.data) setCombos(combosRes.data)
      log('painel:balcao', 'dados carregados', {
        categorias: catsRes.data?.length || 0,
        produtos: prodsRes.data?.length || 0,
        combos: combosRes.data?.length || 0,
      })
    } catch (error) {
      logError('painel:balcao', 'exceção ao carregar dados', error)
    } finally {
      setLoading(false)
    }
  }

  const addToCart = async (product: Product) => {
    if (product.pizza_flavor_id) {
      setShowPizzaOrder(product)
      return
    }

    // Verificar se tem variações
    const supabase = createClient()
    const { data: groups } = await supabase
      .from('variation_groups')
      .select('*, options:variation_options(*)')
      .eq('product_id', product.id)
      .order('display_order')

    if (groups && groups.length > 0) {
      setShowVariations(product)
      setSelectedVariations({})
      return
    }

    addToCartDirect(product, [])
  }

  // Item de pizza: preço já calculado pela regra do sabor mais caro
  // (lib/pizza.ts) — não passa pela soma de price_delta do addToCartDirect.
  const addPizzaItemToCart = (product: Product, result: PizzaOrderResult) => {
    const variationsKey = result.variations.map(v => `${v.group_name}:${v.option_name}`).sort().join('|')
    const existingIndex = cart.findIndex(
      item => item.product.id === product.id &&
      item.variations.map(v => `${v.group_name}:${v.option_name}`).sort().join('|') === variationsKey
    )

    if (existingIndex >= 0) {
      const updated = [...cart]
      updated[existingIndex].quantity += 1
      updated[existingIndex].total_price = updated[existingIndex].unit_price * updated[existingIndex].quantity
      setCart(updated)
    } else {
      setCart([...cart, {
        product,
        quantity: 1,
        variations: result.variations,
        unit_price: result.unitPrice,
        total_price: result.unitPrice,
      }])
    }

    setShowPizzaOrder(null)
  }

  // Item de combo: preço sempre é o fixo do combo (migration 040) --
  // "produto" sintético só pra reaproveitar a renderização de carrinho
  // existente; track_stock: false porque o combo em si não tem estoque
  // próprio -- a baixa real acontece por componente escolhido (ver loop
  // de baixa de estoque em handleFinishSale).
  const addComboItemToCart = (combo: Combo, result: ComboOrderResult) => {
    const variationsKey = result.variations.map(v => `${v.group_name}:${v.option_name}`).sort().join('|')
    const existingIndex = cart.findIndex(
      item => item.product.id === combo.id &&
      item.variations.map(v => `${v.group_name}:${v.option_name}`).sort().join('|') === variationsKey
    )

    const syntheticProduct: Product = {
      id: combo.id,
      establishment_id: combo.establishment_id,
      name: combo.name,
      description: combo.description ?? undefined,
      price: combo.price,
      image_url: combo.image_url ?? undefined,
      stock_qty: 0,
      track_stock: false,
      is_active: true,
      display_order: combo.display_order,
      pizza_flavor_id: null,
    }

    if (existingIndex >= 0) {
      const updated = [...cart]
      updated[existingIndex].quantity += 1
      updated[existingIndex].total_price = updated[existingIndex].unit_price * updated[existingIndex].quantity
      setCart(updated)
    } else {
      setCart([...cart, {
        product: syntheticProduct,
        quantity: 1,
        variations: result.variations,
        unit_price: result.unitPrice,
        total_price: result.unitPrice,
        combo: { combo_id: result.comboId, selections: result.selections },
      }])
    }

    setShowComboOrder(null)
  }

  const addToCartDirect = (product: Product, variations: CartItem['variations']) => {
    const variationsKey = variations.map(v => `${v.group_name}:${v.option_name}`).sort().join('|')
    const existingIndex = cart.findIndex(
      item => item.product.id === product.id &&
      item.variations.map(v => `${v.group_name}:${v.option_name}`).sort().join('|') === variationsKey
    )

    if (existingIndex >= 0) {
      const current = cart[existingIndex]
      if (product.track_stock && current.quantity + 1 > product.stock_qty) {
        toast.error(`Estoque insuficiente. Disponível: ${product.stock_qty}`)
        setShowVariations(null)
        return
      }
      const updated = [...cart]
      updated[existingIndex].quantity += 1
      updated[existingIndex].total_price = updated[existingIndex].unit_price * updated[existingIndex].quantity
      setCart(updated)
    } else {
      if (product.track_stock && product.stock_qty < 1) {
        toast.error('Produto sem estoque disponível.')
        setShowVariations(null)
        return
      }
      const priceDelta = variations.reduce((sum, v) => sum + v.price_delta, 0)
      const unitPrice = Number(product.price) + priceDelta
      setCart([...cart, {
        product,
        quantity: 1,
        variations,
        unit_price: unitPrice,
        total_price: unitPrice,
      }])
    }

    setShowVariations(null)
  }

  const updateQuantity = (index: number, delta: number) => {
    const updated = [...cart]
    const item = updated[index]
    const maxQty = item.product.track_stock ? item.product.stock_qty : Infinity
    const nextQty = Math.max(1, item.quantity + delta)

    if (delta > 0 && nextQty > maxQty) {
      toast.error(`Estoque insuficiente. Disponível: ${maxQty}`)
      return
    }

    item.quantity = nextQty
    item.total_price = item.unit_price * item.quantity
    setCart(updated)
  }

  const removeFromCart = (index: number) => {
    setCart(cart.filter((_, i) => i !== index))
  }

  // Venda presencial: nome e telefone são opcionais (padrão "Consumidor
  // final"). Telefone informado faz o cliente acumular pontos.
  const feeRules = useFeeRules(establishmentId)
  const isDelivery = orderType === 'delivery'
  const cartSubtotal = cart.reduce((sum, item) => sum + item.total_price, 0)
  const discountValue = Math.min(Math.max(Number(discountInput.replace(',', '.')) || 0, 0), cartSubtotal)
  const deliveryFee = isDelivery ? deliveryFeeOf(delivery, feeRules, cartSubtotal) : 0
  const saleTotal = Math.round((cartSubtotal - discountValue + deliveryFee) * 100) / 100
  const splitting = splitRows.length > 1
  // Acréscimo no cartão (migration 069): soma quando a venda é no crédito/débito
  // (pagamento dividido não recebe). A divisão é feita sobre saleTotal.
  const cardData = useCardFeeRule(establishmentId)
  const cardFee = orderCardFee(
    cardData.rule,
    cart.map((it) => ({ product_id: it.product.id, combo_id: it.combo?.combo_id ?? null, unit_price: it.unit_price, quantity: it.quantity })),
    paymentMethod,
    cardData.productFees,
    splitting
  )
  const chargeTotal = Math.round((saleTotal + cardFee) * 100) / 100
  const cashValue = Number(cashReceived.replace(',', '.')) || 0
  const changeDue = !splitting && paymentMethod === 'dinheiro' && cashValue > 0 ? Math.round((cashValue - saleTotal) * 100) / 100 : null
  // Entrega precisa de nome, telefone e endereço; balcão segue opcional.
  const missingFields: string[] = []
  if (isDelivery) {
    if (!customerName.trim()) missingFields.push('nome do cliente')
    if (customerPhone.replace(/\D/g, '').length < 10) missingFields.push('telefone com DDD')
    missingFields.push(...deliveryMissing(delivery, feeRules))
  }
  if (splitting && Math.abs(splitsTotal(splitRows) - saleTotal) > 0.009) missingFields.push('as partes do pagamento somando o total')

  const handleFinishSaleClick = () => {
    if ((changeDue !== null && changeDue < 0) || missingFields.length > 0) {
      setAttemptedSubmit(true)
      return
    }
    handleFinishSale()
  }

  const handleFinishSale = async () => {
    setSaving(true)
    log('painel:balcao', 'finalizando venda...', { itens: cart.length, paymentMethod })

    try {
      const total = chargeTotal
      const supabase = createClient()
      // Pedido, baixa de estoque (com trava) e financeiro numa transação
      // só no banco (balcao_sale, migration 045): se o estoque acabou no
      // meio do caminho, nada é gravado pela metade.
      const { data: orderId, error } = await supabase.rpc('balcao_sale', { p_payload: {
        establishment_id: establishmentId,
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim(),
        payment_method: paymentMethod,
        discount: discountValue,
        change_for: !splitting && paymentMethod === 'dinheiro' && cashValue > 0 ? cashValue : null,
        send_to_kitchen: sendToKitchen || isDelivery,
        order_type: orderType,
        delivery_address: isDelivery ? { street: delivery.street, number: delivery.number, complement: delivery.complement, reference: delivery.reference, neighborhood: delivery.neighborhood, neighborhood_id: delivery.neighborhood_id } : null,
        shipping_fee: isDelivery && delivery.feeOverride.trim() ? deliveryFee : null,
        payment_splits: splitsPayload(splitRows),
        items: cart.map(item => ({
          product_id: item.product.id,
          product_name: item.product.name,
          quantity: item.quantity,
          unit_price: item.unit_price,
          total_price: item.total_price,
          image_url: item.product.image_url,
          variations: item.variations,
          combo_id: item.combo?.combo_id ?? null,
          combo_selections: item.combo?.selections,
        })),
      } })

      if (error) throw new Error(error.message)


      log('painel:balcao', 'venda finalizada com sucesso', { total })
      const phone = customerPhone.trim()
      setLastSale({ items: cart, paymentMethod, total, customerName: customerName.trim(), toKitchen: sendToKitchen || isDelivery, orderId: orderId as string, phone, delivery: isDelivery })
      setCart([])
      setCustomerName('')
      setCustomerPhone('')
      setPaymentMethod('dinheiro')
      setDiscountInput('')
      setCashReceived('')
      setSplitRows([])
      setDelivery(EMPTY_DELIVERY)
      setOrderType('pickup')
      setShowCheckout(false)
      // Atualiza o estoque mostrado nos cards.
      loadData()

      // Com telefone, o resumo fica até a loja enviar (ou fechar) o acompanhamento.
      if (phone.replace(/\D/g, '').length < 10) setTimeout(() => setLastSale(null), 12000)
    } catch (error: any) {
      logError('painel:balcao', 'erro ao finalizar venda', error)
      if (!/Estoque insuficiente/.test(error.message)) logCritical('painel:balcao:finalizar-venda', error.message, error, establishmentId)
      toast.error(error.message || 'Erro ao finalizar venda.')
    } finally {
      setSaving(false)
    }
  }

  const filteredProducts = products.filter(p => {
    const matchesSearch = p.name.toLowerCase().includes(search.toLowerCase())
    const matchesCategory = filterCategory === 'all' || p.category_id === filterCategory
    return matchesSearch && matchesCategory
  })

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value)
  }

  if (loading) {
    return (
      <PageSkeleton />
    )
  }

  if (!hasCompletoAccess) {
    return <FeatureGate featureName="O Balcão / PDV" description="Venda presencial rápida com busca de produtos e baixa de estoque automática." />
  }

  return (
    <div className="flex flex-col lg:flex-row gap-6 lg:h-[calc(100vh-8rem)]">
      {/* Products Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <div className="mb-4">
          <h1 className="page-title">Balcão / PDV</h1>
          <p className="page-subtitle">Toque nos produtos para montar a venda.</p>
        </div>

        {/* Search and Filter */}
        <div className="flex flex-col sm:flex-row gap-2 sm:gap-4 mb-4">
          <div className="relative flex-1">
            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Buscar produto..."
              className="input-field pl-10"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Buscar produto"
            />
          </div>
          <select
            className="input-field sm:w-48"
            aria-label="Categoria"
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
          >
            <option value="all">Todas</option>
            {combos.length > 0 && <option value={COMBOS_FILTER}>Combos</option>}
            {categories.map(cat => (
              <option key={cat.id} value={cat.id}>{cat.name}</option>
            ))}
          </select>
        </div>

        {/* Products Grid */}
        <div className="flex-1 lg:overflow-y-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 content-start pb-20 lg:pb-0">
          {filterCategory === COMBOS_FILTER ? combos.map(combo => (
            <button
              key={combo.id}
              onClick={() => setShowComboOrder(combo)}
              className="card-hover text-left p-3"
            >
              {combo.image_url && (
                <div className="relative w-full h-24 rounded-lg overflow-hidden mb-2">
                  <SmartImage src={combo.image_url} alt={combo.name} fill sizes="(max-width: 640px) 45vw, 180px" className="object-cover" />
                </div>
              )}
              <div className="flex items-center gap-1">
                <Layers size={12} className="text-primary-500 flex-shrink-0" />
                <p className="font-medium text-sm text-gray-900 truncate">{combo.name}</p>
              </div>
              <p className="text-primary-600 font-bold text-sm mt-1">{formatCurrency(Number(combo.price))}</p>
            </button>
          )) : filteredProducts.map(product => {
            const outOfStock = product.track_stock && product.stock_qty <= 0
            return (
            <button
              key={product.id}
              onClick={() => !outOfStock && addToCart(product)}
              disabled={outOfStock}
              className="card-hover text-left p-3 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {product.image_url && (
                <div className="relative w-full h-24 rounded-lg overflow-hidden mb-2">
                  <SmartImage
                    src={product.image_url}
                    alt={product.name}
                    fill
                    sizes="(max-width: 640px) 45vw, 180px"
                    className="object-cover"
                  />
                </div>
              )}
              <p className="font-medium text-sm text-gray-900 truncate">{product.name}</p>
              <p className="text-primary-600 font-bold text-sm mt-1">
                {formatCurrency(product.price)}
              </p>
              {outOfStock ? (
                <p className="text-xs text-red-500 mt-1 font-medium">Esgotado</p>
              ) : product.track_stock && product.stock_qty <= 5 && (
                <p className="text-xs text-red-500 mt-1">Estoque: {product.stock_qty}</p>
              )}
            </button>
            )
          })}
        </div>
      </div>

      {/* Celular: barra flutuante com total que abre o carrinho */}
      {!cartOpen && (
        <button
          type="button"
          onClick={() => setCartOpen(true)}
          className="fixed inset-x-3 bottom-[calc(var(--bottom-nav-h)+0.75rem)] z-30 flex min-h-[56px] items-center gap-3 rounded-2xl bg-primary-500 px-4 text-white shadow-float lg:hidden"
        >
          <span className="relative">
            <ShoppingCart size={22} aria-hidden="true" />
            {cart.length > 0 && (
              <span className="absolute -right-2 -top-2 min-w-[18px] rounded-full bg-comanda px-1 text-center text-[11px] font-bold leading-[18px] text-[#14172B]">{cart.length}</span>
            )}
          </span>
          <span className="flex-1 text-left font-semibold">{cart.length === 0 ? 'Carrinho vazio' : 'Ver carrinho'}</span>
          <span className="font-display text-lg font-bold tabular-nums">{formatCurrency(cartSubtotal)}</span>
        </button>
      )}
      {cartOpen && <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] lg:hidden" onClick={() => setCartOpen(false)} aria-hidden="true" />}

      {/* Cart Area */}
      <div
        className={`${cartOpen ? 'fixed inset-x-0 bottom-0 z-50 flex max-h-[88dvh] rounded-t-3xl pb-safe animate-slide-up shadow-2xl' : 'hidden'} lg:static lg:z-auto lg:flex lg:max-h-none lg:pb-0 lg:animate-none w-full lg:w-96 bg-white lg:rounded-2xl lg:shadow-sm border border-gray-200 flex-col`}
        role={cartOpen ? 'dialog' : undefined}
        aria-modal={cartOpen ? true : undefined}
        aria-label="Carrinho"
      >
        <div className="p-4 border-b border-gray-200">
          <div className="flex items-center gap-2">
            <ShoppingCart size={20} className="text-primary-500" aria-hidden="true" />
            <h2 className="font-semibold text-gray-900">Carrinho</h2>
            <span className="text-sm text-gray-500">({cart.length} {cart.length === 1 ? 'item' : 'itens'})</span>
            <button type="button" onClick={() => setCartOpen(false)} className="icon-btn ml-auto lg:hidden" aria-label="Fechar carrinho">
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {cart.length === 0 ? (
            <div className="text-center py-8 text-gray-400">
              <ShoppingCart size={40} className="mx-auto mb-2" />
              <p className="text-sm">Carrinho vazio</p>
              <p className="text-xs mt-1">Toque nos produtos para adicionar</p>
            </div>
          ) : (
            cart.map((item, index) => (
              <div key={index} className="flex items-start justify-between p-3 bg-gray-50 rounded-lg">
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm text-gray-900 truncate">{item.product.name}</p>
                  {item.variations.map((v, i) => (
                    <p key={i} className="text-xs text-gray-500">{v.group_name}: {v.option_name}</p>
                  ))}
                  <div className="flex items-center gap-2 mt-2">
                    <button
                      onClick={() => updateQuantity(index, -1)}
                      className="w-6 h-6 bg-gray-200 rounded flex items-center justify-center hover:bg-gray-300"
                      aria-label="Diminuir quantidade"
                    >
                      <Minus size={12} />
                    </button>
                    <span className="text-sm font-medium">{item.quantity}</span>
                    <button
                      onClick={() => updateQuantity(index, 1)}
                      className="w-6 h-6 bg-gray-200 rounded flex items-center justify-center hover:bg-gray-300"
                      aria-label="Aumentar quantidade"
                    >
                      <Plus size={12} />
                    </button>
                  </div>
                </div>
                <div className="text-right ml-2">
                  <p className="font-medium text-sm">{formatCurrency(item.total_price)}</p>
                  <button
                    onClick={() => removeFromCart(index)}
                    className="text-red-400 hover:text-red-600 mt-1"
                    aria-label="Remover item do carrinho"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Cart Footer */}
        {cart.length > 0 && (
          <div className="p-4 border-t border-gray-200 space-y-3">
            <div className="flex justify-between font-bold text-lg">
              <span>Total</span>
              <span className="text-primary-600">
                {formatCurrency(cart.reduce((sum, item) => sum + item.total_price, 0))}
              </span>
            </div>
            <button
              onClick={() => { setAttemptedSubmit(false); setCartOpen(false); setShowCheckout(true) }}
              className="btn-primary w-full"
            >
              Finalizar venda
            </button>
          </div>
        )}
      </div>

      {/* Pizza Order Modal */}
      {showPizzaOrder && showPizzaOrder.pizza_flavor_id && (
        <PizzaOrderModal
          productId={showPizzaOrder.id}
          productName={showPizzaOrder.name}
          productImageUrl={showPizzaOrder.image_url}
          pizzaFlavorId={showPizzaOrder.pizza_flavor_id}
          establishmentId={showPizzaOrder.establishment_id}
          onConfirm={(result) => addPizzaItemToCart(showPizzaOrder, result)}
          onClose={() => setShowPizzaOrder(null)}
        />
      )}

      {/* Variations Modal */}
      {showVariations && (
        <VariationModal
          product={showVariations}
          onConfirm={(variations) => addToCartDirect(showVariations, variations)}
          onClose={() => setShowVariations(null)}
        />
      )}

      {/* Combo Modal (migration 040) */}
      {showComboOrder && (
        <ComboOrderModal
          comboId={showComboOrder.id}
          comboName={showComboOrder.name}
          comboImageUrl={showComboOrder.image_url}
          comboPrice={showComboOrder.price}
          establishmentId={showComboOrder.establishment_id}
          onConfirm={(result) => addComboItemToCart(showComboOrder, result)}
          onClose={() => setShowComboOrder(null)}
        />
      )}

      {/* Checkout Modal */}
      {showCheckout && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={() => setShowCheckout(false)} />
          <div className="relative bg-white pb-safe rounded-t-3xl sm:rounded-2xl shadow-xl w-full max-w-md max-h-[92dvh] sm:max-h-[90vh] overflow-y-auto animate-slide-up sm:animate-fade-in p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">{isDelivery ? 'Pedido por telefone' : 'Finalizar Venda'}</h2>

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo do pedido">
                <button type="button" role="radio" aria-checked={!isDelivery} onClick={() => setOrderType('pickup')} className={`rounded-lg border-2 py-2 text-sm font-semibold inline-flex items-center justify-center gap-1.5 ${!isDelivery ? 'border-primary-500 bg-primary-50 text-primary-700' : 'border-gray-200 text-gray-700'}`}><Store size={15} /> Balcão / retirada</button>
                <button type="button" role="radio" aria-checked={isDelivery} onClick={() => setOrderType('delivery')} className={`rounded-lg border-2 py-2 text-sm font-semibold inline-flex items-center justify-center gap-1.5 ${isDelivery ? 'border-primary-500 bg-primary-50 text-primary-700' : 'border-gray-200 text-gray-700'}`}><Bike size={15} /> Entrega</button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="b-name" className="block text-sm font-medium text-gray-700 mb-1">Cliente {!isDelivery && <span className="text-gray-400 font-normal">(opcional)</span>}</label>
                  <input id="b-name" type="text" className="input-field" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Consumidor final" />
                </div>
                <div>
                  <label htmlFor="b-phone" className="block text-sm font-medium text-gray-700 mb-1">Telefone {!isDelivery && <span className="text-gray-400 font-normal">(pontos)</span>}</label>
                  <input id="b-phone" type="tel" className="input-field" value={customerPhone} onChange={(e) => setCustomerPhone(formatPhoneNumber(e.target.value))} placeholder="(11) 99999-8888" />
                </div>
              </div>
              <PhoneOrderDelivery
                establishmentId={establishmentId}
                phone={customerPhone}
                onName={(n) => { if (!customerName.trim()) setCustomerName(n) }}
                value={delivery}
                onChange={setDelivery}
                rules={feeRules}
                subtotal={cartSubtotal}
                delivery={isDelivery}
                showErrors={attemptedSubmit}
              />
              <div>
                <label htmlFor="b-discount" className="block text-sm font-medium text-gray-700 mb-1">Desconto (R$) <span className="text-gray-400 font-normal">(opcional)</span></label>
                <input id="b-discount" inputMode="decimal" className="input-field" value={discountInput} onChange={(e) => setDiscountInput(e.target.value.replace(/[^\d,.]/g, ''))} placeholder="0,00" />
              </div>
              <div>
                <p className="block text-sm font-medium text-gray-700 mb-1">Forma de pagamento</p>
                <PaymentSplitEditor total={saleTotal} method={paymentMethod} onMethod={setPaymentMethod} rows={splitRows} onRows={setSplitRows} idPrefix="pdv-pay" />
              </div>
              {!splitting && paymentMethod === 'dinheiro' && (
                <div className="bg-gray-50 rounded-lg p-3">
                  <label htmlFor="b-cash" className="block text-sm font-medium text-gray-700 mb-1">{isDelivery ? 'Troco para quanto? (o motoboy leva)' : 'Valor recebido'}</label>
                  <input id="b-cash" inputMode="decimal" className={`input-field ${attemptedSubmit && changeDue !== null && changeDue < 0 ? 'border-red-400' : ''}`} value={cashReceived} onChange={(e) => setCashReceived(e.target.value.replace(/[^\d,.]/g, ''))} placeholder="Ex: 50,00" />
                  {changeDue !== null && (
                    <p className={`text-sm mt-2 font-semibold ${changeDue < 0 ? 'text-red-600' : 'text-green-700'}`}>
                      {changeDue < 0 ? `Faltam ${formatCurrency(-changeDue)}` : `Troco: ${formatCurrency(changeDue)}`}
                    </p>
                  )}
                </div>
              )}

              <div className="border-t border-gray-200 pt-4 space-y-1">
                {discountValue > 0 && (
                  <div className="flex justify-between text-sm text-gray-600"><span>Desconto</span><span>-{formatCurrency(discountValue)}</span></div>
                )}
                {isDelivery && (
                  <div className="flex justify-between text-sm text-gray-600"><span>Entrega</span><span>{formatCurrency(deliveryFee)}</span></div>
                )}
                {cardFee > 0 && (
                  <div className="flex justify-between text-sm text-gray-600"><span>Acréscimo do cartão</span><span>+{formatCurrency(cardFee)}</span></div>
                )}
                <div className="flex justify-between font-bold text-lg">
                  <span>Total</span>
                  <span className="text-primary-600">{formatCurrency(chargeTotal)}</span>
                </div>
              </div>

              {isDelivery ? (
                <p className="text-sm text-gray-600 bg-gray-50 rounded-lg p-3 flex items-start gap-2"><ChefHat size={15} className="flex-shrink-0 mt-0.5" /> Vai para a fila de Pedidos com o motoboy padrão. Depois você manda o acompanhamento para o cliente no WhatsApp.</p>
              ) : (
              <label className="flex items-start gap-3 p-3 rounded-lg border border-gray-200 cursor-pointer hover:bg-gray-50">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary-600" checked={sendToKitchen} onChange={(e) => toggleKitchen(e.target.checked)} />
                <span className="text-sm">
                  <span className="font-medium text-gray-900 flex items-center gap-1.5"><ChefHat size={15} /> Enviar para a fila de pedidos</span>
                  <span className="block text-gray-500">Aparece na aba Pedidos para a cozinha preparar. Desmarque para itens já entregues na hora.</span>
                </span>
              </label>
              )}

              {attemptedSubmit && missingFields.length > 0 && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700 flex items-start gap-2">
                  <AlertCircle size={16} className="flex-shrink-0 mt-0.5" />
                  <span>Falta preencher: <strong>{missingFields.join(', ')}</strong>.</span>
                </div>
              )}

              <div className="flex gap-3">
                <button onClick={() => setShowCheckout(false)} className="btn-secondary flex-1">
                  Cancelar
                </button>
                <button
                  onClick={handleFinishSaleClick}
                  className="btn-primary flex-1"
                  disabled={saving}
                >
                  {saving ? <Loader2 size={18} className="animate-spin" /> : isDelivery ? 'Criar pedido de entrega' : 'Confirmar Venda'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Resumo pós-venda */}
      {lastSale && (
        <div className="fixed bottom-[calc(1rem+var(--bottom-nav-h))] right-4 left-4 sm:left-auto z-40 bg-white border border-gray-200 rounded-2xl shadow-xl sm:w-full max-w-xs animate-fade-in">
          <div className="flex items-center justify-between gap-2 bg-green-500 text-white px-4 py-2.5 rounded-t-xl">
            <span className="flex items-center gap-2 font-medium text-sm">
              <CheckCircle size={18} />
              {lastSale.toKitchen ? 'Venda enviada para a fila!' : 'Venda finalizada!'}
            </span>
            <button onClick={() => setLastSale(null)} className="text-white/80 hover:text-white" aria-label="Fechar resumo">
              <X size={16} />
            </button>
          </div>
          <div className="p-4 space-y-2">
            {lastSale.customerName && <p className="text-sm text-gray-600">Cliente: {lastSale.customerName}</p>}
            <div className="space-y-1">
              {lastSale.items.map((item, i) => (
                <div key={i} className="flex justify-between text-xs text-gray-600">
                  <span>{item.quantity}x {item.product.name}</span>
                  <span>{formatCurrency(item.total_price)}</span>
                </div>
              ))}
            </div>
            <div className="flex justify-between text-sm text-gray-600 pt-1 border-t border-gray-100">
              <span>Pagamento</span>
              <span>{paymentMethodLabel(lastSale.paymentMethod)}</span>
            </div>
            <div className="flex justify-between font-bold text-primary-600">
              <span>Total</span>
              <span>{formatCurrency(lastSale.total)}</span>
            </div>
            {lastSale.orderId && lastSale.phone && lastSale.phone.replace(/\D/g, '').length >= 10 && (
              <a
                href={`https://wa.me/${toWhatsAppNumber(lastSale.phone)}?text=${encodeURIComponent(trackingMessage({ customerName: lastSale.customerName, storeName, total: lastSale.total, delivery: !!lastSale.delivery, link: `${window.location.origin}/pedido/${lastSale.orderId}` }))}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setTimeout(() => setLastSale(null), 800)}
                className="btn-primary w-full text-sm mt-2"
              >
                <MessageCircle size={15} /> Enviar acompanhamento no WhatsApp
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
