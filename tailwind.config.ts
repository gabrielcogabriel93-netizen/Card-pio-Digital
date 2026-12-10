import type { Config } from 'tailwindcss'
import plugin from 'tailwindcss/plugin'
import twColors from 'tailwindcss/colors'

// ---------------------------------------------------------------------
// Design system Freguês: tokens de cor com tema claro e escuro.
//
// Toda paleta usada no app (gray, red, amber...) vira variável CSS. No
// tema claro os valores são os de sempre; no escuro (classe `dark` no
// <html>, ver components/ThemeProvider.tsx) os tons claros viram fundos
// escuros levemente tingidos e os tons escuros viram texto claro. Assim
// as ~60 telas que já usam `bg-gray-50`, `text-gray-900`, `bg-amber-50`
// ganham o tema escuro sem reescrever classe por classe.
//
// `bg-white` vira a "superfície" (cartões, menus, modais): branca no
// claro, azul-marinho no escuro. `text-white` continua branco.
// ---------------------------------------------------------------------

type RGB = [number, number, number]
const hex = (h: string): RGB => {
  const v = h.replace('#', '')
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)) as RGB
}
const mix = (a: RGB, b: RGB, t: number): RGB => a.map((x, i) => Math.round(x * t + b[i] * (1 - t))) as RGB
const css = (c: RGB) => c.join(' ')
const lum = (c: RGB) => {
  const f = (x: number) => {
    const s = x / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])
}
const contrast = (a: RGB, b: RGB) => {
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (l1 + 0.05) / (l2 + 0.05)
}

// Marca (logo oficial): azul #2440E1, amarelo #FCDB36, nanquim #14172B.
const BRAND_BLUE = '#2440E1'
const SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'] as const

// Fundo do tema escuro: azul-marinho quase preto (nunca preto puro).
const DARK_BG: RGB = [9, 12, 30]
const DARK_SURFACE: RGB = [17, 22, 48]

// Neutros levemente azulados (conversam com o azul da marca).
const GRAY_LIGHT: Record<string, RGB> = {
  50: [245, 246, 250], 100: [236, 238, 244], 200: [226, 229, 237], 300: [205, 210, 222],
  400: [150, 157, 176], 500: [104, 111, 133], 600: [78, 85, 106], 700: [55, 62, 84],
  800: [34, 40, 61], 900: [20, 23, 43], 950: [11, 14, 28],
}
const GRAY_DARK: Record<string, RGB> = {
  50: DARK_BG, 100: [26, 32, 63], 200: [39, 46, 82], 300: [55, 64, 104],
  400: [106, 115, 155], 500: [142, 150, 186], 600: [172, 179, 209], 700: [200, 205, 227],
  800: [222, 226, 241], 900: [238, 240, 250], 950: [247, 248, 253],
}

// Paleta da marca no mesmo formato das do Tailwind (50..950).
const brandScale = (base: string): Record<string, RGB> => {
  const b = hex(base)
  const w: RGB = [255, 255, 255]
  const k: RGB = [8, 12, 40]
  return {
    50: mix(b, w, 0.05), 100: mix(b, w, 0.12), 200: mix(b, w, 0.25), 300: mix(b, w, 0.45),
    400: mix(b, w, 0.75), 500: b, 600: mix(b, k, 0.82), 700: mix(b, k, 0.64), 800: mix(b, k, 0.46),
    900: mix(b, k, 0.3), 950: mix(b, k, 0.18),
  }
}

const PALETTES: Record<string, Record<string, string>> = {
  red: twColors.red, orange: twColors.orange, amber: twColors.amber, yellow: twColors.yellow,
  lime: twColors.lime, green: twColors.green, emerald: twColors.emerald, teal: twColors.teal,
  cyan: twColors.cyan, sky: twColors.sky, blue: twColors.blue, indigo: twColors.indigo,
  violet: twColors.violet, purple: twColors.purple, fuchsia: twColors.fuchsia, pink: twColors.pink,
  rose: twColors.rose, slate: twColors.slate,
}

// Mapeamento do tema escuro para uma paleta colorida.
function darkScale(p: Record<string, string>): Record<string, RGB> {
  const c = (s: string) => hex(p[s])
  const six = contrast(c('600'), DARK_BG) >= 4.5 ? c('600') : c('500')
  return {
    50: mix(c('500'), DARK_BG, 0.14), 100: mix(c('500'), DARK_BG, 0.22), 200: mix(c('500'), DARK_BG, 0.34),
    300: mix(c('400'), DARK_BG, 0.6), 400: c('400'), 500: c('500'), 600: six, 700: c('400'),
    800: c('300'), 900: c('200'), 950: c('100'),
  }
}

