import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import { Analytics } from '@vercel/analytics/next'
import { SpeedInsights } from '@vercel/speed-insights/next'
import PwaRegister from '@/components/PwaRegister'
import GlobalErrorTracker from '@/components/GlobalErrorTracker'
import { FeedbackHost } from '@/components/Feedback'
import { ThemeProvider } from '@/components/ThemeProvider'
import { THEME_INIT_SCRIPT } from '@/lib/themeMode'
import { BRAND, iconUrl } from '@/lib/brand'
import './globals.css'

// Tipografia da marca: Alan Sans nos títulos e números de destaque
// (arquivo local, variável 300-900), Instrument Sans em todo o texto,
// JetBrains Mono em números de pedido e valores, Caveat só em anotações.
const display = localFont({
  src: './fonts/AlanSans-latin.woff2',
  variable: '--font-display',
  display: 'swap',
  weight: '300 900',
  fallback: ['system-ui', 'Segoe UI', 'sans-serif'],
})
// Fontes no próprio projeto (OFL, baixadas do Google Fonts): o build não
// depende do download do Google, que às vezes falha e derruba o deploy.
const body = localFont({
  src: './fonts/InstrumentSans-latin.woff2',
  variable: '--font-body',
  display: 'swap',
  weight: '400 700',
  fallback: ['system-ui', 'Segoe UI', 'sans-serif'],
})
const mono = localFont({ src: './fonts/JetBrainsMono-latin.woff2', variable: '--font-mono', display: 'swap', weight: '500 700', fallback: ['ui-monospace', 'monospace'] })
const hand = localFont({ src: './fonts/Caveat-latin.woff2', variable: '--font-hand', display: 'swap', weight: '600 700', fallback: ['cursive'] })

export const metadata: Metadata = {
  title: {
    default: `${BRAND.name} - Cardápio digital com pedido direto e fidelidade`,
    template: `%s | ${BRAND.name}`,
  },
  description: BRAND.description,
  keywords: ['cardápio digital', 'cardápio online', 'pedidos whatsapp', 'delivery próprio', 'programa de fidelidade', 'menu digital'],
  authors: [{ name: BRAND.name }],
  creator: BRAND.name,
  manifest: '/manifest.json',
  // Ícones e título do app instalado: o cardápio de cada loja sobrescreve
  // com o logo e o nome dela (app/loja/[slug]/page.tsx).
  icons: {
    icon: [
      { url: iconUrl('/favicon.ico'), sizes: 'any' },
      { url: iconUrl('/icons/favicon-32x32.png'), sizes: '32x32', type: 'image/png' },
      { url: iconUrl('/icons/icon-192x192.png'), sizes: '192x192', type: 'image/png' },
    ],
    apple: iconUrl('/icons/apple-touch-icon.png'),
  },
  appleWebApp: {
    capable: true,
    title: BRAND.name,
    statusBarStyle: 'default',
  },
}

export const viewport: Viewport = {
  themeColor: BRAND.colors.blue,
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // Sem maximumScale travado em 1: bloquear o pinch-to-zoom falha WCAG
  // 1.4.4 (Resize Text) e prejudica quem tem baixa visão.
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="pt-BR" suppressHydrationWarning className={`${display.variable} ${body.variable} ${mono.variable} ${hand.variable}`}>
      <head>
        <meta name="mobile-web-app-capable" content="yes" />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">
        <ThemeProvider>
          <PwaRegister />
          <GlobalErrorTracker />
          <main className="min-h-screen">{children}</main>
          <FeedbackHost />
        </ThemeProvider>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  )
}
