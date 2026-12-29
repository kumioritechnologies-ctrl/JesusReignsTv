import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: '#0B1220',
          950: '#070C16',
          900: '#0B1220',
          800: '#141D30',
          700: '#1E2A42',
          600: '#2C3A56',
        },
        ivory: {
          DEFAULT: '#F6F3EB',
          50: '#FBFAF6',
          100: '#F6F3EB',
          200: '#ECE7DA',
          300: '#DDD6C5',
        },
        gold: {
          DEFAULT: '#C7AA75',
          100: '#F1E8D6',
          300: '#D9C39C',
          400: '#D2B98B',
          500: '#C7AA75',
          600: '#A98C58',
          700: '#7C6334',
        },
        mist: {
          50: '#F5F4F0',
          100: '#E9E7E0',
          200: '#D6D3C9',
          300: '#BAB6A9',
          400: '#969183',
          500: '#777266',
          600: '#5C584E',
          700: '#3F3C35',
        },
        danger: '#A4261D',
        success: '#1F6B4A',
        warning: '#9A5B13',
      },
      fontFamily: {
        sans: ['var(--font-hanken-grotesk)', 'system-ui', 'sans-serif'],
        display: ['var(--font-newsreader)', 'Georgia', 'serif'],
      },
      borderRadius: {
        DEFAULT: '2px',
        md: '3px',
        lg: '4px',
        xl: '6px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(11, 18, 32, 0.06), 0 12px 28px -22px rgba(11, 18, 32, 0.35)',
        lift: '0 18px 48px -24px rgba(11, 18, 32, 0.55)',
      },
      maxWidth: {
        page: '1240px',
      },
      letterSpacing: {
        tightest: '-0.035em',
      },
    },
  },
  plugins: [],
};

export default config;
