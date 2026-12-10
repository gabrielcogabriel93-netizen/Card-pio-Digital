import { describe, it, expect } from 'vitest'
import { typingSlug, finalSlug, localSlugStatus, slugStatusMessage, isValidEmail, isValidPhone } from './accountForm'

describe('accountForm', () => {
  it('limpa o link enquanto digita', () => {
    expect(typingSlug('Pizzaria do Zé')).toBe('pizzaria-do-ze')
    expect(typingSlug('Açaí  & Cia!')).toBe('acai-cia')
    expect(typingSlug('lanche-')).toBe('lanche-')
    expect(finalSlug('-lanche-')).toBe('lanche')
    expect(typingSlug('a'.repeat(60))).toHaveLength(40)
  })
  it('checagem local do link', () => {
    expect(localSlugStatus('ab')).toBe('curto')
    expect(localSlugStatus('pizza-boa')).toBeNull()
    expect(localSlugStatus('pizza--boa')).toBe('invalido')
    expect(slugStatusMessage('em_uso')).toMatch(/outra loja/)
  })
  it('e-mail e telefone', () => {
    expect(isValidEmail('dono@loja.com.br')).toBe(true)
    expect(isValidEmail('dono@loja')).toBe(false)
    expect(isValidPhone('(11) 99999-8888')).toBe(true)
    expect(isValidPhone('99999-8888')).toBe(false)
  })
})
