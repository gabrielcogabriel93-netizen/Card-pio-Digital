import { PageSkeleton } from '@/components/PageLoading'

// Dentro do painel o menu já está na tela: só o conteúdo vira esqueleto.
export default function Loading() {
  return <PageSkeleton />
}
