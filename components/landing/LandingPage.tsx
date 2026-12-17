'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  Menu, X, Smartphone, ShoppingCart, LineChart, Package, Store, Pizza, ChevronRight, ChevronDown,
  CheckCircle, Palette, Bike, ClipboardList, Sparkles, Gift, Tag, Zap, Instagram, MessageCircle, Wallet, QrCode,
  PlayCircle, ArrowRight, Heart, Repeat, Share2, Sandwich, Cake, UtensilsCrossed, Truck, Send, RotateCcw, UserX, Layers,
  Box, CalendarDays, BadgePercent, GalleryHorizontalEnd, Printer, MapPin, Bell, Megaphone, DollarSign, Globe,
} from 'lucide-react'
import { BrandLockup } from '@/components/Logo'
import { MenuScreen, ProductScreen, CheckoutScreen, TrackingScreen } from '@/components/landing/Mockups'
import { PanelDemo } from '@/components/landing/PanelDemo'
import { Lazy3D, LazyVideo } from '@/components/landing/Lazy3D'
import { BRAND } from '@/lib/brand'
import { TrackVisit } from '@/components/TrackVisit'
import { hasTrial, daysText, startLabel, offerBadge, offerFinePrint, discountText, type SignupOffer } from '@/lib/offer'
import { COMPLETO_MONTHLY_PRICE, ESSENCIAL_FEATURES, COMPLETO_FEATURES, ANNUAL_MONTHS_PAID } from '@/lib/plans'
import { MotionRoot, Reveal, Stagger, StaggerItem, CountUp, Scribble, FloatNote, motion } from '@/components/landing/Motion'

const brl = (n: number) => `R$ ${n.toFixed(2).replace('.', ',')}`

const TESTIMONIALS = [
  {
    title: 'Facilitou muito o atendimento aos meus clientes',
    quote: 'Antes eu precisava ficar mandando foto do cardápio toda hora no WhatsApp. Agora é só mandar o link e o cliente consegue ver tudo pelo celular. Ficou muito mais organizado.',
    name: 'Mariana',
    role: 'proprietária de lanchonete',
  },
  {
    title: 'Ficou muito mais profissional',
    quote: 'Eu queria uma solução simples para deixar meu cardápio mais bonito e profissional, sem precisar contratar alguém para fazer um site. Consegui colocar tudo no ar de forma muito mais prática.',
    name: 'Rafael',
    role: 'dono de hamburgueria',
  },
  {
    title: 'Meus clientes conseguem acessar de qualquer lugar',
    quote: 'Uma das coisas que mais gostei foi poder atualizar os produtos sem precisar refazer o cardápio inteiro. Quando mudo preço ou adiciono alguma coisa, fica muito mais fácil manter tudo atualizado.',
    name: 'Juliana',
    role: 'proprietária de restaurante',
  },
  {
    title: 'Muito mais prático que o cardápio tradicional',
    quote: 'Eu estava procurando uma opção simples para parar de depender daqueles cardápios impressos. O digital ficou muito mais prático para mim e para os clientes.',
    name: 'Lucas',
    role: 'proprietário de pizzaria',
  },
  {
    title: 'Consegui deixar meu negócio com outra aparência',
    quote: 'O cardápio digital deixou minha apresentação muito mais organizada. O cliente consegue abrir pelo celular, visualizar os produtos e encontrar o que quer de forma rápida.',
    name: 'Camila',
    role: 'proprietária de cafeteria',
  },
  {
    title: 'A implantação foi muito simples',
    quote: 'Eu não entendo muito de tecnologia e justamente por isso queria algo fácil de usar. Consegui configurar meu cardápio sem complicação e já comecei a divulgar o link para meus clientes.',
    name: 'André',
    role: 'proprietário de delivery',
  },
  {
    title: 'Agora não preciso ficar enviando o cardápio toda vez',
    quote: 'Antes, quando alguém perguntava pelos produtos, eu precisava procurar a imagem ou PDF e mandar no WhatsApp. Agora simplesmente envio o link do meu cardápio.',
    name: 'Fernanda',
    role: 'empreendedora',
  },
  {
    title: 'Era exatamente o que eu precisava',
    quote: 'Eu queria um cardápio digital simples, bonito e que funcionasse bem no celular. A solução resolveu justamente essa necessidade sem deixar o processo complicado.',
    name: 'Thiago',
    role: 'proprietário de restaurante',
  },
]

const FAQ_ITEMS = [
  {
    question: 'Qual a diferença entre os planos Essencial e Completo?',
    answer: 'O Essencial tem tudo pra colocar seu cardápio no ar e vender direto: cardápio digital, pedidos no painel com alarme, app da loja com notificações, entrega/retirada, combos e mais. O Completo soma ferramentas de operação e venda: controle de estoque, Balcão/PDV, programa de fidelidade, cupons, Pix automático, cardápio de mesa com QR Code, relatórios, prato em 3D na mesa do cliente e domínio próprio. Durante o teste grátis (quando houver), os dois planos vêm liberados.',
  },
  {
    question: 'Tem taxa ou comissão por pedido?',
    answer: 'Não. Você paga sua assinatura e fica com 100% do valor das suas vendas — sem comissão por pedido, nem no Pix automático.',
  },
  {
    question: 'Preciso saber programar ou mexer com tecnologia?',
    answer: 'Não. Você monta o cardápio pelo painel — fotos, preços e categorias — em poucos minutos, sem instalar nada.',
  },
  {
    question: 'Funciona só para comida, ou serve pra loja de roupa, papelaria, chocolates...?',
    answer: 'Serve para qualquer tipo de produto. No cadastro você responde um quiz rápido (com preparo, produto pronto ou os dois) e o painel já nasce ajustado ao seu negócio.',
  },
  {
    question: 'Como o cliente faz o pedido?',
    answer: 'Ele acessa o link do seu cardápio (pode mandar no WhatsApp e no Instagram), monta o pedido e confirma em poucos toques, sem cadastro. Se quiser, paga na hora com Pix automático. Depois ele instala o app da sua loja, com o seu logo, e acompanha o pedido por notificação.',
  },
  {
    question: 'Como eu fico sabendo de um pedido novo?',
    answer: 'O pedido cai na hora no seu painel, com campainha até alguém aceitar, e chega como notificação no seu celular mesmo com o painel fechado. O cliente recebe cada mudança de status (aceito, em preparo, saiu para entrega) por notificação do app da sua loja, sem depender de WhatsApp.',
  },
  {
    question: 'Dá pra usar com iFood ao mesmo tempo?',
    answer: 'Hoje o Freguês é o seu canal de vendas próprio (cardápio + app da sua loja), sem comissão nenhuma. Você pode continuar vendendo pelo iFood em paralelo — só não fica centralizado no mesmo painel.',
  },
  {
    question: 'Como funciona o prato em 3D e na mesa do cliente?',
    answer: 'No plano Completo você envia o arquivo 3D do prato (feito com o celular em apps gratuitos de escaneamento, como Polycam ou RealityScan) e o cardápio ganha o botão "Ver em 3D e na sua mesa". O cliente gira o prato e, pela câmera, vê o prato em tamanho real sobre a mesa dele, no Android e no iPhone, sem instalar nada. O painel traz o passo a passo completo.',
  },
  {
    question: 'Imprime a comanda automaticamente?',
    answer: 'Sim. Com uma impressora térmica (recomendamos 80 mm, USB, com guilhotina) ligada ao computador do balcão, cada pedido aceito sai impresso sozinho. No painel há um guia com a configuração, recibo de teste e solução de problemas. No Android, dá para imprimir pedido a pedido numa térmica Bluetooth.',
  },
  {
    question: 'Posso pagar com Pix? Tem plano anual?',
    answer: `Sim. No painel, em Planos, você paga a mensalidade com Pix (QR Code ou copia e cola, confirmação na hora) ou assina no cartão, que renova sozinho. No Pix também tem o plano anual: 12 meses pelo preço de ${ANNUAL_MONTHS_PAID}. Avisamos antes de vencer e, se passar do dia, você ainda tem 3 dias de carência.`,
  },
  {
    question: 'Posso cancelar quando quiser?',
    answer: 'Sim. Sem contrato de fidelidade — o cancelamento é feito direto pelo painel, quando você quiser.',
  },
]

