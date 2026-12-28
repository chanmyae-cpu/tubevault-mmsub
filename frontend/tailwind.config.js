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
          975: '#05070e',
          950: '#080b14',
          900: '#0c101d',
          850: '#101627',
          800: '#151c31',
          750: '#1c2540',
        },
        crimson: {
          400: '#fb7185',
          500: '#ff3b5c',
          600: '#e11d48',
        },
      },
      boxShadow: {
        studio:
          '0 28px 65px -24px rgba(0, 0, 0, 0.85), 0 10px 26px -12px rgba(2, 6, 23, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.1)',
        floating:
          '0 22px 50px -18px rgba(0, 0, 0, 0.78), 0 4px 16px -6px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.12)',
        glowCrimson: '0 0 28px -4px rgba(255, 59, 92, 0.48)',
        glowEmerald: '0 0 24px -4px rgba(16, 185, 129, 0.4)',
        glowSky: '0 0 24px -4px rgba(56, 189, 248, 0.35)',
      },
      keyframes: {
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        pulseRing: {
          '0%, 100%': { transform: 'scale(1)', opacity: '1' },
          '50%': { transform: 'scale(1.06)', opacity: '0.88' },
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
