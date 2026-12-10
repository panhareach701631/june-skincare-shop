/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        cream: '#F8F6F0',
        blush: {
          light: '#F3E9E5',
          DEFAULT: '#E8D5CE',
          hover: '#DEC3B9',
          dark: '#C9A89C',
        },
        softgreen: {
          light: '#EDF4ED',
          DEFAULT: '#DCE8DC',
          dark: '#BBD0BB',
        },
        // Remapped semantic tokens so all existing customer & admin views stay cohesive
        sage: {
          50: '#F3E9E5',
          100: '#EDE3DD',
          200: '#E2D4CD',
          300: '#D4BFB6',
          400: '#C4A599',
          500: '#DCE8DC',
          600: '#C47783',
          700: '#333A34',
          800: '#333A34',
          900: '#252B26',
        },
        alabaster: '#F8F6F0',
        ink: '#333A34',
        muted: '#77716F',
      },
      fontFamily: {
        display: ['"Poppins"', 'system-ui', 'sans-serif'],
        serif: ['"Poppins"', 'system-ui', 'sans-serif'],
        sans: ['"Inter"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 6px 20px rgba(51, 58, 52, 0.07)',
        card: '0 2px 10px rgba(51, 58, 52, 0.05)',
      },
    },
  },
  plugins: [],
};
