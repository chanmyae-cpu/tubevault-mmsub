/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"Noto Sans Myanmar"', 'system-ui', 'sans-serif'],
        myanmar: ['"Noto Sans Myanmar"', '"Plus Jakarta Sans"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        obsidian: {
          950: '#090b10',
          900: '#0d1018',
          850: '#111520',
          800: '#161b29',
          750: '#1d2436',
        },
        crimson: {
          400: '#fb7185',
          500: '#ff3b5c',
          600: '#e11d48',
        },
      },
      boxShadow: {
        studio: '0 20px 50px -20px rgba(0, 0, 0, 0.75)',
        glowCrimson: '0 0 24px -4px rgba(255, 59, 92, 0.45)',
        glowEmerald: '0 0 20px -4px rgba(16, 185, 129, 0.35)',
      },
      keyframes: {
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        pulseRing: {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(255, 59, 92, 0.45)' },
          '50%': { boxShadow: '0 0 0 6px rgba(255, 59, 92, 0)' },
        },
      },
      animation: {
        shimmer: 'shimmer 1.8s infinite linear',
        pulseRing: 'pulseRing 1.8s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [],
};
