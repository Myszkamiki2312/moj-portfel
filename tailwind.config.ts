import type { Config } from 'tailwindcss'

const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: Object.fromEntries(
        ['page', 'hover', 'line', 'ink', 'muted', 'accent', 'accent-soft', 'on-accent', 'up', 'up-soft', 'down', 'down-soft', 'warn']
          .map(name => [name, token(name)])
      ),
      fontFamily: { sans: ['var(--font-sans)', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
}

export default config
