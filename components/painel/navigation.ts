// Mapa de navegação do painel num lugar só: menu lateral (computador),
// menu inferior e tela "Mais" (celular) e o título da barra superior.
import {
  House,
  Package,
  ListOrdered,
  ShoppingCart,
  DollarSign,
  Settings,
  Store,
  Tag,
  Sparkles,
  BookOpen,
  MapPin,
  TrendingUp,
  Bell,
  Pizza,
  Gift,
  Table2,
  Layers,
  Megaphone,
  LifeBuoy,
  Printer,
  Bike,
  Wallet,
  Box,
  CalendarDays,
  BadgePercent,
  GalleryHorizontalEnd,
  UserRound,
  type LucideIcon,
} from 'lucide-react'

// requiresCompleto: o item continua sempre visível (nunca esconder sem
// explicação); só ganha o selo "Completo" quando a loja não tem acesso.
// O bloqueio de verdade acontece dentro de cada página (FeatureGate).
export type NavItem = {
  name: string
  short?: string
  description?: string
  href: string
  icon: LucideIcon
  requiresCompleto?: boolean
}

export const navigationGroups: { title: string | null; items: NavItem[] }[] = [
  {
    title: null,
    items: [
      { name: 'Início', href: '/painel', icon: House, description: 'Resumo do dia' },
      { name: 'Pedidos', href: '/painel/pedidos', icon: ShoppingCart, description: 'Aceitar e acompanhar' },
    ],
  },
  {
    title: 'Vendas',
    items: [
      { name: 'Balcão / PDV', short: 'Balcão', href: '/painel/balcao', icon: Store, requiresCompleto: true, description: 'Venda no balcão e telefone' },
      { name: 'Caixa', href: '/painel/caixa', icon: Wallet, description: 'Abrir, sangria e fechar' },
      { name: 'Mesas', href: '/painel/mesas', icon: Table2, requiresCompleto: true, description: 'QR code por mesa' },
      { name: 'Motoboys', href: '/painel/motoboys', icon: Bike, description: 'Entregas e acertos' },
    ],
  },
  {
    title: 'Cardápio',
    items: [
      { name: 'Produtos', href: '/painel/produtos', icon: Package, description: 'Itens, preços e estoque' },
      { name: 'Categorias', href: '/painel/categorias', icon: ListOrdered, description: 'Organize o cardápio' },
      { name: 'Cardápio do dia', href: '/painel/cardapio-do-dia', icon: CalendarDays, description: 'Pratos de hoje' },
      { name: 'Pizzas', href: '/painel/pizzas', icon: Pizza, description: 'Tamanhos e sabores' },
      { name: 'Combos', href: '/painel/combos', icon: Layers, description: 'Kits com preço especial' },
      { name: 'Pratos em 3D', href: '/painel/pratos-3d', icon: Box, description: 'Prato em 3D no cardápio' },
      { name: 'Bairros e entrega', short: 'Entrega', href: '/painel/bairros', icon: MapPin, description: 'Taxas por bairro' },
    ],
  },
  {
    title: 'Clientes e divulgação',
    items: [
      { name: 'Divulgar minha loja', short: 'Divulgar', href: '/painel/divulgar', icon: Megaphone, description: 'Link, QR e artes' },
      { name: 'Sugestões de promoções', short: 'Promoções', href: '/painel/promocoes', icon: BadgePercent, description: 'Ideias para vender mais' },
      { name: 'Banners do cardápio', short: 'Banners', href: '/painel/banners', icon: GalleryHorizontalEnd, description: 'Destaques no topo' },
      { name: 'Fidelidade', href: '/painel/fidelidade', icon: Gift, requiresCompleto: true, description: 'Cartão de selos' },
      { name: 'Cupons', href: '/painel/cupons', icon: Tag, requiresCompleto: true, description: 'Descontos com código' },
      { name: 'Notificações', href: '/painel/notificacoes', icon: Bell, description: 'Avisos para clientes' },
    ],
  },
  {
    title: 'Gestão',
    items: [
      { name: 'Financeiro', href: '/painel/financeiro', icon: DollarSign, description: 'Entradas e saídas' },
      { name: 'Relatórios', href: '/painel/relatorios', icon: TrendingUp, requiresCompleto: true, description: 'Vendas e mais vendidos' },
    ],
  },
  {
    title: 'Conta',
    items: [
      { name: 'Configurações da loja', short: 'Configurações', href: '/painel/configuracoes', icon: Settings, description: 'Horários, entrega e Pix' },
      { name: 'Minha conta', short: 'Conta', href: '/painel/conta', icon: UserRound, description: 'Link, e-mail, telefone e tema' },
      { name: 'Impressora', href: '/painel/impressora', icon: Printer, description: 'Impressão de comandas' },
      { name: 'Planos', href: '/painel/planos', icon: Sparkles, description: 'Assinatura e pagamento' },
      { name: 'Tutorial', href: '/painel/tutorial', icon: BookOpen, description: 'Passo a passo' },
      { name: 'Ajuda', href: '/painel/ajuda', icon: LifeBuoy, description: 'Fale com a gente' },
    ],
  },
]

export const allNavItems: NavItem[] = navigationGroups.flatMap((g) => g.items)

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || (href !== '/painel' && pathname.startsWith(href + '/')) || (href !== '/painel' && pathname === href)
}

export function currentNavItem(pathname: string): NavItem | undefined {
  // O mais específico vence (ex.: /painel/pedidos antes de /painel).
  return [...allNavItems].sort((a, b) => b.href.length - a.href.length).find((i) => isActivePath(pathname, i.href))
}

const byHref = (href: string) => allNavItems.find((i) => i.href === href)!

// Menu inferior do celular: as 4 tarefas mais frequentes + "Mais".
// Sem o plano Completo, o Balcão (bloqueado) dá lugar ao Caixa.
export function bottomNavItems(hasCompletoAccess: boolean): NavItem[] {
  return [
    byHref('/painel'),
    byHref('/painel/pedidos'),
    hasCompletoAccess ? byHref('/painel/balcao') : byHref('/painel/caixa'),
    byHref('/painel/produtos'),
  ]
}
