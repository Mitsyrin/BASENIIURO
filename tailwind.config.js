/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        nmicr: {
          50: '#f0f6fd',
          100: '#e0ecf9',
          200: '#c0d9f2',
          300: '#91bde9',
          400: '#5d99de',
          500: '#3d9be9',
          600: '#1b6bb8',
          700: '#14568f',
          800: '#143c64',
          900: '#0e2a47',
          950: '#0b1626',
        },
      },
    },
  },
  plugins: [],
};
