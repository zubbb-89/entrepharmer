/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['Fraunces', 'Georgia', 'serif'],
        sans: ['"DM Sans"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        canvas: 'var(--bg-canvas)',
        surface: 'var(--bg-surface)',
        subtle: 'var(--bg-subtle)',
        hairline: 'var(--border-hairline)',
        strong: 'var(--border-strong)',
        ink: {
          primary: 'var(--text-primary)',
          secondary: 'var(--text-secondary)',
          muted: 'var(--text-muted)',
        },
        pine: {
          DEFAULT: 'var(--brand-pine)',
          hover: 'var(--brand-pine-hover)',
          soft: 'var(--brand-pine-soft)',
          fg: 'var(--brand-pine-fg)',
        },
        clay: {
          DEFAULT: 'var(--accent-clay)',
          soft: 'var(--accent-clay-soft)',
        },
        status: {
          sage: 'var(--status-sage)',
          amber: 'var(--status-amber)',
          brick: 'var(--status-brick)',
        },
      },
      borderRadius: {
        xs: 'var(--radius-xs)',
        sm: 'var(--radius-sm)',
        md: 'var(--radius-md)',
      },
      boxShadow: {
        soft: 'var(--shadow-soft)',
      },
    },
  },
  plugins: [],
}
