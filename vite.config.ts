import { defineConfig } from 'vite';

// base './' so the build works on GitHub Pages and from any folder
export default defineConfig({
  base: './',
  build: { assetsInlineLimit: 0 }
});
