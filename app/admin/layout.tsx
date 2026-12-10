'use client'

import { useEffect, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'
import { logError } from '@/lib/logger'
import { Loader2, ArrowLeft } from 'lucide-react'
import { Logo } from '@/components/Logo'
import { ThemeSwitcher } from '@/components/ThemeProvider'

// Gate de UX (a segurança de verdade está em cada rota /api/admin/**,
// que revalida o e-mail por conta própria via getPlatformAdminUser).
// Não fica dentro de /painel porque a autorização aqui é outra: não é
// "dono de um estabelecimento", é "dono da plataforma".
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const [checking, setChecking] = useState(true)
  const [role, setRole] = useState<'dono' | 'crescimento'>('dono')

  useEffect(() => {
    const check = async () => {
      try {
        const response = await fetch('/api/admin/check')
        if (!response.ok) {
          router.push('/painel')
          return
        }
        const data = await response.json().catch(() => ({}))
        const nextRole = data.role === 'crescimento' ? 'crescimento' : 'dono'
        setRole(nextRole)
        // Equipe de crescimento só vê a aba Crescimento (cobrança, planos e
        // logs ficam com o dono; as rotas de API também barram).
        if (nextRole === 'crescimento' && !pathname.startsWith('/admin/crescimento')) {
          router.replace('/admin/crescimento')
          return
        }
        setChecking(false)
      } catch (err) {
        logError('admin:layout', 'erro ao checar acesso de admin', err)
        router.push('/painel')
      }
    }
    check()
  }, [router, pathname])

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 size={32} className="animate-spin text-primary-500" />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Sem isso, /admin (e suas subrotas) era um beco sem saída: o
          layout não tem sidebar (autorização é de dono-da-plataforma,
          não de dono-de-estabelecimento, ver comentário acima), e
          nenhuma página aqui dentro linkava de volta pro /painel. */}
      <div className="sticky top-0 z-30 bg-white/90 backdrop-blur-xl border-b border-gray-200 pt-safe">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <Link href="/painel" className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-gray-600 hover:text-gray-900">
            <ArrowLeft size={16} aria-hidden="true" />
            <Logo size={26} />
            Voltar ao painel
          </Link>
          <ThemeSwitcher className="order-last w-auto sm:order-none [&>button>span]:sr-only [&>button]:min-h-[36px] [&>button]:px-2.5" />
          <nav className="flex w-full gap-1 text-sm overflow-x-auto no-scrollbar sm:w-auto" aria-label="Admin">
            {(role === 'crescimento'
              ? [{ href: '/admin/crescimento', label: 'Crescimento' }]
              : [
                  { href: '/admin', label: 'Visão geral' },
                  { href: '/admin/crescimento', label: 'Crescimento' },
                  { href: '/admin/divulgadores', label: 'Divulgadores' },
                  { href: '/admin/logs', label: 'Logs' },
                ]
            ).map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={pathname === item.href ? 'page' : undefined}
                className={`whitespace-nowrap px-3 py-2 rounded-xl font-medium ${pathname === item.href ? 'bg-primary-50 text-primary-700' : 'text-gray-600 hover:bg-gray-100'}`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </div>
      {children}
    </div>
  )
}
