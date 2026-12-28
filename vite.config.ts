import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import webExtension from 'vite-plugin-web-extension';
import manifest from './src/manifest.json';

export default defineConfig(({ command, mode }) => {
  // A package without this key cannot reach the server.
  if (command === 'build' && !loadEnv(mode, process.cwd()).VITE_SUPABASE_ANON_KEY) {
    throw new Error('VITE_SUPABASE_ANON_KEY is not set. Add it to .env.local before building.');
  }

  return {
    plugins: [
      react(),
      webExtension({
        manifest: './src/manifest.json',
        disableAutoLaunch: true,
        skipManifestValidation: true,
        additionalInputs: ['src/welcome/welcome.html'],
      }),
    ],
    optimizeDeps: {
      exclude: ['lucide-react'],
    },
    define: {
      '__APP_VERSION__': JSON.stringify(manifest.version),
    },
  };
});
