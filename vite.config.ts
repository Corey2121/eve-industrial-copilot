import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base: './' lets the built site live at any path (GitHub Pages project page, a sub-folder, etc.)
export default defineConfig({
  base: './',
  plugins: [react()],
  test: { environment: 'node' },
} as never);
