// Símbolo da marca: o papagaio Freguês (mascote) num quadrado azul com
// cantos arredondados, igual ao ícone do app instalado. Arquivos gerados a
// partir do logo oficial em public/brand. Ver lib/brand.ts.
import { BRAND } from '@/lib/brand'

/* eslint-disable @next/next/no-img-element */
export function Logo({ size = 32, className }: { size?: number; className?: string; dotColor?: string }) {
  return (
    <img
      src={size > 64 ? '/brand/mascote.png' : '/brand/mascote-128.png'}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      className={`inline-block shrink-0 ${className || ''}`}
      style={{ borderRadius: Math.max(4, Math.round(size * 0.26)) }}
    />
  )
}

// Assinatura completa: mascote + "Freguês." (ponto amarelo, como no logo
// oficial). A palavra vem de BRAND para trocar de nome sem mexer aqui.
export function BrandLockup({ size = 32, className, textClassName }: { size?: number; className?: string; textClassName?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className || ''}`}>
      <Logo size={size} />
      <span className={`font-display font-extrabold tracking-tight leading-none ${textClassName || 'text-xl text-ink'}`}>
        {BRAND.name}
        <span className="text-comanda">.</span>
      </span>
    </span>
  )
}
