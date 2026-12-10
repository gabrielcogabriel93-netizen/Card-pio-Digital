'use client'

import { PageSkeleton } from '@/components/PageLoading'
import { useState, useEffect, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import { log, logError } from '@/lib/logger'
import { downloadCsv } from '@/lib/csv'
import { useEscapeKey } from '@/lib/useEscapeKey'
import type { Courier, FinancialEntry } from '@/types'
import Link from 'next/link'
import { pendingByCourier } from '@/lib/courier'
import { DollarSign, TrendingUp, TrendingDown, Calendar, Loader2, ArrowLeft, ArrowRight, Plus, X, Download } from 'lucide-react'
import { toast, confirmDialog } from '@/components/Feedback'
import { periodRange, fetchAllRows, type Period } from '@/lib/salesReport'

export default function FinanceiroPage() {
  const [entries, setEntries] = useState<FinancialEntry[]>([])
  // Taxas de entrega dentro dos pedidos do período e o que falta pagar aos motoboys (migration 064).
  const [deliveryIncome, setDeliveryIncome] = useState(0)
  const [courierPending, setCourierPending] = useState<{ amount: number; deliveries: number } | null>(null)
  const [loading, setLoading] = useState(true)
  const [period, setPeriod] = useState<Period>('today')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [establishmentId, setEstablishmentId] = useState<string>('')
  const [showModal, setShowModal] = useState(false)
  const [saving, setSaving] = useState(false)
  const [entryType, setEntryType] = useState<'income' | 'expense'>('expense')
  const [entryAmount, setEntryAmount] = useState('')
  const [entryDescription, setEntryDescription] = useState('')

  useEscapeKey(() => setShowModal(false), showModal)

  const openNewEntry = () => {
    setEntryType('expense')
    setEntryAmount('')
    setEntryDescription('')
    setShowModal(true)
  }

  const handleDeleteEntry = async (entry: FinancialEntry) => {
    if (!(await confirmDialog('Excluir este lançamento?'))) return
    log('painel:financeiro', 'excluindo lançamento', { id: entry.id })
    try {
      const supabase = createClient()
      const { error } = await supabase.from('financial_entries').delete().eq('id', entry.id)
      if (error) throw error
      log('painel:financeiro', 'lançamento excluído com sucesso')
      await loadEntries()
    } catch (error: any) {
      logError('painel:financeiro', 'erro ao excluir lançamento', error)
      toast.error('Erro ao excluir: ' + error.message)
    }
  }

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault()
    const amount = parseFloat(entryAmount)
    if (!amount || amount <= 0 || !establishmentId) return
    setSaving(true)
    log('painel:financeiro', 'salvando novo lançamento', { entryType, amount })

    try {
      const supabase = createClient()
      const { error } = await supabase.from('financial_entries').insert({
        establishment_id: establishmentId,
        type: entryType,
        amount,
        description: entryDescription.trim() || null,
      })
      if (error) throw error

      log('painel:financeiro', 'lançamento salvo com sucesso')
      setShowModal(false)
      await loadEntries()
    } catch (error: any) {
      logError('painel:financeiro', 'erro ao salvar lançamento', error)
      toast.error('Erro ao salvar lançamento: ' + error.message)
    } finally {
      setSaving(false)
    }
  }

  // Memoizados (useCallback) porque loadEntries é chamado tanto pelo efeito
  // reativo a período/data quanto depois de salvar/excluir um lançamento —
  // sem isso o efeito precisaria escolher entre um array de deps
  // incompleto (bug de closure obsoleta) ou recarregar a cada render.
  const getDateRange = useCallback(
    () => periodRange(period, { customStart, customEnd, week: 'calendar' }),
    [period, customStart, customEnd]
  )

  const loadEntries = useCallback(async () => {
    log('painel:financeiro', 'carregando lançamentos...', { period })
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const { data: est, error: estError } = await supabase
        .from('establishments')
        .select('id')
        .eq('owner_id', user.id)
        .single()

      if (estError) logError('painel:financeiro', 'erro ao buscar estabelecimento', estError)
      if (!est) return
      setEstablishmentId(est.id)

      const { start, end } = getDateRange()

      const data = await fetchAllRows<FinancialEntry>((from, to) =>
        supabase
          .from('financial_entries')
          .select('*')
          .eq('establishment_id', est.id)
          .gte('created_at', start.toISOString())
          .lte('created_at', end.toISOString())
          .order('created_at', { ascending: false })
          .range(from, to)
      )
      setEntries(data)

      // Quanto das entradas de pedidos é taxa de entrega (vai para o motoboy).
      const orderIds = data.filter((e) => e.type === 'income' && e.order_id).map((e) => e.order_id as string)
      let fees = 0
      for (let i = 0; i < orderIds.length; i += 200) {
        const { data: os } = await supabase.from('orders').select('shipping_fee').in('id', orderIds.slice(i, i + 200))
        fees += (os || []).reduce((sum, o) => sum + Number(o.shipping_fee || 0), 0)
      }
      setDeliveryIncome(Math.round(fees * 100) / 100)

      const [{ data: cs, error: cErr }, { data: due }] = await Promise.all([
        supabase.from('couriers').select('id, pay_mode, daily_rate').eq('establishment_id', est.id),
        supabase.from('orders').select('courier_id, courier_fee, courier_paid_at, completed_at, status').eq('establishment_id', est.id).eq('status', 'completed').not('courier_id', 'is', null).is('courier_paid_at', null).limit(5000),
      ])
      if (cErr || !cs?.length) setCourierPending(null)
      else {
        let amount = 0
        let deliveries = 0
        pendingByCourier((due || []) as never, cs as Pick<Courier, 'id' | 'pay_mode' | 'daily_rate'>[]).forEach((v) => { amount += v.amount; deliveries += v.deliveries })
        setCourierPending({ amount: Math.round(amount * 100) / 100, deliveries })
      }
      log('painel:financeiro', 'lançamentos carregados', { total: data.length })
    } catch (error) {
      logError('painel:financeiro', 'exceção ao carregar financeiro', error)
    } finally {
      setLoading(false)
    }
  }, [getDateRange, period])

  useEffect(() => {
    loadEntries()
  }, [loadEntries])

  const totalIncome = entries
    .filter(e => e.type === 'income')
    .reduce((sum, e) => sum + Number(e.amount), 0)

  const totalExpense = entries
    .filter(e => e.type === 'expense')
    .reduce((sum, e) => sum + Number(e.amount), 0)

  const balance = totalIncome - totalExpense

  // De onde vem cada número: pedidos (lançados sozinhos no aceite / no
  // fechamento da comanda) x lançamentos manuais do lojista.
  const orderIncome = entries
    .filter(e => e.type === 'income' && e.order_id)
    .reduce((sum, e) => sum + Number(e.amount), 0)
  const orderFees = entries
    .filter(e => e.type === 'expense' && e.order_id)
    .reduce((sum, e) => sum + Number(e.amount), 0)
  const courierPayouts = entries
    .filter(e => e.type === 'expense' && !e.order_id && /^Repasse motoboy/.test(e.description || ''))
    .reduce((sum, e) => sum + Number(e.amount), 0)

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value)
  }

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  const handleExportCsv = () => {
    log('painel:financeiro', 'exportando CSV', { total: entries.length })
    const rows = entries.map((entry) => [
      formatDate(entry.created_at),
      entry.type === 'income' ? 'Entrada' : 'Saída',
      entry.description || '',
      Number(entry.amount).toFixed(2).replace('.', ','),
    ])
    downloadCsv(
      `financeiro-${period}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Data', 'Tipo', 'Descrição', 'Valor (R$)'],
      rows
    )
  }

  if (loading) {
    return (
      <PageSkeleton />
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Financeiro</h1>
          <p className="page-subtitle">Acompanhe suas movimentações financeiras.</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleExportCsv}
            className="btn-secondary"
            disabled={entries.length === 0}
            title="Exportar movimentações do período em CSV"
          >
            <Download size={18} />
            Exportar CSV
          </button>
          <button onClick={openNewEntry} className="btn-primary">
            <Plus size={18} />
            Novo Lançamento
          </button>
        </div>
      </div>

      {/* Period Filter */}
      <div className="flex flex-wrap gap-3">
        {[
          { value: 'today' as Period, label: 'Hoje' },
          { value: 'week' as Period, label: 'Esta Semana' },
          { value: 'month' as Period, label: 'Este Mês' },
          { value: 'custom' as Period, label: 'Personalizado' },
        ].map((opt) => (
          <button
            key={opt.value}
            onClick={() => setPeriod(opt.value)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              period === opt.value
                ? 'bg-primary-500 text-white'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Custom Date Range */}
      {period === 'custom' && (
        <div className="flex gap-4 items-center">
          <div>
            <label className="block text-sm text-gray-600 mb-1">Data inicial</label>
            <input
              type="date"
              className="input-field"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
            />
          </div>
          <span className="text-gray-400 mt-6">até</span>
          <div>
            <label className="block text-sm text-gray-600 mb-1">Data final</label>
            <input
              type="date"
              className="input-field"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
            />
          </div>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="card">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 bg-green-100 rounded-lg flex items-center justify-center">
              <TrendingUp size={20} className="text-green-600" />
            </div>
          </div>
          <p className="text-2xl font-bold text-green-600">{formatCurrency(totalIncome)}</p>
          <p className="text-sm text-gray-600">Entradas</p>
          <p className="text-xs text-gray-500 mt-1">
            Pedidos {formatCurrency(orderIncome)} · Manuais {formatCurrency(totalIncome - orderIncome)}
          </p>
          {deliveryIncome > 0 && (
            <p className="text-xs text-gray-500">Dos pedidos: produtos {formatCurrency(orderIncome - deliveryIncome)} · taxas de entrega {formatCurrency(deliveryIncome)}</p>
          )}
        </div>

        <div className="card">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 bg-red-100 rounded-lg flex items-center justify-center">
              <TrendingDown size={20} className="text-red-600" />
            </div>
          </div>
          <p className="text-2xl font-bold text-red-600">{formatCurrency(totalExpense)}</p>
          <p className="text-sm text-gray-600">Saídas</p>
          <p className="text-xs text-gray-500 mt-1">
            Tarifas do Pix automático {formatCurrency(orderFees)} · Repasses a motoboys {formatCurrency(courierPayouts)} · Manuais {formatCurrency(totalExpense - orderFees - courierPayouts)}
          </p>
        </div>

        <div className="card">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
              <DollarSign size={20} className="text-blue-600" />
            </div>
          </div>
          <p className={`text-2xl font-bold ${balance >= 0 ? 'text-blue-600' : 'text-red-600'}`}>
            {formatCurrency(balance)}
          </p>
          <p className="text-sm text-gray-600">Saldo do período</p>
          <p className="text-xs text-gray-500 mt-1">Pedido entra ao ser aceito; mesa, ao fechar a conta. Cancelou, sai.</p>
        </div>
      </div>

      {courierPending && courierPending.deliveries > 0 && (
        <div className="card flex flex-col sm:flex-row sm:items-center gap-2 border-amber-200 bg-amber-50">
          <div className="flex-1">
            <p className="font-semibold text-amber-900">A pagar aos motoboys: {formatCurrency(courierPending.amount)}</p>
            <p className="text-sm text-amber-800">{courierPending.deliveries} entrega(s) concluída(s) ainda sem acerto. O valor sai do Financeiro quando você paga o acerto.</p>
          </div>
          <Link href="/painel/motoboys" className="btn-primary text-sm py-2">Fazer acerto</Link>
        </div>
      )}

      {/* Entries List */}
      <div className="card">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Movimentações</h2>

        {entries.length === 0 ? (
          <div className="text-center py-8 text-gray-500">
            <DollarSign size={40} className="mx-auto mb-3 text-gray-300" />
            <p>Nenhuma movimentação neste período.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {entries.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                    entry.type === 'income' ? 'bg-green-100' : 'bg-red-100'
                  }`}>
                    {entry.type === 'income' ? (
                      <TrendingUp size={18} className="text-green-600" />
                    ) : (
                      <TrendingDown size={18} className="text-red-600" />
                    )}
                  </div>
                  <div>
                    <p className="text-sm font-medium text-gray-900">
                      {entry.description || (entry.type === 'income' ? 'Entrada' : 'Saída')}
                    </p>
                    <p className="text-xs text-gray-500">{formatDate(entry.created_at)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`font-medium ${
                    entry.type === 'income' ? 'text-green-600' : 'text-red-600'
                  }`}>
                    {entry.type === 'income' ? '+' : '-'}{formatCurrency(Number(entry.amount))}
                  </span>
                  {!entry.order_id && (
                    <button
                      onClick={() => handleDeleteEntry(entry)}
                      className="text-gray-300 hover:text-red-500 transition-colors"
                      title="Excluir lançamento"
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* New Entry Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={() => setShowModal(false)} />
          <div className="relative bg-white pb-safe rounded-t-3xl sm:rounded-2xl shadow-xl w-full max-w-md max-h-[92dvh] sm:max-h-[90vh] overflow-y-auto animate-slide-up sm:animate-fade-in">
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <h2 className="text-lg font-semibold text-gray-900">Novo Lançamento</h2>
              <button onClick={() => setShowModal(false)} className="p-1 hover:bg-gray-100 rounded" aria-label="Fechar">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveEntry} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Tipo</label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEntryType('expense')}
                    className={`flex-1 py-2 rounded-lg text-sm font-medium border-2 transition-colors ${
                      entryType === 'expense'
                        ? 'border-red-500 bg-red-50 text-red-700'
                        : 'border-gray-200 text-gray-600'
                    }`}
                  >
                    Saída
                  </button>
                  <button
                    type="button"
                    onClick={() => setEntryType('income')}
                    className={`flex-1 py-2 rounded-lg text-sm font-medium border-2 transition-colors ${
                      entryType === 'income'
                        ? 'border-green-500 bg-green-50 text-green-700'
                        : 'border-gray-200 text-gray-600'
                    }`}
                  >
                    Entrada
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Valor *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="input-field"
                  value={entryAmount}
                  onChange={(e) => setEntryAmount(e.target.value)}
                  placeholder="0,00"
                  required
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Descrição</label>
                <input
                  type="text"
                  className="input-field"
                  value={entryDescription}
                  onChange={(e) => setEntryDescription(e.target.value)}
                  placeholder="Ex: Compra de insumos, aluguel..."
                />
              </div>

              <div className="flex gap-3 pt-4 border-t border-gray-200">
                <button type="button" onClick={() => setShowModal(false)} className="btn-secondary flex-1">
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn-primary flex-1"
                  disabled={saving || !entryAmount || parseFloat(entryAmount) <= 0}
                >
                  {saving ? <Loader2 size={18} className="animate-spin" /> : 'Salvar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
