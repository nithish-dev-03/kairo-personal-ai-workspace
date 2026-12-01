import type { Config } from 'tailwindcss';
import tailwindcssAnimate from 'tailwindcss-animate';

const config: Config = {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Kairo core design tokens (reconciled with Stitch design & Section 5)
        background: 'var(--background)',
        sidebar: 'var(--sidebar)',
        surface: {
          DEFAULT: 'var(--surface)',
          elevated: 'var(--surface-elevated)',
          hover: 'var(--surface-hover)',
          lowest: 'var(--surface-lowest)',
        },
        foreground: 'var(--foreground)',
        'secondary-foreground': 'var(--secondary-foreground)',
        'muted-foreground': 'var(--muted-foreground)',
        border: {
          DEFAULT: 'var(--border)',
          subtle: 'var(--border-subtle)',
        },
        primary: {
          DEFAULT: 'var(--primary)',
          hover: 'var(--primary-hover)',
          muted: 'var(--primary-muted)',
          foreground: '#111315',
        },
        secondary: {
          DEFAULT: 'var(--surface-elevated)',
          foreground: 'var(--foreground)',
        },
        muted: {
          DEFAULT: 'var(--surface)',
          foreground: 'var(--muted-foreground)',
        },
        accent: {
          DEFAULT: 'var(--primary-muted)',
          foreground: 'var(--primary)',
        },
        card: {
          DEFAULT: 'var(--surface)',
          foreground: 'var(--foreground)',
        },
        popover: {
          DEFAULT: 'var(--surface-elevated)',
          foreground: 'var(--foreground)',
        },
        input: 'var(--border)',
        ring: 'var(--primary)',
        success: 'var(--success)',
        warning: 'var(--warning)',
        destructive: {
          DEFAULT: 'var(--destructive)',
          foreground: '#111315',
        },
        info: 'var(--info)',
      },
      fontFamily: {
        sans: ['"Geist Variable"', 'Geist', 'system-ui', 'sans-serif'],
        mono: ['"Geist Mono Variable"', '"Geist Mono"', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        sm: '6px',
        md: '8px',
        lg: '10px',
        xl: '14px',
      },
      keyframes: {
        'pulse-subtle': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.45' },
        },
        'waveform-bar': {
          '0%, 100%': { transform: 'scaleY(0.25)' },
          '50%': { transform: 'scaleY(1)' },
        },
      },
      animation: {
        'pulse-subtle': 'pulse-subtle 2.4s ease-in-out infinite',
        'waveform-bar': 'waveform-bar 1s ease-in-out infinite',
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
