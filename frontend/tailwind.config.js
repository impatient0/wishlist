/** @type {import('tailwindcss').Config} */
// DESIGN.md §10: replace (do not extend) colors, zero every borderRadius key, and restrict boxShadow to hard offsets.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    colors: {
      paper: 'var(--paper)',
      'paper-sunk': 'var(--paper-sunk)',
      ink: 'var(--ink)',
      'ink-2': 'var(--ink-2)',
      vermilion: 'var(--vermilion)',
      'rule-faint': 'var(--rule-faint)',
      transparent: 'transparent',
      current: 'currentColor',
    },
    borderRadius: {
      none: '0',
      sm: '0',
      DEFAULT: '0',
      md: '0',
      lg: '0',
      xl: '0',
      '2xl': '0',
      '3xl': '0',
      full: '0',
    },
    boxShadow: {
      none: 'none',
      'hard-2': '2px 2px 0 var(--ink)',
      'hard-3': '3px 3px 0 var(--vermilion)',
      'hard-6': '6px 6px 0 var(--ink)',
    },
    fontFamily: {
      display: ['"Playfair Display"', 'Didot', 'Georgia', 'serif'],
      body: ['"PT Serif"', 'Georgia', 'serif'],
      mono: ['"JetBrains Mono"', 'ui-monospace', 'Menlo', 'monospace'],
    },
  },
  plugins: [],
};
