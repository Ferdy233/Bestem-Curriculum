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
        // Taken from the BeSTEM logo: the chip runs 400 to 700, the lettering 800 to 950.
        brand: {
          50: "#eef8ff",
          100: "#d6eeff",
          200: "#a6dbff",
          300: "#5cc4ff",
          400: "#00a8f0",
          500: "#0090f0",
          600: "#0074dc",
          700: "#0058c4",
          800: "#003c9c",
          900: "#003084",
          950: "#00246c",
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
