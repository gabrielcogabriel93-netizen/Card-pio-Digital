// Regras de formulário da tela "Minha conta" (link da loja e titular).
// O banco valida de novo (migration 068); aqui é só a ajuda ao digitar.

/** Enquanto digita: minúsculas, sem acento, espaço vira hífen. */
export function typingSlug(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 40)
}

/** Ao salvar: tira hífens das pontas. */
export function finalSlug(value: string): string {
  return typingSlug(value).replace(/^-+|-+$/g, '')
}

export type SlugStatus = 'ok' | 'curto' | 'longo' | 'invalido' | 'reservado' | 'em_uso'

export function slugStatusMessage(status: SlugStatus | string): string {
  switch (status) {
    case 'ok':
      return 'Disponível'
    case 'curto':
      return 'Use pelo menos 3 letras ou números.'
    case 'longo':
      return 'Use no máximo 40 caracteres.'
    case 'invalido':
      return 'Só letras minúsculas, números e hífen.'
    case 'reservado':
      return 'Esse nome é reservado pelo sistema.'
    case 'em_uso':
      return 'Já é de outra loja. Tente uma variação.'
    default:
      return ''
  }
}

/** Checagem local (sem consultar o banco) para responder na hora. */
export function localSlugStatus(slug: string): SlugStatus | null {
  if (slug.length < 3) return 'curto'
  if (slug.length > 40) return 'longo'
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return 'invalido'
  return null
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())
}

/** Telefone brasileiro com DDD: 10 ou 11 dígitos. */
export function isValidPhone(phone: string): boolean {
  const d = phone.replace(/\D/g, '')
  return d.length === 10 || d.length === 11
}
