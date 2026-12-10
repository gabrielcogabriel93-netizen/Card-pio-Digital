'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { BrandLockup } from '@/components/Logo'
import { ThemeSwitcher } from '@/components/ThemeProvider'
import { createClient } from '@/lib/supabase/client'
import { logError } from '@/lib/logger'
import { Loader2, LogOut } from 'lucide-react'

// Gate de UX (mesmo espírito de app/admin/layout.tsx): quem garante a
// segurança de verdade é cada rota /api/divulgador/** revalidando a
// sessão por conta própria. Aqui só decide pra onde mandar o usuário:
// sem sessão -> /divulgador/login; sessão mas sem perfil ainda (ex: caso
// de confirmação de e-mail) -> /divulgador/completar-cadastro.
export default function DivulgadorDashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    const check = async () => {
      try {
        const response = await fetch('/api/divulgador/check')
        if (response.status === 401) {
          router.push('/divulgador/login')
          return
        }
        const data = await response.json()
        if (!data.hasProfile) {
          router.push('/divulgador/completar-cadastro')
          return
        }
        setChecking(false)
      } catch (err) {
        logError('divulgador:dashboard:layout', 'erro ao checar acesso', err)
        router.push('/divulgador/login')
      }
    }
    check()
  }, [router])

  const handleLogout = async () => {
    const supabase = createClient()
    await supabase.auth.signOut()
    router.push('/divulgador/login')
    router.refresh()
  }

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 size={32} className="animate-spin text-primary-500" />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-xl border-b border-gray-200 pt-safe">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <Link href="/divulgador/dashboard" className="flex items-center gap-2">
            <BrandLockup size={28} textClassName="text-xl text-ink" />
            <span className="hidden text-gray-500 text-sm sm:inline">· divulgador</span>
          </Link>
          <div className="flex items-center gap-2">
            <ThemeSwitcher className="w-auto [&>button>span]:sr-only [&>button]:min-h-[36px] [&>button]:px-2.5" />
            <button onClick={handleLogout} className="btn-ghost text-sm px-3">
              <LogOut size={16} aria-hidden="true" />
              Sair
            </button>
          </div>
        </div>
      </header>
      <main className="max-w-4xl mx-auto px-4 py-6 sm:py-8 pb-[calc(2rem+env(safe-area-inset-bottom))]">{children}</main>
    </div>
  )
}
