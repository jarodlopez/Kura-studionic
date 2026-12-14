/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./home.html', './js/**/*.js', './api/home.js'],
  theme: {
    extend: {
      colors: { kuraRed: '#ff003c', kuraDark: '#050505', kuraGrey: '#111' },
      fontFamily: {
        bebas: ['"Bebas Neue"', 'sans-serif'],
        mono: ['"Space Mono"', 'monospace'],
      },
      animation: {
        slideUp: 'slideUp 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
        marquee: 'marquee 45s linear infinite',
      },
      keyframes: {
        slideUp: {
          '0%': { transform: 'translateY(20px)', opacity: 0 },
          '100%': { transform: 'translateY(0)', opacity: 1 },
        },
        marquee: {
          '0%': { transform: 'translateX(0)' },
          '100%': { transform: 'translateX(-50%)' },
        },
      },
    },
  },
  plugins: [],
};
