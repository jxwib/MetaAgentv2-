/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // MetaAgent brand (from the logo): ink #0E2020 · teal #206060 · cream #FCF7F4
        navy: { 950: '#071212', 900: '#0C1C1C', 850: '#102424', 800: '#142C2C', 700: '#1D3A3A', 600: '#2A4D4D' },
        electric: { 400: '#6CC3BC', 500: '#2F8F8A', 600: '#206060' },
        violet: { 400: '#E2C9A6', 500: '#C9A27A', 600: '#A9805A' },
        cream: { 50: '#FCF7F4', 100: '#F3ECE6', 200: '#E6DCD3' },
        aligned: '#34D399', uncertain: '#FBBF24', drift: '#F87171',
      },
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'], mono: ['JetBrains Mono', 'ui-monospace', 'monospace'] },
    },
  },
  plugins: [],
}
