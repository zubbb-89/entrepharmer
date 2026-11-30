/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#0F172A',
          900: '#1E293B',
          800: '#1E3A5F',
          700: '#1E4D8C',
        },
        teal: {
          600: '#0D9488',
          500: '#14B8A6',
          400: '#2DD4BF',
        },
      },
    },
  },
  plugins: [],
}
