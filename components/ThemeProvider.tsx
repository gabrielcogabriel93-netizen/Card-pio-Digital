'use client'

import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { Sun, Moon, MonitorSmartphone } from 'lucide-react'
import { THEME_STORAGE_KEY, isThemedPath, parseThemeMode, resolveDark, type ThemeMode } from '@/lib/themeMode'

type Ctx = { mode: ThemeMode; isDark: boolean; setMode: (m: ThemeMode) => void }
const ThemeContext = createContext<Ctx>({ mode: 'system', isDark: false, setMode: () => {} })
export const useTheme = () => useContext(ThemeContext)

const DARK_THEME_COLOR = '#0F1430'

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const [mode, setModeState] = useState<ThemeMode>('system')
  const [systemDark, setSystemDark] = useState(false)

  useEffect(() => {
    try {
      setModeState(parseThemeMode(localStorage.getItem(THEME_STORAGE_KEY)))
    } catch {
      // sem storage: automático
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    setSystemDark(mq.matches)
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])

  const isDark = resolveDark(mode, systemDark, isThemedPath(pathname))

  useEffect(() => {
    const root = document.documentElement
    if (root.classList.contains('dark') === isDark) return
    // Sem transições no instante da troca: nada "pisca" nem anima.
    root.classList.add('theme-switching')
    root.classList.toggle('dark', isDark)
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) {
      if (isDark) {
        if (!meta.getAttribute('data-light')) meta.setAttribute('data-light', meta.getAttribute('content') || '')
        meta.setAttribute('content', DARK_THEME_COLOR)
      } else if (meta.getAttribute('data-light')) {
        meta.setAttribute('content', meta.getAttribute('data-light') || '')
      }
    }
    const t = window.setTimeout(() => root.classList.remove('theme-switching'), 50)
    return () => window.clearTimeout(t)
  }, [isDark])

  const setMode = useCallback((m: ThemeMode) => {
    setModeState(m)
    try {
      localStorage.setItem(THEME_STORAGE_KEY, m)
    } catch {
      // sem storage: vale só nesta sessão
    }
  }, [])

  return <ThemeContext.Provider value={{ mode, isDark, setMode }}>{children}</ThemeContext.Provider>
}

const OPTIONS: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Escuro', icon: Moon },
  { value: 'system', label: 'Automático', icon: MonitorSmartphone },
]

// Seletor de aparência com as três opções.
export function ThemeSwitcher({ className }: { className?: string }) {
  const { mode, setMode } = useTheme()
  return (
    <div role="radiogroup" aria-label="Aparência" className={`segmented ${className || ''}`}>
      {OPTIONS.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={mode === o.value} onClick={() => setMode(o.value)}>
          <o.icon size={16} aria-hidden="true" />
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  )
}
