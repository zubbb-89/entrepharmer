import React, { useEffect, useState } from 'react'

/** Custom clinical-botanical seal mark replacing generic icons */
export function BrandMark({ size = 28 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="flex-shrink-0 text-pine"
    >
      <rect x="2" y="2" width="28" height="28" rx="8" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M16 7.5V24.5M10.5 16H21.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M16 15.5C16 11.8 19.2 9.2 22.8 9.6C22.4 13.2 19.7 15.6 16 15.5Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <circle cx="11.2" cy="20.8" r="1.4" fill="var(--accent-clay)" />
    </svg>
  )
}

/** Subtle hand-drawn underline accent for a key editorial headline */
export function HandUnderline({ className = '' }) {
  return (
    <svg
      viewBox="0 0 180 12"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`w-36 h-2.5 text-clay/75 ${className}`}
    >
      <path
        d="M2 8.5C38 3.2 84 2.4 118 5.2C142 7.2 162 5.4 178 3.8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  )
}

/** Custom single-line botanical ledger illustration for calm empty states */
export function EmptyStateIllustration({ title, subtitle }) {
  return (
    <div className="py-10 px-4 flex flex-col items-center text-center">
      <svg
        width="76"
        height="56"
        viewBox="0 0 76 56"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="text-ink-muted mb-3"
      >
        <rect x="14" y="10" width="48" height="36" rx="6" stroke="currentColor" strokeWidth="1.3" />
        <path d="M24 22H44M24 29H52M24 36H36" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        <path
          d="M52 16C52 11 56 8 61 8.5C60.5 13 56.8 16 52 16Z"
          stroke="var(--brand-pine)"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
      </svg>
      <p className="font-display text-base text-ink-primary">{title}</p>
      {subtitle && <p className="text-xs text-ink-muted mt-1 max-w-sm">{subtitle}</p>}
    </div>
  )
}

/** Muted editorial status dot + text (replaces rainbow pill badges) */
export function StatusDot({ tone = 'neutral', label, className = '' }) {
  const toneStyles = {
    sage: { dot: 'bg-status-sage', text: 'text-status-sage' },
    amber: { dot: 'bg-status-amber', text: 'text-status-amber' },
    brick: { dot: 'bg-status-brick', text: 'text-status-brick' },
    pine: { dot: 'bg-pine', text: 'text-pine' },
    clay: { dot: 'bg-clay', text: 'text-clay' },
    neutral: { dot: 'bg-ink-muted', text: 'text-ink-secondary' },
  }[tone] || { dot: 'bg-ink-muted', text: 'text-ink-secondary' }

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${toneStyles.text} ${className}`}>
      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${toneStyles.dot}`} />
      <span>{label}</span>
    </span>
  )
}

/** Count-up once hook respecting prefers-reduced-motion */
export function useCountUp(target, duration = 550) {
  const numeric = Number(target) || 0
  const [val, setVal] = useState(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return numeric
    }
    return 0
  })

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setVal(numeric)
      return
    }
    let raf = 0
    const start = performance.now()
    const step = (now) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      setVal(numeric * eased)
      if (t < 1) {
        raf = requestAnimationFrame(step)
      }
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [numeric, duration])

  return val
}
