'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { logError } from '@/lib/logger'
import { formatPhoneNumber } from '@/lib/phone'
import { toast, confirmDialog } from '@/components/Feedback'
import { ThemeSwitcher } from '@/components/ThemeProvider'
import { typingSlug, finalSlug, localSlugStatus, slugStatusMessage, isValidEmail, isValidPhone, type SlugStatus } from '@/lib/accountForm'
import { Link2, Mail, Phone, KeyRound, Palette, Loader2, CheckCircle2, AlertCircle, Copy, ArrowRightLeft, UserRound } from 'lucide-react'

type Account = {
  email: string
  pendingEmail: string | null
  name: string
  establishmentId: string
  slug: string
  whatsapp: string
  ownerPhone: string
  customDomain: string | null
}

export default function ContaPage() {
  const [account, setAccount] = useState<Account | null>(null)
  const [loading, setLoading] = useState(true)
  const [origin, setOrigin] = useState('')

  const load = async () => {
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      let { data: est, error } = await supabase
        .from('establishments')
        .select('id, slug, whatsapp_number, owner_phone, custom_domain')
        .eq('owner_id', user.id)
        .maybeSingle()
      // Banco ainda sem a migration 068: carrega sem o telefone do titular.
      if (error && /owner_phone/.test(error.message || '')) {
        ;({ data: est, error } = await supabase
          .from('establishments')
          .select('id, slug, whatsapp_number, custom_domain')
          .eq('owner_id', user.id)
          .maybeSingle() as any)
      }
      if (error) throw error
      setAccount({
        email: user.email || '',
        pendingEmail: (user as any).new_email || null,
        name: user.user_metadata?.name || '',
        establishmentId: est?.id || '',
        slug: est?.slug || '',
        whatsapp: est?.whatsapp_number || '',
        ownerPhone: (est as any)?.owner_phone || '',
        customDomain: est?.custom_domain || null,
      })
    } catch (err) {
      logError('painel:conta', 'erro ao carregar conta', err)
      toast.error('Não foi possível carregar sua conta. Confira a conexão e tente de novo.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setOrigin(window.location.origin)
    load()
  }, [])

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl space-y-4" aria-busy="true">
        <div className="skeleton h-9 w-48" />
        <div className="skeleton h-40" />
        <div className="skeleton h-40" />
      </div>
    )
  }

  if (!account) {
    return (
      <div className="mx-auto max-w-2xl empty-state">
        <AlertCircle className="text-gray-300" size={32} aria-hidden="true" />
        <p className="font-medium text-gray-700">Não conseguimos abrir sua conta agora.</p>
        <button className="btn-primary mt-2" onClick={() => { setLoading(true); load() }}>Tentar de novo</button>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <h1 className="page-title">Minha conta</h1>
        <p className="page-subtitle">Link da loja, dados do titular, acesso e aparência.</p>
      </header>

      <SlugSection account={account} origin={origin} onSaved={(slug) => setAccount({ ...account, slug })} />
      <OwnerSection account={account} onSaved={(patch) => setAccount({ ...account, ...patch })} />
      <EmailSection account={account} origin={origin} onRequested={(email) => setAccount({ ...account, pendingEmail: email })} />
      <PasswordSection />

      <section className="card space-y-3">
        <SectionHeader icon={Palette} title="Aparência" text="Vale para este aparelho. “Automático” segue o modo claro ou escuro do celular." />
        <ThemeSwitcher />
      </section>

      <section className="rounded-2xl border border-primary-200 bg-primary-50 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <ArrowRightLeft className="mt-0.5 shrink-0 text-primary-600" size={20} aria-hidden="true" />
          <div className="text-sm text-gray-700">
            <h2 className="font-display text-base font-bold text-gray-900">Passar a loja para o dono</h2>
            <p className="mt-1">Cadastrou a loja com o seu e-mail para ajudar um cliente? Faça assim:</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li>Troque o <strong>nome e o telefone do titular</strong> pelos do dono.</li>
              <li>Troque o <strong>e-mail de acesso</strong> pelo e-mail do dono. Ele recebe um link e confirma.</li>
              <li>Depois da confirmação, o dono entra com o e-mail dele e usa <strong>“Esqueci minha senha”</strong> na tela de login para criar a própria senha.</li>
            </ol>
            <p className="mt-2 text-gray-500">Pedidos, cardápio, clientes e assinatura continuam na loja. Nada é perdido.</p>
          </div>
        </div>
      </section>
    </div>
  )
}

