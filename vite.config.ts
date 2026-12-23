import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        hmr: false,
        watch: {
          ignored: [
            '**/football_manager_db*.json',
            '**/campus_football_db*.json',
            '**/dist/**',
            '**/api/**',
            '**/scripts/**',
            '**/.aistudio/**',
            '**/public/**',
            '**/patches/**',
            '**/.git/**',
          ],
        },
      },
      optimizeDeps: {
        entries: ['index.html'],
        holdUntilCrawlEnd: false,
        exclude: ['sharp', '@vercel/blob', 'express', 'dotenv', 'tsx', 'esbuild'],
        esbuildOptions: {
          sourcemap: false,
        },
      },
      plugins: [react()],
      define: {
        'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
        'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY)
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
