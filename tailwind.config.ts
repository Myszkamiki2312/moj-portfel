import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        terminal: {
          bg: '#0a0a0a',
          surface: '#111111',
          border: '#1e1e1e',
          green: '#00ff41',
          'green-dim': '#00cc33',
          red: '#ff0040',
          amber: '#ffaa00',
          blue: '#00aaff',
          cyan: '#00ffff',
          // Both pass WCAG AA (4.5:1) on the panel background.
          dim: '#828282',
          muted: '#9a9a9a',
          text: '#cccccc',
        },
      },
      fontFamily: {
        mono: ['var(--font-mono)', 'Fira Code', 'Consolas', 'monospace'],
      },
      animation: {
        blink: 'blink 1s step-end infinite',
        ticker: 'ticker 30s linear infinite',
        pulse: 'pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
      keyframes: {
        blink: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0' },
        },
        ticker: {
          '0%': { transform: 'translateX(100%)' },
          '100%': { transform: 'translateX(-100%)' },
        },
      },
    },
  },
  plugins: [],
}

export default config
