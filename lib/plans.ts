// Preço do plano Completo -- constante simples de ajustar (diferente
// do Essencial, que continua vindo de platform_settings.monthly_price,
// editável pelo admin em /admin). Trocar aqui não precisa de migração
// nem mexe no banco, só um novo deploy do app.
export const COMPLETO_MONTHLY_PRICE = 97.0

// Plano anual no Pix: 12 meses pelo preço de 10 (migration 067).
export const ANNUAL_MONTHS_PAID = 10

export type PlanTier = 'essencial' | 'completo'

export const ESSENCIAL_FEATURES = [
  'Cardápio digital ilimitado',
  'Pedidos direto no painel, com alarme',
  'App da loja e notificações para os clientes',
  'Entrega e retirada',
  'Perfil completo da loja',
  'Link personalizado',
  'PWA instalável',
  'Combos de produtos',
  'Cardápio do dia e pizzas por sabor',
  'Sugestões de promoções e banners',
  'Taxa por bairro e impressão de comandas',
  'Motoboys com link de entrega e editar pedido',
]

export const COMPLETO_FEATURES = [
  ...ESSENCIAL_FEATURES,
  'Controle de estoque',
  'Balcão / PDV e pedido por telefone com entrega',
  'Caixa com abertura, sangria e fechamento',
  'Programa de fidelidade',
  'Cupons de desconto',
  'Pix automático',
  'Cardápio de mesa com QR Code',
  'Relatórios financeiros',
  'Prato em 3D e na mesa do cliente',
  'Domínio próprio',
]
