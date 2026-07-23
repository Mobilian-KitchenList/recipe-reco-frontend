import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 로컬(npm run dev): base "/" → http://localhost:5173/
// 빌드(dist): base "/recipe/" → nginx 등에서 /recipe/ 아래 배포
export default defineConfig(({ command }) => ({
  plugins: [react()],
  base: command === "build" ? "/recipe/" : "/",
  server: {
    proxy: {
      "/api": {
        target: process.env.RECIPE_PROXY_TARGET || "http://127.0.0.1:8002",
        changeOrigin: true
      }
    }
  }
}));
