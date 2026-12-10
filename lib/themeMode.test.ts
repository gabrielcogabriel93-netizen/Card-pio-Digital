import { describe, it, expect } from 'vitest'
import { isThemedPath, parseThemeMode, resolveDark } from './themeMode'

describe('themeMode', () => {
  it('só as áreas de gestão seguem o tema', () => {
    expect(isThemedPath('/painel')).toBe(true)
    expect(isThemedPath('/painel/pedidos')).toBe(true)
    expect(isThemedPath('/admin')).toBe(true)
    expect(isThemedPath('/login')).toBe(true)
    expect(isThemedPath('/')).toBe(false)
    expect(isThemedPath('/loja/pizzaria')).toBe(false)
    expect(isThemedPath('/pedido/123')).toBe(false)
    expect(isThemedPath('/painelx')).toBe(false)
  })
  it('valor salvo inválido vira automático', () => {
    expect(parseThemeMode('dark')).toBe('dark')
    expect(parseThemeMode('light')).toBe('light')
    expect(parseThemeMode(null)).toBe('system')
    expect(parseThemeMode('azul')).toBe('system')
  })
  it('automático segue o sistema; cardápio nunca fica escuro', () => {
    expect(resolveDark('system', true, true)).toBe(true)
    expect(resolveDark('system', false, true)).toBe(false)
    expect(resolveDark('dark', false, true)).toBe(true)
    expect(resolveDark('light', true, true)).toBe(false)
    expect(resolveDark('dark', true, false)).toBe(false)
  })
})