const CATEGORIES = [
  { icon: <Pizza className="w-7 h-7" />, title: 'Pizzarias' },
  { icon: <Sandwich className="w-7 h-7" />, title: 'Lanchonetes' },
  { icon: <Cake className="w-7 h-7" />, title: 'Confeitarias' },
  { icon: <UtensilsCrossed className="w-7 h-7" />, title: 'Restaurantes' },
  { icon: <Truck className="w-7 h-7" />, title: 'Delivery' },
  { icon: <Store className="w-7 h-7" />, title: 'Pequenos negócios' },
]

// O ciclo do freguês: o que o Freguês faz em cada etapa da venda.
const CYCLE = [
  { icon: <Share2 className="w-5 h-5" />, step: 'Atrai', title: 'Seu cardápio vira post', desc: 'Artes prontas pro story e pro feed, link na bio, QR na mesa e banner de oferta. Quem vê, já pede.' },
  { icon: <Zap className="w-5 h-5" />, step: 'Converte', title: 'Pedido em 3 toques', desc: 'Sem cadastro, sem baixar app. Pix na hora e o pedido cai no painel com campainha.' },
  { icon: <Heart className="w-5 h-5" />, step: 'Fideliza', title: 'Pontos que dão vontade de voltar', desc: 'Fidelidade, cupom de volta e o app com a sua marca na tela do celular do cliente.' },
  { icon: <Repeat className="w-5 h-5" />, step: 'Traz de volta', title: 'Quem sumiu, volta', desc: 'Push de oferta, aviso de loja aberta, aniversário e lista de quem não pede há dias.' },
]

const MICRO = [
  'Cupom de volta', 'Fidelidade', 'Push com a sua marca', 'Artes pro Instagram', 'Cardápio do dia', 'Carrinho abandonado',
  'Promoções sugeridas', 'Aniversariantes', 'QR na mesa', 'Pix automático', 'Taxa por bairro', 'Banner de oferta',
  'Clientes inativos', 'Comanda impressa', 'Combo e meio a meio', 'Prato em 3D',
]

// Mockup ilustrativo: o aviso de pedido novo no celular do lojista (push
// do painel) e o cartão do pedido como aparece em Pedidos.
function NewOrderMockup({ compact = false }: { compact?: boolean }) {
  const textSize = compact ? 'text-[9px] leading-tight' : 'text-[11px] leading-snug'
  return (
    <div className="h-full flex flex-col bg-gradient-to-b from-gray-800 to-gray-900 p-3">
      <p className="text-center text-white/80 text-2xl font-light mt-4">10:24</p>
      <div className={`mt-4 rounded-2xl bg-white/95 p-2.5 shadow-lg text-gray-900 ${textSize}`}>
        <div className="flex items-center gap-1.5 mb-1">
          <span className="w-4 h-4 rounded bg-primary-600 text-white flex items-center justify-center"><Store className="w-2.5 h-2.5" /></span>
          <span className="font-semibold">Freguês · agora</span>
        </div>
        <p className="font-bold">Novo pedido!</p>
        <p>Ana Souza · R$ 56,90</p>
      </div>
      <div className={`mt-3 rounded-2xl bg-amber-300 p-2.5 text-gray-900 ${textSize}`}>
        <p className="font-bold">🔔 Pedido #A1B2C3</p>
        <p>1x Pizza Margherita</p>
        <p>2x Refrigerante Lata</p>
        <p className="mt-1">🛵 Entrega · Rua das Flores, 123</p>
        <p className="font-bold mt-1">Total R$ 56,90</p>
        <div className="mt-2 rounded-lg bg-gray-900 text-white text-center py-1 font-semibold">Aceitar (35 min)</div>
      </div>
    </div>
  )
}

// Pergunta do cartão depende da oferta (teste grátis ligado ou não).
function offerFaq(offer: SignupOffer) {
  if (hasTrial(offer)) {
    return { question: 'Preciso de cartão de crédito para testar?', answer: `Não. Você cria a conta e já usa os ${daysText(offer.trialDays)} grátis com tudo liberado, sem precisar cadastrar cartão.` }
  }
  const d = discountText(offer)
  return { question: 'Como funciona a assinatura?', answer: `Você cria a conta, escolhe o plano e paga a mensalidade com Pix ou no cartão${d ? ` (com ${d})` : ''}. No Pix tem plano anual com 2 meses grátis. Sem fidelidade e sem comissão sobre as suas vendas: cancele quando quiser.` }
}

