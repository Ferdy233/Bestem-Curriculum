import defaultTheme from "tailwindcss/defaultTheme";

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter Variable"', "Inter", ...defaultTheme.fontFamily.sans],
      },
      colors: {
        // BeSTEM website palette (500 is the brand blue)
        brand: {
          50: "hsl(210 100% 97%)",
          100: "hsl(210 100% 93%)",
          200: "hsl(210 100% 85%)",
          300: "hsl(210 100% 75%)",
          400: "hsl(210 100% 65%)",
          500: "hsl(210 100% 56%)",
          600: "hsl(210 90% 48%)",
          700: "hsl(210 90% 40%)",
          800: "hsl(210 95% 30%)",
          900: "hsl(210 100% 20%)",
          950: "hsl(212 100% 13%)",
        },
      },
      boxShadow: {
        soft: "0 1px 2px 0 rgb(15 23 42 / 0.04), 0 1px 3px 0 rgb(15 23 42 / 0.06)",
        lift: "0 4px 12px -2px rgb(15 23 42 / 0.08), 0 2px 4px -2px rgb(15 23 42 / 0.05)",
        pop: "0 20px 40px -12px rgb(15 23 42 / 0.25)",
      },
      keyframes: {
        // Opacity only: a transform here would trap position:fixed dialogs inside the animated page.
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        "scale-in": { from: { opacity: "0", transform: "scale(0.97)" }, to: { opacity: "1", transform: "none" } },
        "slide-in": { from: { transform: "translateX(-100%)" }, to: { transform: "none" } },
      },
      animation: {
        "fade-in": "fade-in 200ms ease-out both",
        "scale-in": "scale-in 160ms ease-out both",
        "slide-in": "slide-in 200ms ease-out both",
      },
    },
  },
  plugins: [],
};
