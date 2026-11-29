import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // rutas relativas: el build funciona en cualquier carpeta (GitHub Pages, Netlify, etc.)
  build: { chunkSizeWarningLimit: 1000 },
});