function SectionHeader({ icon: Icon, title, text }: { icon: typeof Mail; title: string; text?: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-600">
        <Icon size={20} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <h2 className="section-title">{title}</h2>
        {text && <p className="mt-0.5 text-sm text-gray-500">{text}</p>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Link
function SlugSection({ account, origin, onSaved }: { account: Account; origin: string; onSaved: (slug: string) => void }) {
  const [value, setValue] = useState(account.slug)
  const [status, setStatus] = useState<SlugStatus | 'checking' | null>(null)
  const [saving, setSaving] = useState(false)
  const seq = useRef(0)
  const slug = finalSlug(value)
  const changed = slug !== account.slug
  const prefix = `${origin.replace(/^https?:\/\//, '')}/loja/`

  // Confere no banco enquanto digita (com pequena espera).
  useEffect(() => {
    if (!changed) {
      setStatus(null)
      return
    }
    const local = localSlugStatus(slug)
    if (local) {
      setStatus(local)
      return
    }
    setStatus('checking')
    const id = ++seq.current
    const t = setTimeout(async () => {
      const { data, error } = await createClient().rpc('check_store_slug', { p_slug: slug })
      if (id !== seq.current) return
      setStatus(error ? null : (data as SlugStatus))
    }, 400)
    return () => clearTimeout(t)
  }, [slug, changed])

  const save = async () => {
    if (!changed || (status && status !== 'ok' && status !== 'checking')) return
    const ok = await confirmDialog({
      title: 'Trocar o link da loja?',
      message: `O novo endereço será ${prefix}${slug}. O link antigo continua funcionando e leva para o novo, então QR codes já impressos não quebram.`,
      confirmLabel: 'Trocar link',
    })
    if (!ok) return
    setSaving(true)
    try {
      const { data, error } = await createClient().rpc('change_store_slug', { p_slug: slug })
      if (error) throw error
      onSaved(String(data))
      setValue(String(data))
      toast.success('Link da loja atualizado')
    } catch (err: any) {
      const msg = String(err?.message || '')
      toast.error(/change_store_slug|function/.test(msg) && !/[áéíóú]/.test(msg)
        ? 'Essa opção fica disponível após a atualização do banco (migration 068).'
        : msg || 'Não foi possível trocar o link.')
    } finally {
      setSaving(false)
    }
  }

  const copy = () => {
    navigator.clipboard?.writeText(`${origin}/loja/${account.slug}`)
    toast.success('Link copiado')
  }

  const message =
    status === 'checking' ? 'Conferindo…' : status ? slugStatusMessage(status) : changed ? '' : 'Este é o link atual da sua loja.'
  const tone = status === 'ok' ? 'text-green-700' : status && status !== 'checking' ? 'text-red-600' : 'text-gray-500'

  return (
    <section className="card space-y-4">
      <SectionHeader icon={Link2} title="Link da loja" text="Personalize o final do endereço do seu cardápio." />
      <div>
        <label htmlFor="slug" className="field-label">Endereço do cardápio</label>
        <div className="flex items-stretch overflow-hidden rounded-xl border border-gray-300 bg-white focus-within:border-primary-500 focus-within:ring-2 focus-within:ring-primary-500/40">
          <span className="hidden items-center bg-gray-50 pl-3 pr-1 text-sm text-gray-500 sm:flex">{prefix}</span>
          <input
            id="slug"
            value={value}
            onChange={(e) => setValue(typingSlug(e.target.value))}
            onBlur={() => setValue(finalSlug(value))}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputMode="url"
            aria-describedby="slug-status"
            className="min-h-[44px] w-full border-0 bg-transparent px-3 py-2.5 text-gray-900 focus:ring-0"
          />
        </div>
        <p className="mt-1 text-xs text-gray-500 sm:hidden">{prefix}{slug || '…'}</p>
        <p id="slug-status" aria-live="polite" className={`mt-1.5 flex items-center gap-1.5 text-sm ${tone}`}>
          {status === 'ok' && <CheckCircle2 size={15} aria-hidden="true" />}
          {status && status !== 'ok' && status !== 'checking' && <AlertCircle size={15} aria-hidden="true" />}
          {status === 'checking' && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
          {message}
        </p>
        {account.customDomain && (
          <p className="field-hint">Seu domínio próprio ({account.customDomain}) continua igual.</p>
        )}
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <button type="button" onClick={copy} className="btn-secondary">
          <Copy size={16} aria-hidden="true" /> Copiar link atual
        </button>
        <button
          type="button"
          onClick={save}
          disabled={!changed || saving || (!!status && status !== 'ok')}
          className="btn-primary sm:ml-auto"
        >
          {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          Salvar novo link
        </button>
      </div>
    </section>
  )
}

// ------------------------------------------------------ Titular da conta
function OwnerSection({ account, onSaved }: { account: Account; onSaved: (p: Partial<Account>) => void }) {
  const [name, setName] = useState(account.name)
  const [phone, setPhone] = useState(formatPhoneNumber(account.ownerPhone || account.whatsapp))
  const [alsoWhatsapp, setAlsoWhatsapp] = useState(false)
  const [saving, setSaving] = useState(false)
  const phoneError = phone && !isValidPhone(phone) ? 'Informe o telefone com DDD.' : ''

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return toast.error('Informe o nome do responsável.')
    if (phoneError) return toast.error(phoneError)
    setSaving(true)
    try {
      const supabase = createClient()
      const { error: userError } = await supabase.auth.updateUser({ data: { name: name.trim() } })
      if (userError) throw userError
      const update: Record<string, string> = { owner_phone: phone }
      if (alsoWhatsapp && phone) update.whatsapp_number = phone
      let { error } = await supabase.from('establishments').update(update).eq('id', account.establishmentId)
      if (error && /owner_phone/.test(error.message || '')) {
        // Banco sem a migration 068: salva só o WhatsApp, se pedido.
        if (update.whatsapp_number) {
          ;({ error } = await supabase.from('establishments').update({ whatsapp_number: phone }).eq('id', account.establishmentId))
        } else {
          error = null
        }
        toast('O telefone do titular fica disponível após a atualização do banco.')
      }
      if (error) throw error
      onSaved({ name: name.trim(), ownerPhone: phone, ...(update.whatsapp_number ? { whatsapp: phone } : {}) })
      toast.success('Dados do titular salvos')
    } catch (err: any) {
      logError('painel:conta', 'erro ao salvar titular', err)
      toast.error('Não foi possível salvar agora. Tente de novo.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="card space-y-4">
      <SectionHeader icon={UserRound} title="Titular da conta" text="Quem responde pela loja junto à Freguês." />
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="owner-name" className="field-label">Nome do responsável</label>
          <input id="owner-name" className="input-field" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </div>
        <div>
          <label htmlFor="owner-phone" className="field-label">Telefone principal</label>
          <div className="relative">
            <Phone size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
            <input
              id="owner-phone"
              className="input-field pl-10"
              value={phone}
              onChange={(e) => setPhone(formatPhoneNumber(e.target.value))}
              inputMode="tel"
              autoComplete="tel"
              placeholder="(11) 99999-8888"
              aria-invalid={!!phoneError}
              aria-describedby="owner-phone-hint"
            />
          </div>
          <p id="owner-phone-hint" className={phoneError ? 'mt-1.5 text-xs text-red-600' : 'field-hint'}>
            {phoneError || 'Usado pela equipe Freguês para falar com você.'}
          </p>
        </div>
      </div>
      <label className="flex items-start gap-3 rounded-xl bg-gray-50 p-3 text-sm text-gray-700">
        <input type="checkbox" className="mt-0.5 h-5 w-5 rounded" checked={alsoWhatsapp} onChange={(e) => setAlsoWhatsapp(e.target.checked)} />
        <span>
          Usar também como <strong>WhatsApp da loja</strong> (onde os clientes falam com você).
          <span className="block text-xs text-gray-500">Atual: {formatPhoneNumber(account.whatsapp) || 'não informado'}</span>
        </span>
      </label>
      <div className="flex justify-end">
        <button type="submit" disabled={saving} className="btn-primary w-full sm:w-auto">
          {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          Salvar titular
        </button>
      </div>
    </form>
  )
}

// ----------------------------------------------------------- E-mail
function EmailSection({ account, origin, onRequested }: { account: Account; origin: string; onRequested: (email: string) => void }) {
  const [email, setEmail] = useState('')
  const [saving, setSaving] = useState(false)
  const invalid = email.trim() !== '' && !isValidEmail(email)

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const next = email.trim().toLowerCase()
    if (!isValidEmail(next)) return toast.error('Digite um e-mail válido.')
    if (next === account.email.toLowerCase()) return toast.error('Esse já é o e-mail da conta.')
    const ok = await confirmDialog({
      title: 'Trocar o e-mail de acesso?',
      message: `Vamos enviar um link de confirmação para ${next}. A troca só vale depois que o link for aberto. Até lá, o login continua com ${account.email}.`,
      confirmLabel: 'Enviar confirmação',
    })
    if (!ok) return
    setSaving(true)
    try {
      const { error } = await createClient().auth.updateUser({ email: next }, { emailRedirectTo: `${origin}/login?confirmado=1` })
      if (error) throw error
      onRequested(next)
      setEmail('')
      toast.success('Confirmação enviada. Peça para abrirem o link no novo e-mail.')
    } catch (err: any) {
      logError('painel:conta', 'erro ao trocar e-mail', err)
      const msg = String(err?.message || '')
      toast.error(
        /already|registered|exists/i.test(msg)
          ? 'Esse e-mail já tem uma conta na Freguês. Use outro e-mail.'
          : /rate|seconds/i.test(msg)
            ? 'Aguarde um minuto antes de pedir outra confirmação.'
            : 'Não foi possível trocar o e-mail agora. Tente de novo.'
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="card space-y-4">
      <SectionHeader icon={Mail} title="E-mail de acesso" text="O e-mail usado para entrar no painel e receber avisos da assinatura." />
      <div className="rounded-xl bg-gray-50 px-4 py-3">
        <p className="text-xs font-medium text-gray-500">E-mail atual</p>
        <p className="break-all font-semibold text-gray-900">{account.email}</p>
        {account.pendingEmail && (
          <p className="mt-2 flex items-start gap-1.5 text-sm text-amber-800">
            <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>Aguardando confirmação de <strong className="break-all">{account.pendingEmail}</strong>. Pode chegar um link também no e-mail atual: se chegar, confirme os dois.</span>
          </p>
        )}
      </div>
      <div>
        <label htmlFor="new-email" className="field-label">Novo e-mail</label>
        <input
          id="new-email"
          type="email"
          className="input-field"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          inputMode="email"
          placeholder="email@doestabelecimento.com.br"
          aria-invalid={invalid}
        />
        {invalid && <p className="mt-1.5 text-xs text-red-600">Confira o e-mail digitado.</p>}
      </div>
      <div className="flex justify-end">
        <button type="submit" disabled={saving || !email.trim() || invalid} className="btn-primary w-full sm:w-auto">
          {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          Trocar e-mail
        </button>
      </div>
    </form>
  )
}

// ------------------------------------------------------------ Senha
function PasswordSection() {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const short = password !== '' && password.length < 8
  const mismatch = confirm !== '' && confirm !== password

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (password.length < 8) return toast.error('A senha precisa ter pelo menos 8 caracteres.')
    if (password !== confirm) return toast.error('As senhas não conferem.')
    setSaving(true)
    try {
      const { error } = await createClient().auth.updateUser({ password })
      if (error) throw error
      setPassword('')
      setConfirm('')
      toast.success('Senha alterada')
    } catch (err: any) {
      logError('painel:conta', 'erro ao trocar senha', err)
      const msg = String(err?.message || '')
      toast.error(/different|same/i.test(msg) ? 'A nova senha precisa ser diferente da atual.' : /reauth/i.test(msg) ? 'Por segurança, saia e entre de novo antes de trocar a senha.' : 'Não foi possível trocar a senha agora.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="card space-y-4">
      <SectionHeader icon={KeyRound} title="Senha" text="Esqueceu a senha atual? Use “Esqueci minha senha” na tela de login." />
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="new-pass" className="field-label">Nova senha</label>
          <input id="new-pass" type="password" className="input-field" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" aria-invalid={short} />
          <p className={short ? 'mt-1.5 text-xs text-red-600' : 'field-hint'}>Mínimo de 8 caracteres.</p>
        </div>
        <div>
          <label htmlFor="new-pass-2" className="field-label">Repita a nova senha</label>
          <input id="new-pass-2" type="password" className="input-field" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" aria-invalid={mismatch} />
          {mismatch && <p className="mt-1.5 text-xs text-red-600">As senhas não conferem.</p>}
        </div>
      </div>
      <div className="flex justify-end">
        <button type="submit" disabled={saving || !password || short || mismatch} className="btn-primary w-full sm:w-auto">
          {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          Trocar senha
        </button>
      </div>
      <p className="text-xs text-gray-500">
        Precisa de ajuda com a conta? <Link href="/painel/ajuda" className="font-semibold text-primary-600 underline">Fale com a gente</Link>.
      </p>
    </form>
  )
}
