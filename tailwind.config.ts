import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#08090c",
          900: "#0c0e13",
          850: "#10131a",
          800: "#151922",
          700: "#1e2430",
          600: "#2a3242",
          500: "#3a455a",
        },
        signal: {
          DEFAULT: "#6ea8ff",
          strong: "#8fbcff",
          dim: "#3b6fd0",
        },
        pass: "#3ddc97",
        warn: "#ffb84d",
        fail: "#ff6b6b",
      },
      fontFamily: {
        sans: [
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
        mono: [
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Monaco",
          "Consolas",
          "Liberation Mono",
          "monospace",
        ],
      },
    },
  },
  plugins: [],
};

export default config;
