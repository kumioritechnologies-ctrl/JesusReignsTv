import type { Config } from 'tailwindcss';

/**
 * Design tokens for Jesus Reigns TV. Colours come from the brief's palette;
 * the extra steps (ink-800, gold-700, …) are derived so text always meets
 * WCAG AA on the surface it sits on. See docs/CONVENTIONS.md.
 */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    container: { center: true, padding: { DEFAULT: '1.25rem', md: '2rem', xl: '3rem' } },
    extend: {
      colors: {
        ink: {
          DEFAULT: '#10131C', // midnight navy — dark surfaces, body text on light
          950: '#0A0C12',
          900: '#10131C',
          800: '#191D2A', // raised surface on dark
          700: '#262B3B', // borders on dark
          600: '#3A4052',
        },
        ivory: { DEFAULT: '#F8F7F3', 200: '#EFEDE6', 300: '#E2DFD5' },
        gold: {
          DEFAULT: '#C7AA75', // accent on dark surfaces only
          300: '#DCC79F',
          500: '#C7AA75',
          700: '#7A6234', // gold-toned text/links on ivory or white (AA)
        },
        mist: { DEFAULT: '#858995', 400: '#A9ACB6', 600: '#5F6370' }, // 600 = secondary text on light (AA)
        danger: { DEFAULT: '#A4322A', soft: '#F6E3E0' },
        success: { DEFAULT: '#2F6B4A', soft: '#E1EFE6' },
        warning: { DEFAULT: '#8A5A12', soft: '#F6ECD6' },
      },
      fontFamily: {
        display: ['"Newsreader Variable"', 'Newsreader', 'Georgia', 'serif'],
        sans: ['"Hanken Grotesk Variable"', '"Hanken Grotesk"', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        // 1.25 scale from a 17px base; display sizes are fluid.
        xs: ['0.8125rem', { lineHeight: '1.25rem' }],
        sm: ['0.9375rem', { lineHeight: '1.5rem' }],
        base: ['1.0625rem', { lineHeight: '1.75rem' }],
        lg: ['1.25rem', { lineHeight: '1.875rem' }],
        xl: ['1.5rem', { lineHeight: '2rem' }],
        '2xl': ['clamp(1.625rem, 1.3rem + 1.2vw, 2rem)', { lineHeight: '1.2' }],
        '3xl': ['clamp(2rem, 1.5rem + 2vw, 2.75rem)', { lineHeight: '1.12' }],
        '4xl': ['clamp(2.5rem, 1.6rem + 3.6vw, 4rem)', { lineHeight: '1.04' }],
        hero: ['clamp(2.75rem, 1rem + 7.4vw, 7.5rem)', { lineHeight: '0.94' }],
      },
      letterSpacing: { display: '-0.02em' },
      maxWidth: { prose: '68ch', page: '84rem' },
      borderRadius: { frame: '2px', control: '6px' },
      spacing: { section: 'clamp(4rem, 3rem + 5vw, 8rem)' },
      boxShadow: { lift: '0 18px 40px -24px rgb(16 19 28 / 0.45)' },
      transitionTimingFunction: { out: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      aspectRatio: { frame: '16 / 9', poster: '4 / 5' },
    },
  },
  plugins: [],
} satisfies Config;
