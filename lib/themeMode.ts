// Tema do app (Claro / Escuro / Automático). A escolha fica salva no
// aparelho (localStorage) e vale para as áreas de gestão: painel, admin,
// divulgador e telas de login/cadastro. O cardápio público e a landing
// continuam sempre claros, com a cor de cada loja.
export type ThemeMode = 'light' | 'dark' | 'system'
export const THEME_STORAGE_KEY = 'fregues-theme'

const THEMED_PREFIXES = [
  '/painel',
  '/admin',
  '/divulgador',
  '/login',
  '/cadastro',
  '/onboarding',
  '/completar-cadastro',
  '/redefinir-senha',
]

export function isThemedPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false
  return THEMED_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))
}

export function parseThemeMode(v: unknown): ThemeMode {
  return v === 'light' || v === 'dark' ? v : 'system'
}

export function resolveDark(mode: ThemeMode, systemDark: boolean, themedPath: boolean): boolean {
  if (!themedPath) return false
  return mode === 'dark' || (mode === 'system' && systemDark)
}

// Roda no <head> antes da primeira pintura (sem "piscar" branco).
export const THEME_INIT_SCRIPT = `(function(){try{var p=location.pathname;var t=${JSON.stringify(THEMED_PREFIXES)}.some(function(x){return p===x||p.indexOf(x+'/')===0});if(!t)return;var m=localStorage.getItem('${THEME_STORAGE_KEY}');var d=m==='dark'||(m!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.classList.add('dark')}catch(e){}})()`
