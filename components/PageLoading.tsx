import { Loader2 } from 'lucide-react'
import { Logo } from '@/components/Logo'

/**
 * Fallback automático do Next.js (loading.tsx por segmento de rota) —
 * aparece instantaneamente durante a navegação, antes mesmo da página de
 * destino carregar seus próprios dados. Sem isso, conexão lenta = tela
 * branca sem nenhuma pista de que algo está acontecendo.
 */
export function PageLoading({ label = 'Carregando...' }: { label?: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="flex flex-col items-center gap-3">
        <div className="relative">
          <Logo size={40} className="text-primary-300" />
          <Loader2 size={64} className="animate-spin text-primary-500 absolute -inset-3" strokeWidth={1.5} />
        </div>
        <p className="text-sm text-gray-500">{label}</p>
      </div>
    </div>
  )
}

/**
 * Esqueleto de página do painel: título, barra de filtros e alguns
 * cartões. Mostra onde o conteúdo vai aparecer enquanto os dados chegam
 * (no lugar de uma rodinha solta no meio da tela).
 */
export function PageSkeleton({ rows = 4, label = 'Carregando' }: { rows?: number; label?: string }) {
  return (
    <div className="space-y-4" role="status" aria-busy="true" aria-label={label}>
      <div className="space-y-2">
        <div className="skeleton h-8 w-48" />
        <div className="skeleton h-4 w-72 max-w-full" />
      </div>
      <div className="skeleton h-11" />
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="skeleton h-24" />
        ))}
      </div>
      <span className="sr-only">{label}…</span>
    </div>
  )
}
