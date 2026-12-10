/** @type {import('tailwindcss').Config} */
// Colours come from the MetaAgent design system (editorial archive): CSS variables in src/index.css,
// stored as RGB channels so Tailwind's opacity modifiers (bg-drift/15) keep working.
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`

const tokens = {
  paper: v('paper'), surface: v('surface'), sunken: v('surface-sunken'),
  ink: v('ink'), 'ink-muted': v('ink-muted'), 'ink-subtle': v('ink-subtle'), 'on-ink': v('on-ink'),
  line: v('line'), 'line-strong': v('line-strong'), 'line-control': v('line-control'),
  lens: v('lens'), 'lens-shade': v('lens-shade'), 'lens-ink': v('lens-ink'), 'on-lens': v('on-lens'),
  aligned: v('aligned'), 'aligned-tint': v('aligned-tint'),
  uncertain: v('uncertain'), 'uncertain-ink': v('uncertain-ink'), 'uncertain-tint': v('uncertain-tint'),
  drift: v('drift'), 'drift-ink': v('drift-ink'), 'drift-tint': v('drift-tint'),
}

// The pages were written against an earlier palette. Each old name now resolves to the token
// that plays the same role, so every screen follows the design system without rewriting markup.
const legacy = {
  white: v('ink'), // headings and primary text
  navy: { 950: v('paper'), 900: v('surface'), 850: v('surface'), 800: v('surface-sunken'), 700: v('line'), 600: v('line-control') },
  electric: { 400: v('lens-ink'), 500: v('ink'), 600: v('ink') },
  slate: { 100: v('ink'), 200: v('ink'), 300: v('ink'), 400: v('ink-muted'), 500: v('ink-muted'), 600: v('ink-subtle') },
  cream: { 50: v('surface'), 100: v('ink'), 200: v('ink-muted') },
  emerald: { 200: v('aligned'), 300: v('aligned'), 400: v('aligned'), 500: v('aligned') },
  amber: { 200: v('uncertain-ink'), 300: v('uncertain-ink'), 400: v('uncertain-ink'), 500: v('uncertain') },
  red: { 200: v('drift-ink'), 300: v('drift-ink'), 400: v('drift-ink'), 500: v('drift') },
  violet: { 300: v('lens-ink'), 400: v('lens-ink'), 500: v('lens-ink') }, // secondary notes: goal updates, scenario, clarify
  fuchsia: { 300: v('ink'), 500: v('ink') }, // waiting for a human: neutral ink; red stays a verdict
}

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: { ...tokens, ...legacy },
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
        serif: ['"Instrument Serif"', 'Georgia', 'serif'],
      },
      // Frames are cut square; only things you press (and badges) are pills.
      borderRadius: { sm: '2px', DEFAULT: '2px', md: '0', lg: '0', xl: '0', '2xl': '0', '3xl': '0' },
      boxShadow: {
        menu: '0 8px 24px rgba(17,17,17,0.08), 0 1px 2px rgba(17,17,17,0.06)',
        modal: '0 24px 64px rgba(17,17,17,0.16)',
      },
    },
  },
  plugins: [],
}
