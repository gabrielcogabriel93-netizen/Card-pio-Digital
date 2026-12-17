'use client'

// Animações da landing (Framer Motion). Tudo entra uma vez, quando aparece
// na tela, e respeita "reduzir movimento" do aparelho (MotionConfig).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MotionConfig, animate, motion, useInView, type Variants } from 'framer-motion'

const EASE = [0.22, 1, 0.36, 1] as const

export function MotionRoot({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user" transition={{ ease: EASE }}>{children}</MotionConfig>
}

/** Sobe e aparece quando entra na tela. */
export function Reveal({ children, delay = 0, y = 24, className }: { children: ReactNode; delay?: number; y?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.7, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  )
}

const list: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.06 } } }
const item: Variants = {
  hidden: { opacity: 0, y: 18, scale: 0.98 },
  show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.55, ease: EASE } },
}

/** Grade cujos filhos (StaggerItem) entram um depois do outro. */
export function Stagger({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div className={className} variants={list} initial="hidden" whileInView="show" viewport={{ once: true, margin: '-40px' }}>
      {children}
    </motion.div>
  )
}

export function StaggerItem({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div className={className} variants={item} whileHover={{ y: -4 }} transition={{ type: 'spring', stiffness: 300, damping: 22 }}>
      {children}
    </motion.div>
  )
}

/** Número que conta até o valor quando aparece ("+1.500"). */
export function CountUp({ to, prefix = '', suffix = '' }: { to: number; prefix?: string; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true })
  const [v, setV] = useState(0)
  useEffect(() => {
    if (!inView) return
    const c = animate(0, to, { duration: 1.4, ease: EASE, onUpdate: (x) => setV(Math.round(x)) })
    return () => c.stop()
  }, [inView, to])
  return <span ref={ref} className="tabular-nums">{prefix}{v.toLocaleString('pt-BR')}{suffix}</span>
}

/** Traço "feito à mão" que se desenha embaixo de uma palavra. */
export function Scribble({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 300 24" fill="none" preserveAspectRatio="none" className={className} aria-hidden>
      <motion.path
        d="M4 16 C 60 6, 120 4, 170 10 S 260 20, 296 8"
        stroke="currentColor"
        strokeWidth="7"
        strokeLinecap="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.9, delay: 0.6, ease: EASE }}
      />
    </svg>
  )
}

/** Bilhete que flutua de leve ao lado do celular. */
export function FloatNote({ children, className, delay = 0, rotate = 0 }: { children: ReactNode; className?: string; delay?: number; rotate?: number }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, scale: 0.8, rotate: rotate - 6 }}
      animate={{ opacity: 1, scale: 1, rotate, y: [0, -6, 0] }}
      transition={{
        opacity: { delay, duration: 0.5 },
        scale: { delay, type: 'spring', stiffness: 260, damping: 18 },
        rotate: { delay, type: 'spring', stiffness: 200, damping: 16 },
        y: { delay: delay + 0.6, duration: 4, repeat: Infinity, ease: 'easeInOut' },
      }}
    >
      {children}
    </motion.div>
  )
}

export { motion }
