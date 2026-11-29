/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'rgb(var(--bg-canvas) / <alpha-value>)',
        panel: 'rgb(var(--bg-panel) / <alpha-value>)',
        elevated: 'rgb(var(--bg-elevated) / <alpha-value>)',
        hover: 'rgb(var(--bg-hover) / <alpha-value>)',
        border: 'rgb(var(--border-subtle) / <alpha-value>)',
        borderStrong: 'rgb(var(--border-strong) / <alpha-value>)',
        ink: {
          DEFAULT: 'rgb(var(--ink-primary) / <alpha-value>)',
          secondary: 'rgb(var(--ink-secondary) / <alpha-value>)',
          muted: 'rgb(var(--ink-muted) / <alpha-value>)',
        },
        signal: {
          cyan: 'rgb(var(--signal-cyan) / <alpha-value>)',
          blue: 'rgb(var(--signal-blue) / <alpha-value>)',
          emerald: 'rgb(var(--signal-emerald) / <alpha-value>)',
          amber: 'rgb(var(--signal-amber) / <alpha-value>)',
          rose: 'rgb(var(--signal-rose) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        elevated: 'var(--shadow-elevated)',
        drawer: 'var(--shadow-drawer)',
      },
    },
  },
  plugins: [],
};
