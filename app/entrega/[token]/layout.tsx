import type { Metadata, Viewport } from 'next'

// Link do motoboy: uma entrega só, sem login. Nunca indexar.
export const metadata: Metadata = {
  title: 'Entrega',
  robots: { index: false, follow: false },
}

export const viewport: Viewport = { themeColor: '#14172B' }

export default function EntregaLayout({ children }: { children: React.ReactNode }) {
  return children
}