// Primária do painel = azul da marca. O cardápio público de cada loja
// sobrescreve --color-primary-* com a cor da loja (lib/theme.ts).
const PRIMARY_LIGHT = brandScale(BRAND_BLUE)
const PRIMARY_DARK: Record<string, RGB> = {
  50: mix(PRIMARY_LIGHT['500'], DARK_BG, 0.16), 100: mix(PRIMARY_LIGHT['500'], DARK_BG, 0.26),
  200: mix(PRIMARY_LIGHT['500'], DARK_BG, 0.4), 300: mix([128, 150, 255], DARK_BG, 0.7),
  400: [128, 150, 255], 500: [66, 96, 245], 600: [92, 120, 250], 700: [150, 168, 255],
  800: [190, 202, 255], 900: [222, 228, 255], 950: [240, 243, 255],
}

const varName = (name: string, shade: string) => `--c-${name}-${shade}`
const varColor = (name: string) =>
  Object.fromEntries(SHADES.map((s) => [s, `rgb(var(${varName(name, s)}) / <alpha-value>)`]))

function themeVars(mode: 'light' | 'dark') {
  const vars: Record<string, string> = {}
  for (const s of SHADES) vars[varName('gray', s)] = css((mode === 'light' ? GRAY_LIGHT : GRAY_DARK)[s])
  for (const [name, p] of Object.entries(PALETTES)) {
    const d = darkScale(p)
    for (const s of SHADES) vars[varName(name, s)] = css(mode === 'light' ? hex(p[s]) : d[s])
  }
  const prim = mode === 'light' ? PRIMARY_LIGHT : PRIMARY_DARK
  for (const s of SHADES) vars[`--color-primary-${s}`] = css(prim[s])
  vars['--surface'] = css(mode === 'light' ? [255, 255, 255] : DARK_SURFACE)
  vars['--ink'] = css(mode === 'light' ? [20, 23, 43] : [238, 240, 250])
  vars['--nav-bg'] = mode === 'light' ? '255 255 255' : css(mix(DARK_SURFACE, DARK_BG, 0.85))
  return vars
}

const config: Config = {
  darkMode: 'class',
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        // Alan Sans (títulos) e Instrument Sans (texto), em app/layout.tsx.
        sans: ['var(--font-body)', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        display: ['var(--font-display)', 'var(--font-body)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'Consolas', 'monospace'],
        hand: ['var(--font-hand)', 'cursive'],
      },
      colors: {
        gray: varColor('gray'),
        ...Object.fromEntries(Object.keys(PALETTES).map((n) => [n, varColor(n)])),
        // Cores fixas da marca da plataforma (lib/brand.ts).
        ink: '#14172B',
        comanda: '#FCDB36',
        caneta: BRAND_BLUE,
        primary: Object.fromEntries(SHADES.map((s) => [s, `rgb(var(--color-primary-${s}) / <alpha-value>)`])),
        surface: 'rgb(var(--surface) / <alpha-value>)',
      },
      // Só o fundo branco vira superfície; texto branco continua branco.
      backgroundColor: { white: 'rgb(var(--surface) / <alpha-value>)' },
      gradientColorStops: { white: 'rgb(var(--surface) / <alpha-value>)' },
      // Texto "nanquim" acompanha o tema; fundo bg-ink continua escuro.
      textColor: { ink: 'rgb(var(--ink) / <alpha-value>)' },
      borderRadius: { '2xl': '1rem', '3xl': '1.5rem' },
      boxShadow: {
        float: '0 8px 30px -12px rgb(15 23 60 / 0.25), 0 2px 6px -2px rgb(15 23 60 / 0.08)',
      },
      spacing: { 'safe-b': 'env(safe-area-inset-bottom)' },
    },
  },
  plugins: [
    require('@tailwindcss/forms'),
    plugin(({ addBase }) => {
      addBase({
        ':root': { ...themeVars('light'), colorScheme: 'light' },
        '.dark': { ...themeVars('dark'), colorScheme: 'dark' },
      })
    }),
  ],
}
export default config