export function LandingPage({ offer }: { offer: SignupOffer }) {
  const trial = hasTrial(offer)
  const badge = offerBadge(offer)
  const faqItems = [...FAQ_ITEMS, offerFaq(offer)]
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0)

  const navLinks = [
    { href: '#funcionalidades', label: 'Recursos' },
    { href: '#veja-como-funciona', label: 'Como funciona' },
    { href: '#teste-o-painel', label: 'Teste o painel' },
    { href: '#planos', label: 'Planos' },
    { href: '#depoimentos', label: 'Depoimentos' },
  ]

  return (
    <MotionRoot>
    <div className="min-h-screen bg-white">
      <TrackVisit event="landing_view" />
      {/* Header */}
      <header className="fixed top-0 left-0 right-0 z-50 bg-white/80 backdrop-blur-md border-b border-gray-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16">
            <Link href="/" aria-label={BRAND.name}>
              <BrandLockup size={32} textClassName="text-2xl text-ink" />
            </Link>

            {/* Desktop Nav */}
            <nav className="hidden md:flex items-center gap-8">
              {navLinks.map((link) => (
                <a key={link.href} href={link.href} className="text-gray-600 hover:text-gray-900 transition-colors">
                  {link.label}
                </a>
              ))}
              <Link href="/login" className="text-gray-600 hover:text-gray-900 transition-colors">Entrar</Link>
              <Link href="/cadastro" className="btn-primary">
                {trial ? 'Começar grátis' : 'Criar minha loja'}
                <ChevronRight size={18} />
              </Link>
            </nav>

            {/* Mobile Menu Button */}
            <button
              className="md:hidden p-2 rounded-lg hover:bg-gray-100"
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              aria-label={isMenuOpen ? 'Fechar menu' : 'Abrir menu'}
            >
              {isMenuOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>
        </div>

        {/* Mobile Menu */}
        {isMenuOpen && (
          <div className="md:hidden bg-white border-t border-gray-100 animate-fade-in">
            <div className="px-4 py-4 space-y-3">
              {navLinks.map((link) => (
                <a key={link.href} href={link.href} className="block py-2 text-gray-600 hover:text-gray-900" onClick={() => setIsMenuOpen(false)}>
                  {link.label}
                </a>
              ))}
              <a href="#faq" className="block py-2 text-gray-600 hover:text-gray-900" onClick={() => setIsMenuOpen(false)}>FAQ</a>
              <Link href="/login" className="block py-2 text-gray-600 hover:text-gray-900" onClick={() => setIsMenuOpen(false)}>Entrar</Link>
              <Link href="/cadastro" className="btn-primary w-full text-center" onClick={() => setIsMenuOpen(false)}>
                {trial ? 'Começar grátis' : 'Criar minha loja'}
              </Link>
            </div>
          </div>
        )}
      </header>

      {/* Hero */}
      <section className="relative pt-28 sm:pt-32 pb-16 sm:pb-24 px-4 sm:px-6 lg:px-8 overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgb(var(--color-primary-100))_0%,transparent_55%),radial-gradient(ellipse_at_bottom_right,#FEF3C7_0%,transparent_50%)]" />
        <div className="absolute inset-0 opacity-[0.35] [background-image:radial-gradient(rgb(var(--color-primary-200))_1px,transparent_1px)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent_80%)]" aria-hidden />

        <div className="relative max-w-7xl mx-auto grid lg:grid-cols-[1.05fr_0.95fr] gap-12 lg:gap-8 items-center">
          <div className="text-center lg:text-left">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
              className="inline-flex items-center gap-2 rounded-full border border-primary-200 bg-white/80 backdrop-blur px-3.5 py-1.5 text-sm font-medium text-primary-700 shadow-sm mb-6"
            >
              <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" /><span className="relative inline-flex h-2 w-2 rounded-full bg-green-500" /></span>
              {badge ? `${badge} · ` : ''}0% de comissão nos seus pedidos
            </motion.div>

            <h1 className="font-display text-[2.9rem] leading-[0.95] sm:text-7xl lg:text-[5.4rem] font-extrabold tracking-tight text-gray-900 mb-6">
              <motion.span className="block" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.05 }}>
                Seu cliente
              </motion.span>
              <motion.span className="block" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.15 }}>
                vira{' '}
                <span className="relative inline-block text-primary-500">
                  freguês
                  <Scribble className="absolute -bottom-2 sm:-bottom-3 left-0 w-full h-3 sm:h-5 text-comanda" />
                </span>
                <span className="text-comanda">.</span>
              </motion.span>
            </h1>

            <motion.p initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.3 }}
              className="text-lg sm:text-xl text-gray-600 mb-8 max-w-xl mx-auto lg:mx-0">
              O cardápio digital que faz o marketing por você. Cupom que traz de volta, pontos de fidelidade,
              push com a sua marca e artes prontas pro Instagram: <strong className="font-semibold text-gray-900">dezenas de pequenas soluções que vendem mais</strong>,
              sem burocracia. Monte em minutos e comece hoje.
            </motion.p>

            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.42 }}
              className="flex flex-col sm:flex-row gap-3 justify-center lg:justify-start mb-7">
              <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}>
                <Link href="/cadastro" className="btn-primary w-full sm:w-auto text-lg px-8 py-4 shadow-lg shadow-primary-500/25">
                  {startLabel(offer)}
                  <ChevronRight size={20} />
                </Link>
              </motion.div>
              <a href="#veja-como-funciona" className="btn-secondary text-lg px-8 py-4">
                <PlayCircle size={20} />
                Ver como funciona
              </a>
            </motion.div>

            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6 }}
              className="flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-2 text-sm text-gray-500">
              <span className="flex items-center gap-1.5"><CheckCircle size={16} className="text-primary-500" /> {trial ? 'Sem cartão de crédito' : 'Sem fidelidade'}</span>
              <span className="flex items-center gap-1.5"><CheckCircle size={16} className="text-primary-500" /> Pronto em 10 minutos</span>
              <span className="flex items-center gap-1.5"><CheckCircle size={16} className="text-primary-500" /> Cancele quando quiser</span>
            </motion.div>
          </div>

          <div className="relative flex justify-center items-center h-[520px] sm:h-[600px]" aria-label="Exemplo do cardápio no celular">
            <motion.div className="absolute left-1/2 -translate-x-[88%] sm:-translate-x-[92%]"
              initial={{ opacity: 0, y: 60, rotate: -10 }} animate={{ opacity: 1, y: 0, rotate: -4 }} transition={{ type: 'spring', stiffness: 70, damping: 16, delay: 0.2 }}>
              <MenuScreen />
            </motion.div>
            <motion.div className="absolute left-1/2 translate-x-[-10%] sm:translate-x-[-6%] z-10"
              initial={{ opacity: 0, y: 80, rotate: 10 }} animate={{ opacity: 1, y: 0, rotate: 4 }} transition={{ type: 'spring', stiffness: 70, damping: 16, delay: 0.35 }}>
              <TrackingScreen size="sm" />
            </motion.div>

            <FloatNote delay={1} rotate={-3} className="absolute z-20 left-0 sm:left-4 top-10 sm:top-16 rounded-2xl bg-white px-3.5 py-2.5 shadow-xl shadow-gray-900/10 border border-gray-100">
              <p className="text-[11px] text-gray-500">Cupom de volta usado</p>
              <p className="font-display font-extrabold text-gray-900">Ana pediu de novo 🎉</p>
            </FloatNote>
            <FloatNote delay={1.25} rotate={3} className="absolute z-20 right-0 sm:right-2 top-1/2 rounded-2xl bg-comanda px-3.5 py-2.5 shadow-xl shadow-amber-900/10">
              <p className="font-hand text-xl leading-none text-[#14172B]">+148 fregueses</p>
              <p className="text-[11px] font-semibold text-[#14172B]/70">receberam sua oferta</p>
            </FloatNote>
            <FloatNote delay={1.5} rotate={-2} className="absolute z-20 left-2 sm:left-10 bottom-8 rounded-2xl bg-gray-900 px-3.5 py-2.5 text-white shadow-xl">
              <p className="text-[11px] text-white/60">Pix confirmado</p>
              <p className="font-bold tabular-nums">R$ 56,90 · sem comissão</p>
            </FloatNote>
          </div>
        </div>
      </section>

      {/* Micro-soluções correndo (marquee) */}
      <section className="border-y border-gray-100 bg-white py-4 overflow-hidden" aria-label="Algumas das soluções do Freguês">
        <motion.div
          className="flex w-max gap-3"
          animate={{ x: ['0%', '-50%'] }}
          transition={{ duration: 40, repeat: Infinity, ease: 'linear' }}
        >
          {[...MICRO, ...MICRO].map((m, i) => (
            <span key={i} aria-hidden={i >= MICRO.length} className="inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-gray-50 px-4 py-1.5 text-sm font-medium text-gray-700">
              <span className="h-1.5 w-1.5 rounded-full bg-primary-500" /> {m}
            </span>
          ))}
        </motion.div>
      </section>

      {/* O ciclo do freguês: marketing e venda social */}
      <section className="py-20 px-4 sm:px-6 lg:px-8 bg-gray-50">
        <div className="max-w-7xl mx-auto">
          <Reveal className="max-w-3xl mb-12">
            <p className="font-hand text-2xl text-primary-600 mb-1">não é só um cardápio</p>
            <h2 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-gray-900 mb-4">
              É o seu marketing, rodando enquanto você cozinha.
            </h2>
            <p className="text-lg text-gray-600">
              Cada pedaço do Freguês resolve uma coisinha do dia a dia: atrair quem ainda não conhece,
              fechar o pedido rápido, fazer voltar e lembrar quem sumiu. Sozinhas são pequenas. Juntas, viram venda todo dia.
            </p>
          </Reveal>
          <Stagger className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {CYCLE.map((c, i) => (
              <StaggerItem key={c.step} className="relative rounded-3xl bg-white p-6 border border-gray-100 shadow-sm">
                <div className="flex items-center justify-between mb-5">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-500 text-white">{c.icon}</span>
                  <span className="font-mono text-xs font-bold text-gray-300">0{i + 1}</span>
                </div>
                <p className="text-xs font-bold uppercase tracking-wider text-primary-600">{c.step}</p>
                <h3 className="mt-1 font-display text-xl font-extrabold text-gray-900">{c.title}</h3>
                <p className="mt-2 text-sm text-gray-600">{c.desc}</p>
                {i < CYCLE.length - 1 && <ArrowRight className="hidden lg:block absolute -right-3.5 top-1/2 w-5 h-5 text-gray-300 z-10" aria-hidden />}
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      </section>

      {/* Comece a vender em poucos minutos (3 passos) */}
      <section className="py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold text-gray-900 mb-4">
              Comece a vender em poucos minutos
            </h2>
            <p className="text-lg text-gray-600 max-w-2xl mx-auto">
              É simples, rápido e sem complicação. Em 3 passos você já está recebendo pedidos no seu painel.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-4 items-start">
            {[
              { step: '01', icon: <Sparkles className="w-6 h-6" />, title: 'Crie sua conta', description: trial ? `Cadastre seu negócio: ${daysText(offer.trialDays)} grátis, tudo liberado, sem cartão.` : 'Cadastre seu negócio e escolha o plano. Em minutos sua loja está no ar.' },
              { step: '02', icon: <ShoppingCart className="w-6 h-6" />, title: 'Monte seu cardápio', description: 'Adicione produtos, fotos, preços e categorias pelo painel intuitivo.' },
              { step: '03', icon: <MessageCircle className="w-6 h-6" />, title: 'Compartilhe seu link', description: 'Mande o link no WhatsApp e no Instagram. Os pedidos chegam no painel na hora, com aviso no seu celular.' },
            ].map((item, index, arr) => (
              <div key={index} className="flex items-center gap-4">
                <div className="text-center animate-fade-in flex-1" style={{ animationDelay: `${index * 150}ms` }}>
                  <div className="relative w-16 h-16 bg-primary-500 rounded-full flex items-center justify-center mx-auto mb-5 text-white">
                    {item.icon}
                    <span className="absolute -top-1.5 -right-1.5 bg-gray-900 text-white text-[10px] font-bold w-6 h-6 rounded-full flex items-center justify-center">{item.step}</span>
                  </div>
                  <h3 className="text-lg font-semibold text-gray-900 mb-2">{item.title}</h3>
                  <p className="text-gray-600 text-sm max-w-[220px] mx-auto">{item.description}</p>
                </div>
                {index < arr.length - 1 && (
                  <ArrowRight className="hidden md:block w-6 h-6 text-gray-300 flex-shrink-0" />
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Veja como é fácil receber pedidos (5 passos visuais, com prints reais) */}
      <section id="veja-como-funciona" className="py-20 px-4 sm:px-6 lg:px-8 bg-gray-50 overflow-hidden">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-14">
            <h2 className="text-3xl sm:text-4xl font-bold text-gray-900 mb-4">
              Veja como é fácil receber pedidos
            </h2>
            <p className="text-lg text-gray-600 max-w-2xl mx-auto">
              Do cardápio ao pedido entregue, sem cadastro, sem senha e sem baixar aplicativo.
            </p>
          </div>

          <div className="flex flex-wrap justify-center items-start gap-x-3 gap-y-10">
            {[
              { kind: 'menu' as const, label: '1. Abre o link da loja' },
              { kind: 'product' as const, label: '2. Escolhe e personaliza' },
              { kind: 'checkout' as const, label: '3. Faz o pedido em 3 toques' },
              { kind: 'tracking' as const, label: '4. Acompanha até chegar' },
              { kind: 'alert' as const, label: '5. A loja recebe com alarme' },
            ].map((step, index, arr) => (
              <div key={index} className="flex items-center gap-3">
                <div className="text-center">
                  {step.kind === 'menu' ? (
                    <MenuScreen size="sm" />
                  ) : step.kind === 'product' ? (
                    <ProductScreen size="sm" />
                  ) : step.kind === 'checkout' ? (
                    <CheckoutScreen size="sm" />
                  ) : step.kind === 'tracking' ? (
                    <TrackingScreen size="sm" />
                  ) : (
                    <div className="relative w-[170px] sm:w-[190px] h-[368px] sm:h-[412px] rounded-[2.2rem] border-[7px] border-gray-900 shadow-2xl overflow-hidden bg-gray-900">
                      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-16 h-3.5 bg-gray-900 rounded-b-xl z-10" />
                      <NewOrderMockup compact />
                    </div>
                  )}
                  <p className="mt-3 text-sm font-medium text-gray-700 max-w-[190px] mx-auto">{step.label}</p>
                </div>
                {index < arr.length - 1 && (
                  <ArrowRight className="hidden lg:block w-5 h-5 text-gray-300 flex-shrink-0" />
                )}
              </div>
            ))}
          </div>

          <p className="text-center text-sm text-gray-400 mt-2">
            Na loja, o pedido toca no painel até alguém aceitar e chega como notificação no celular, mesmo com o painel fechado.
          </p>

          <div className="text-center mt-10">
            <a
              href="/loja/pizzaria-demo"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary text-lg px-8 py-4 inline-flex"
            >
              Abrir cardápio de demonstração
              <ChevronRight size={20} />
            </a>
          </div>
        </div>
      </section>

      {/* Teste o painel (lado da loja) */}
      <section id="teste-o-painel" className="py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-12">
            <span className="inline-block text-sm font-semibold text-primary-700 bg-primary-50 rounded-full px-3 py-1 mb-4">Agora o lado da loja</span>
            <h2 className="text-3xl sm:text-4xl font-bold text-gray-900 mb-4">Teste o painel. Aqui você pode mexer em tudo.</h2>
            <p className="text-lg text-gray-600 max-w-2xl mx-auto">
              Aceite um pedido, mude um preço, marque que acabou, aplique uma promoção ou troque a cor da loja e veja o celular do cliente mudar na hora.
              É uma loja de teste só sua: nada aqui é salvo.
            </p>
          </div>
          <PanelDemo />
        </div>
      </section>

      {/* Prato em 3D e realidade aumentada */}
      <section id="prato-3d" className="relative py-20 px-4 sm:px-6 lg:px-8 bg-gray-900 text-white overflow-hidden">
        <LazyVideo src="/landing/prato-close.mp4" poster="/landing/prato-close.jpg" label="" className="absolute inset-0 w-full h-full object-cover opacity-20 blur-[2px] pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-r from-gray-900 via-gray-900/90 to-gray-900/60 pointer-events-none" />
        <div className="relative max-w-7xl mx-auto grid lg:grid-cols-2 gap-12 items-center">
          <div className="space-y-6">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-amber-300 bg-white/10 rounded-full px-3 py-1"><Box size={15} /> Novo · plano Completo</span>
            <h2 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05]">O prato aparece na mesa do cliente antes de ele pedir.</h2>
            <p className="text-lg text-gray-300 max-w-xl">
              O cliente gira o prato em 3D no cardápio e toca em <strong className="text-white">Ver na minha mesa</strong>: a câmera do celular coloca o prato em tamanho real sobre a mesa dele.
              Funciona no Android e no iPhone, pelo navegador ou pelo app da sua loja, sem instalar nada.
            </p>
            <ul className="space-y-3 text-gray-200">
              <li className="flex gap-3"><CheckCircle size={20} className="text-amber-300 flex-shrink-0 mt-0.5" /> Você faz o 3D do prato com o próprio celular, em apps gratuitos de escaneamento. O painel ensina passo a passo.</li>
              <li className="flex gap-3"><CheckCircle size={20} className="text-amber-300 flex-shrink-0 mt-0.5" /> Selo 3D no cardápio. O modelo só carrega quando o cliente toca, então o cardápio continua leve.</li>
              <li className="flex gap-3"><CheckCircle size={20} className="text-amber-300 flex-shrink-0 mt-0.5" /> Um vídeo do prato aparecendo na mesa é o tipo de post que as pessoas compartilham.</li>
            </ul>
            <p className="text-sm text-gray-400">Experimente: arraste o prato para girar. No celular, toque em <strong className="text-gray-200">Ver na minha mesa</strong> e aponte a câmera para uma mesa.</p>
          </div>
          <div className="flex flex-col sm:flex-row justify-center items-center sm:items-start gap-8">
            <figure className="text-center">
              <div className="relative w-[260px] h-[462px] max-w-full rounded-[2.4rem] border-[9px] border-black bg-black shadow-2xl overflow-hidden">
                <LazyVideo src="/landing/prato-na-mesa-ra.mp4" poster="/landing/prato-na-mesa-ra.jpg" label="Cliente vendo o prato em tamanho real sobre a mesa pela câmera do celular" className="w-full h-full object-cover" />
              </div>
              <figcaption className="mt-3 text-sm text-gray-300">Na mesa do cliente, pela câmera</figcaption>
            </figure>
            <figure className="text-center">
            <div className="relative w-[260px] h-[462px] max-w-full rounded-[2.4rem] border-[9px] border-black bg-black shadow-2xl overflow-hidden">
              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-24 h-5 bg-black rounded-b-2xl z-20" />
              <div className="h-full bg-white text-gray-900 flex flex-col text-left">
                <div className="relative h-[58%]">
                  <Lazy3D src="/landing/prato-3d.glb" alt="Marmita de filé de frango à milanesa em 3D" />
                  <span className="absolute top-8 left-3 text-[11px] font-bold rounded-full bg-gray-900 text-amber-300 px-2 py-0.5">3D</span>
                </div>
                <div className="p-4 space-y-2 flex-1">
                  <p className="font-display font-extrabold text-lg leading-tight">Filé de Frango à Milanesa</p>
                  <p className="text-sm text-gray-500">Arroz, feijão, farofa e salada de alface e tomate.</p>
                  <p className="font-bold text-primary-600">R$ 15,00</p>
                  <div className="rounded-xl bg-primary-600 text-white font-bold text-sm px-4 py-3 flex justify-between mt-3"><span>Adicionar</span><span>R$ 15,00</span></div>
                </div>
              </div>
            </div>
              <figcaption className="mt-3 text-sm text-gray-300">Gire o prato: arraste com o dedo</figcaption>
            </figure>
          </div>
        </div>
      </section>

      {/* Funcionalidades Section */}
      <section id="funcionalidades" className="py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold text-gray-900 mb-4">
              Cada detalhe pensado pra vender mais
            </h2>
            <p className="text-lg text-gray-600 max-w-2xl mx-auto">
              Sem planilha, sem manual de 50 páginas. Liga, usa e vê o resultado no caixa.
            </p>
          </div>

          <Stagger className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              {
                icon: <Smartphone className="w-6 h-6" />,
                title: 'Cardápio Digital',
                description: 'Cardápio online profissional com fotos, descrições, preços e variações. Atualize em tempo real.',
                color: 'bg-green-100 text-green-600'
              },
              {
                icon: <ShoppingCart className="w-6 h-6" />,
                title: 'Pedidos direto no painel',
                description: 'O pedido chega na hora com campainha e notificação no seu celular. O cliente acompanha cada etapa por notificação do app da sua loja.',
                color: 'bg-blue-100 text-blue-600'
              },
              {
                icon: <Bike className="w-6 h-6" />,
                title: 'Entrega ou retirada',
                description: 'O cliente escolhe como quer receber, com endereço estruturado quando for entrega. Você decide quais opções oferece.',
                color: 'bg-cyan-100 text-cyan-600'
              },
              {
                icon: <Sparkles className="w-6 h-6" />,
                title: 'Painel sob medida',
                description: 'Um quiz rápido no cadastro ajusta o painel pro seu negócio: com preparo, produto pronto ou os dois.',
                color: 'bg-amber-100 text-amber-600'
              },
              {
                icon: <Box className="w-6 h-6" />,
                title: "Prato em 3D e na mesa",
                description: "O cliente gira o prato em 3D e vê em tamanho real sobre a mesa dele pela câmera do celular (realidade aumentada).",
                color: "bg-gray-900 text-amber-300",
                completo: true,
              },
              {
                icon: <CalendarDays className="w-6 h-6" />,
                title: "Cardápio do dia",
                description: "Marque o que acabou hoje (o prato inteiro ou só uma carne, um acompanhamento) e em quais dias da semana cada prato sai. Volta sozinho no dia seguinte.",
                color: "bg-orange-100 text-orange-700",
              },
              {
                icon: <BadgePercent className="w-6 h-6" />,
                title: "Sugestões de promoções",
                description: "Toda semana o Freguês sugere ofertas, combos e cupons com a conta do lucro, inclusive para Dia das Mães, Namorados, Pais, Black Friday e Natal. Um toque aplica no cardápio.",
                color: "bg-green-100 text-green-700",
              },
              {
                icon: <GalleryHorizontalEnd className="w-6 h-6" />,
                title: "Banners no cardápio",
                description: "Carrossel no topo do cardápio com os mais pedidos, os cupons e os seus banners, com link para o prato, o combo ou o cupom.",
                color: "bg-blue-100 text-blue-700",
              },
              {
                icon: <Pizza className="w-6 h-6" />,
                title: "Pizzas por tamanho e sabor",
                description: "Tamanhos, até 4 sabores (meio a meio) e adicionais, com o preço calculado sozinho.",
                color: "bg-red-100 text-red-600",
              },
              {
                icon: <MapPin className="w-6 h-6" />,
                title: "Taxa por bairro",
                description: "Cadastre os bairros com a taxa de cada um e, se quiser, entrega grátis acima de um valor. O carrinho mostra quanto falta.",
                color: "bg-cyan-100 text-cyan-700",
              },
              {
                icon: <Printer className="w-6 h-6" />,
                title: "Impressão de comandas",
                description: "Comanda para térmica de 58 ou 80 mm, impressão automática a cada pedido e um guia de configuração no painel.",
                color: "bg-slate-100 text-slate-700",
              },
              {
                icon: <Bell className="w-6 h-6" />,
                title: "Notificações para clientes",
                description: "Mande ofertas para quem instalou o app da sua loja, avise quando a loja abrir e parabenize os aniversariantes.",
                color: "bg-amber-100 text-amber-700",
              },
              {
                icon: <Megaphone className="w-6 h-6" />,
                title: "Divulgar minha loja",
                description: "Artes prontas para story e feed, postagens com o que acontece na loja, QR code e link para compartilhar.",
                color: "bg-pink-100 text-pink-700",
              },
              {
                icon: <DollarSign className="w-6 h-6" />,
                title: "Financeiro",
                description: "Entradas, saídas e o resultado do mês, com as vendas lançadas sozinhas quando você aceita o pedido.",
                color: "bg-emerald-100 text-emerald-700",
              },
              {
                icon: <Globe className="w-6 h-6" />,
                title: "Domínio próprio",
                description: "Use o endereço da sua marca (ex.: pedido.sualoja.com.br) e tire o selo da plataforma do cardápio.",
                color: "bg-indigo-100 text-indigo-700",
                completo: true,
              },
              {
                icon: <Layers className="w-6 h-6" />,
                title: 'Combos de Produtos',
                description: 'Monte kits com produtos do seu catálogo por um preço fixo — serve pra qualquer tipo de negócio, não só comida.',
                color: 'bg-cyan-100 text-cyan-700'
              },
              {
                icon: <Package className="w-6 h-6" />,
                title: 'Controle de Estoque',
                description: 'Gerencie estoque em tempo real. Baixa automática ao confirmar pedidos.',
                color: 'bg-purple-100 text-purple-600',
                completo: true,
              },
              {
                icon: <LineChart className="w-6 h-6" />,
                title: 'Relatórios e Insights',
                description: 'Faturamento por período, ticket médio, mais vendidos e horário de pico — com produtos mais vendidos por dia da semana e por horário.',
                color: 'bg-orange-100 text-orange-600',
                completo: true,
              },
              {
                icon: <Store className="w-6 h-6" />,
                title: 'Balcão / PDV',
                description: 'Venda presencial rápida com busca de produtos e baixa de estoque automática.',
                color: 'bg-pink-100 text-pink-600',
                completo: true,
              },
              {
                icon: <Palette className="w-6 h-6" />,
                title: 'Cor de marca própria',
                description: 'Escolha a cor do seu cardápio — botões e destaques seguem a identidade da sua loja.',
                color: 'bg-rose-100 text-rose-600'
              },
              {
                icon: <ClipboardList className="w-6 h-6" />,
                title: 'Histórico sem cadastro',
                description: 'Seu cliente consulta os próprios pedidos anteriores só com o telefone, sem precisar criar conta.',
                color: 'bg-indigo-100 text-indigo-600'
              },
              {
                icon: <Smartphone className="w-6 h-6" />,
                title: 'PWA Instalável',
                description: 'Seu cardápio funciona como app no celular do cliente. Instalação em um clique.',
                color: 'bg-teal-100 text-teal-600'
              },
              {
                icon: <Gift className="w-6 h-6" />,
                title: 'Programa de Fidelidade',
                description: 'Cliente ganha pontos a cada compra e troca por desconto ou frete grátis. Você define a regra.',
                color: 'bg-lime-100 text-lime-600',
                completo: true,
              },
              {
                icon: <Tag className="w-6 h-6" />,
                title: 'Cupons de Desconto',
                description: 'Crie cupons por código, com validade e limite de uso por cliente — sem depender de planilha.',
                color: 'bg-fuchsia-100 text-fuchsia-600',
                completo: true,
              },
              {
                icon: <Zap className="w-6 h-6" />,
                title: 'Pix Automático',
                description: 'Cliente paga na hora e o pedido é confirmado sozinho — sem precisar checar comprovante.',
                color: 'bg-emerald-100 text-emerald-600',
                completo: true,
              },
              {
                icon: <Instagram className="w-6 h-6" />,
                title: 'Perfil Completo da Loja',
                description: 'Endereço, horário de funcionamento, WhatsApp e Instagram, tudo num só lugar pro cliente ver.',
                color: 'bg-violet-100 text-violet-600'
              },
              {
                icon: <QrCode className="w-6 h-6" />,
                title: 'Cardápio de Mesa com QR Code',
                description: 'Cada mesa tem um QR Code. O cliente escaneia, pede pelo celular e tudo fica na comanda até você fechar a conta pelo painel.',
                color: 'bg-sky-100 text-sky-600',
                completo: true,
              },
              {
                icon: <RotateCcw className="w-6 h-6" />,
                title: 'Recuperação de Carrinho',
                description: 'Veja quem chegou a informar o telefone mas não confirmou o pedido, e lembre o cliente com uma notificação no celular dele.',
                color: 'bg-yellow-100 text-yellow-700'
              },
              {
                icon: <UserX className="w-6 h-6" />,
                title: 'Clientes Inativos',
                description: 'Lista de clientes que já compraram mas sumiram há um tempo (configurável), com um clique pra chamar de volta.',
                color: 'bg-red-100 text-red-600'
              }
            ].map((feature, index) => (
              <StaggerItem key={index} className="card relative h-full hover:shadow-lg transition-shadow">
                {feature.completo && (
                  <span className="absolute top-4 right-4 text-[10px] font-semibold bg-primary-100 text-primary-700 px-2 py-0.5 rounded-full">
                    Completo
                  </span>
                )}
                <div className={`w-12 h-12 rounded-lg ${feature.color} flex items-center justify-center mb-4`}>
                  {feature.icon}
                </div>
                <h3 className="text-lg font-semibold text-gray-900 mb-2 pr-16">{feature.title}</h3>
                <p className="text-gray-600">{feature.description}</p>
              </StaggerItem>
            ))}
          </Stagger>
          <p className="text-center text-sm text-gray-400 mt-8">
            Recursos marcados <span className="text-primary-600 font-medium">Completo</span> fazem parte do plano Completo — os demais já vêm no Essencial.
          </p>
        </div>
      </section>

      {/* Feito para quem vende todos os dias */}
      <section id="para-quem" className="py-20 px-4 sm:px-6 lg:px-8 bg-gray-50">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-14">
            <h2 className="text-3xl sm:text-4xl font-bold text-gray-900 mb-4">
              Feito para quem vende todos os dias
            </h2>
            <p className="text-lg text-gray-600 max-w-2xl mx-auto">
              Serve para qualquer tipo de negócio — de comida a produto pronto. No cadastro, um quiz ajusta o painel pro seu jeito de vender.
            </p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            {CATEGORIES.map((cat, index) => (
              <div
                key={index}
                className="bg-white rounded-xl p-6 text-center shadow-sm border border-gray-100 hover:shadow-md hover:-translate-y-0.5 transition-all animate-fade-in"
                style={{ animationDelay: `${index * 80}ms` }}
              >
                <div className="w-14 h-14 bg-primary-50 rounded-full flex items-center justify-center mx-auto mb-4 text-primary-500">
                  {cat.icon}
                </div>
                <h3 className="font-semibold text-gray-900 text-sm">{cat.title}</h3>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Quem usa, vende com mais praticidade (depoimentos reais) */}
      <section id="depoimentos" className="py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 mb-16">
            <div className="text-center">
              <p className="font-display text-5xl font-extrabold text-primary-500 mb-1"><CountUp to={53} /></p>
              <p className="text-gray-600">lojas ativas usando o {BRAND.name}</p>
            </div>
            <div className="text-center">
              <p className="font-display text-5xl font-extrabold text-primary-500 mb-1"><CountUp to={1500} prefix="+" /></p>
              <p className="text-gray-600">pedidos processados pela plataforma</p>
            </div>
            <div className="text-center">
              <p className="font-display text-5xl font-extrabold text-primary-500 mb-1">0%</p>
              <p className="text-gray-600">de comissão nos pedidos pelo seu link</p>
            </div>
          </div>

          <div className="text-center mb-12">
            <h2 className="text-3xl sm:text-4xl font-bold text-gray-900 mb-4">
              Quem usa, vende com mais praticidade
            </h2>
            <p className="text-lg text-gray-600 max-w-2xl mx-auto">
              Depoimentos reais de quem já colocou o cardápio digital pra rodar.
            </p>
          </div>

          <Stagger className="grid md:grid-cols-2 lg:grid-cols-4 gap-6">
            {TESTIMONIALS.map((item, index) => (
              <StaggerItem key={index} className="card flex flex-col h-full">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-full bg-primary-100 flex items-center justify-center flex-shrink-0">
                    <span className="text-primary-700 font-semibold text-sm">{item.name.charAt(0)}</span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{item.name}</p>
                    <p className="text-xs text-gray-500 truncate">{item.role}</p>
                  </div>
                </div>
                <h3 className="font-semibold text-gray-900 mb-2 text-sm">{item.title}</h3>
                <p className="text-gray-600 text-sm flex-1">{item.quote}</p>
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      </section>

      {/* Integrações Section */}
      <section className="py-14 px-4 sm:px-6 lg:px-8">
        <div className="max-w-4xl mx-auto text-center">
          <p className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-6">Já integrado com</p>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-full px-5 py-2.5 shadow-sm">
              <Smartphone size={20} className="text-primary-500" />
              <span className="font-medium text-gray-700">App da loja (PWA)</span>
            </div>
            <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-full px-5 py-2.5 shadow-sm">
              <Wallet size={20} className="text-blue-500" />
              <span className="font-medium text-gray-700">Mercado Pago</span>
            </div>
          </div>
          <p className="text-sm text-gray-400 mt-4">
            App da loja e notificações vêm em todos os planos. Pix automático faz parte do plano Completo, com tarifa de
            R$ 1 por pedido pago (além da taxa do próprio Mercado Pago).
          </p>
        </div>
      </section>

      {/* Planos (com o teste grátis, quando estiver ligado) */}
      <section id="planos" className="py-20 px-4 sm:px-6 lg:px-8 bg-gray-50">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-14">
            <h2 className="text-3xl sm:text-4xl font-bold text-gray-900 mb-4">
              {trial ? <>Comece grátis <span className="text-primary-500">por {daysText(offer.trialDays)}</span></> : <>Escolha o plano <span className="text-primary-500">do seu negócio</span></>}
            </h2>
            <p className="text-lg text-gray-600 max-w-2xl mx-auto">
              {trial ? `Nos ${daysText(offer.trialDays)} de teste, tudo dos dois planos vem liberado. Depois, escolha o que faz sentido para o seu negócio. ` : discountText(offer) ? `Quem entra agora tem ${discountText(offer)}. ` : ''}Sem comissão sobre as suas vendas em nenhum dos dois (o Pix automático opcional cobra R$ 1 por pedido pago).
            </p>
          </div>

          <div className="grid md:grid-cols-[0.9fr_1.1fr] gap-6 items-center">
            {/* Essencial */}
            <Reveal className="order-2 md:order-1">
              <div className="card relative overflow-hidden">
                <h3 className="font-semibold text-gray-900 text-lg mb-1">Essencial</h3>
                <p className="text-sm text-gray-500 mb-4">Pra colocar o cardápio no ar e vender direto, sem comissão.</p>
                <p className="mb-6">
                  <span className="text-4xl font-bold text-gray-900">R$ 49,90</span>
                  <span className="text-gray-500">/mês</span>
                  <span className="block text-sm text-green-700 font-medium mt-1">ou {brl(49.9 * ANNUAL_MONTHS_PAID)} por ano no Pix (2 meses grátis)</span>
                </p>
                <div className="space-y-2.5 mb-8 text-left">
                  {ESSENCIAL_FEATURES.map((feature) => (
                    <div key={feature} className="flex items-center gap-2">
                      <CheckCircle size={16} className="text-primary-500 flex-shrink-0" />
                      <span className="text-gray-700 text-sm">{feature}</span>
                    </div>
                  ))}
                </div>
                <Link href="/cadastro" className="btn-secondary w-full justify-center">
                  {startLabel(offer)}
                </Link>
                <p className="mt-3 text-center text-xs text-gray-500">Mudou de ideia? Faça upgrade quando quiser e pague só a diferença.</p>
              </div>
            </Reveal>

            {/* Completo: o destaque */}
            <Reveal delay={0.1} className="order-1 md:order-2">
              <motion.div
                whileHover={{ y: -6 }}
                transition={{ type: 'spring', stiffness: 260, damping: 20 }}
                className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-600 via-primary-700 to-[#14172B] p-7 sm:p-9 text-white shadow-2xl shadow-primary-700/30"
              >
                <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-comanda/25 blur-3xl" aria-hidden />
                <div className="absolute -left-10 bottom-0 h-40 w-40 rounded-full bg-primary-400/30 blur-3xl" aria-hidden />
                <div className="relative">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <h3 className="font-display text-2xl font-extrabold flex items-center gap-2"><Layers size={22} className="text-comanda" /> Completo</h3>
                    <span className="inline-flex items-center gap-1 rounded-full bg-comanda px-3 py-1 text-xs font-extrabold text-[#14172B]">
                      <Sparkles size={12} /> O que mais vende
                    </span>
                  </div>
                  <p className="text-white/80 mb-5">Tudo do Essencial + as ferramentas que fazem o cliente voltar: fidelidade, cupons, Pix automático, promoções sugeridas, mesa com QR e relatórios.</p>
                  <p className="mb-1">
                    <span className="font-display text-6xl font-extrabold tracking-tight">{`R$ ${COMPLETO_MONTHLY_PRICE.toFixed(0)}`}</span>
                    <span className="text-white/70">/mês</span>
                  </p>
                  <p className="text-sm text-comanda font-semibold mb-1">Menos de R$ 3,25 por dia. Um pedido a mais por semana já paga.</p>
                  <p className="text-xs text-white/60 mb-6">ou {brl(COMPLETO_MONTHLY_PRICE * ANNUAL_MONTHS_PAID)} por ano no Pix (2 meses grátis)</p>
                  <div className="grid sm:grid-cols-2 gap-x-4 gap-y-2 mb-8 text-left">
                    {COMPLETO_FEATURES.map((feature) => (
                      <div key={feature} className="flex items-start gap-2">
                        <CheckCircle size={16} className="text-comanda flex-shrink-0 mt-0.5" />
                        <span className="text-white/90 text-sm">{feature}</span>
                      </div>
                    ))}
                  </div>
                  <motion.div whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}>
                    <Link href="/cadastro" className="flex w-full items-center justify-center gap-2 rounded-xl bg-comanda px-6 py-4 text-lg font-extrabold text-[#14172B] shadow-lg hover:bg-comanda/90 transition-colors">
                      Quero vender mais
                      <ChevronRight size={20} />
                    </Link>
                  </motion.div>
                </div>
              </motion.div>
            </Reveal>
          </div>

          <p className="text-center text-sm text-gray-400 mt-8">
            {offerFinePrint(offer)}
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl sm:text-4xl font-bold text-gray-900 mb-4">Perguntas frequentes</h2>
          </div>
          <div className="space-y-3">
            {faqItems.map((item, index) => {
              const isOpen = openFaqIndex === index
              return (
                <div key={index} className="border border-gray-200 rounded-xl overflow-hidden bg-white">
                  <button
                    type="button"
                    onClick={() => setOpenFaqIndex(isOpen ? null : index)}
                    className="w-full flex items-center justify-between gap-4 text-left px-4 py-3"
                    aria-expanded={isOpen}
                  >
                    <span className="font-medium text-gray-900 text-sm">{item.question}</span>
                    <ChevronDown
                      size={18}
                      className={`flex-shrink-0 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-4 pb-3 text-gray-600 text-sm animate-fade-in">
                      {item.answer}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* CTA final */}
      <section className="px-4 sm:px-6 lg:px-8 py-14">
        <div className="max-w-6xl mx-auto bg-gradient-to-r from-primary-600 to-primary-800 rounded-3xl px-8 py-12 sm:px-14 flex flex-col sm:flex-row items-center justify-between gap-8 relative overflow-hidden">
          <div className="absolute -right-10 -top-10 w-40 h-40 bg-white/10 rounded-full blur-2xl" />
          <div className="flex items-center gap-5 relative">
            <div className="w-14 h-14 bg-white/15 rounded-2xl flex items-center justify-center flex-shrink-0">
              <MessageCircle size={28} className="text-white" />
            </div>
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold text-white mb-1">
                Bora transformar cliente em freguês?
              </h2>
              <p className="text-primary-100">{trial ? 'Seu cardápio no ar em 10 minutos, com teste grátis. Sem burocracia.' : 'Seu cardápio no ar em 10 minutos. Sem burocracia, sem comissão.'}</p>
            </div>
          </div>
          <Link href="/cadastro" className="bg-comanda text-[#14172B] hover:bg-comanda/90 font-extrabold px-8 py-4 rounded-xl inline-flex items-center gap-2 transition-colors flex-shrink-0 relative">
            {startLabel(offer)}
            <ChevronRight size={20} />
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-gray-900 text-gray-400 py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="grid md:grid-cols-3 gap-8 mb-8">
            <div>
              <div className="mb-4">
                <BrandLockup size={32} textClassName="text-2xl text-white" />
              </div>
              <p className="text-sm">{BRAND.tagline} Cardápio digital, pedido direto e fidelidade.</p>
            </div>
            <div>
              <h4 className="text-white font-semibold mb-4">Produto</h4>
              <ul className="space-y-2 text-sm">
                <li><a href="#funcionalidades" className="hover:text-white transition-colors">Recursos</a></li>
                <li><a href="#veja-como-funciona" className="hover:text-white transition-colors">Como funciona</a></li>
                <li><a href="#planos" className="hover:text-white transition-colors">Planos</a></li>
                <li><a href="#faq" className="hover:text-white transition-colors">FAQ</a></li>
              </ul>
            </div>
            <div>
              <h4 className="text-white font-semibold mb-4">Suporte</h4>
              <ul className="space-y-2 text-sm">
                <li><Link href="/login" className="hover:text-white transition-colors">Acessar painel</Link></li>
                <li><Link href="/cadastro" className="hover:text-white transition-colors">Criar conta</Link></li>
              </ul>
            </div>
          </div>
          <div className="border-t border-gray-800 pt-8 text-sm flex flex-col sm:flex-row items-center justify-between gap-4">
            <p>&copy; {new Date().getFullYear()} {BRAND.name}, um produto GL Digital. Todos os direitos reservados.</p>
            <div className="flex gap-4">
              <Link href="/termos" className="hover:text-white transition-colors">Termos de Uso</Link>
              <Link href="/privacidade" className="hover:text-white transition-colors">Privacidade</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
    </MotionRoot>
  )
}
