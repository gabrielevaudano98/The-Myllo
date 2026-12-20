/** @type {import('tailwindcss').Config} */
// Myllo design tokens (#36). Semantic colours resolve to the CSS custom properties in
// src/styles/tokens.css (light/dark aware). The legacy palettes still used by older
// screens (slate, brand, amber, red, emerald, white) are remapped onto the same
// petrol / ivory / ochre system so that every screen is coherent before it is rebuilt.
// New code: prefer components/ui primitives or the semantic names (bg-surface, text-ink…).
const v = name => `var(--color-${name})`;

export default {
  content: ['./index.html', './index.tsx', './src/**/*.{js,ts,jsx,tsx}', './components/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Work Sans"', '"Work Sans Fallback"', 'system-ui', 'sans-serif'],
        display: ['Georgia', '"Times New Roman"', 'serif'],
        serif: ['Georgia', '"Times New Roman"', 'serif'],
      },
      fontWeight: { extrabold: '700', black: '700' },
      colors: {
        canvas: v('canvas'),
        surface: v('surface'),
        sunken: v('sunken'),
        selected: v('selected'),
        ink: { DEFAULT: v('ink'), muted: v('ink-muted'), inverse: v('ink-inverse') },
        line: { DEFAULT: v('line'), strong: v('line-strong') },
        primary: { DEFAULT: v('primary'), hover: v('primary-hover'), on: v('on-primary') },
        focus: v('focus'),
        danger: { DEFAULT: v('danger'), surface: v('danger-surface') },
        success: { DEFAULT: v('success'), surface: v('success-surface') },
        warning: { DEFAULT: v('warning'), surface: v('warning-surface') },
        white: '#fffefa',
        black: '#0a1414',
        // Petrol-tinted neutrals (luminance close to Tailwind slate, contrast improved).
        slate: {
          50: '#f7f6f0', 100: '#efefe8', 200: '#e0e3dc', 300: '#c9d0ca', 400: '#7f8e8a', 500: '#5c6c68',
          600: '#475755', 700: '#34494a', 800: '#1e3435', 900: '#152728', 950: '#0e1c1d',
        },
        brand: {
          50: '#eef4f1', 100: '#dce9e3', 200: '#b9d3ca', 300: '#8db8aa', 400: '#5c9b8b', 500: '#1f6b5d',
          600: '#0f4a42', 700: '#0a3933', 800: '#082d28', 900: '#06221e',
        },
        // Ochre: accent and warning family.
        accent: {
          50: '#fbf4e8', 100: '#f6e6c8', 300: '#e7ae62', 500: '#c27a2c', 700: '#7c4716', 900: '#47290e',
        },
        amber: {
          50: '#fbf4e8', 100: '#f6e6c8', 200: '#efcf98', 300: '#e7ae62', 400: '#d99645', 500: '#c27a2c',
          600: '#995a1c', 700: '#7c4716', 800: '#5f3712', 900: '#47290e',
        },
        red: {
          50: '#fbece8', 100: '#f6d6cf', 200: '#eeb3a8', 300: '#f4a097', 400: '#e0705f', 500: '#c44a3c',
          600: '#a3302b', 700: '#862622', 800: '#6a1f1c', 900: '#3a2220',
        },
        emerald: {
          50: '#e5f1e8', 100: '#cfe6d6', 200: '#a9d4b8', 300: '#93d3ac', 400: '#5aae80', 500: '#2f8a5e',
          600: '#1d6a48', 700: '#17553a', 800: '#12432e', 900: '#1b3a2c',
        },
      },
      borderRadius: { xl: '10px', '2xl': '12px', '3xl': '16px' },
      boxShadow: {
        sm: 'var(--shadow-1)', DEFAULT: 'var(--shadow-1)', md: 'var(--shadow-1)',
        lg: 'var(--shadow-2)', xl: 'var(--shadow-2)', '2xl': 'var(--shadow-3)', inner: 'none',
      },
      animation: {
        'fade-in': 'fadeIn var(--duration-base) var(--ease-out) forwards',
        'slide-in': 'slideIn var(--duration-slow) var(--ease-out) forwards',
        'slide-up': 'slideUp var(--duration-slow) var(--ease-out) forwards',
        'scale-in': 'scaleIn var(--duration-base) var(--ease-out) forwards',
      },
      keyframes: {
        fadeIn: { '0%': { opacity: 0 }, '100%': { opacity: 1 } },
        slideIn: { '0%': { opacity: 0, transform: 'translateX(12px)' }, '100%': { opacity: 1, transform: 'translateX(0)' } },
        slideUp: { '0%': { opacity: 0, transform: 'translateY(12px)' }, '100%': { opacity: 1, transform: 'translateY(0)' } },
        scaleIn: { '0%': { opacity: 0, transform: 'scale(0.98)' }, '100%': { opacity: 1, transform: 'scale(1)' } },
      },
    },
  },
};
