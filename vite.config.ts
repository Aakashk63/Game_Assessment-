import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { handleApiRequest } from './server/apiHandler.mjs';

function apiPlugin() {
  const attach = (middlewares) => {
    middlewares.use((req, res, next) => {
      if (!req.url?.startsWith('/api')) {
        next();
        return;
      }
      handleApiRequest(req, res).catch(next);
    });
  };
  return {
    name: 'edugames-arena-api',
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const serverEnvKeys = [
    'VITE_SUPABASE_URL',
    'VITE_SUPABASE_ANON_KEY',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'UPSTASH_REDIS_REST_URL',
    'UPSTASH_REDIS_REST_TOKEN',
    'KV_REST_API_URL',
    'KV_REST_API_TOKEN',
    'UPSTASH_REDIS_TIMEOUT_MS',
  ];
  for (const key of serverEnvKeys) {
    if (!process.env[key] && env[key]) {
      process.env[key] = env[key];
    }
  }
  return {
    plugins: [react(), tailwindcss(), apiPlugin()],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (id.includes('three') || id.includes('cannon-es')) return 'vendor-3d';
            if (id.includes('@splinetool')) return 'vendor-spline';
            if (id.includes('@supabase')) return 'vendor-supabase';
            if (id.includes('react-dom') || id.includes('react/') || id.includes('lucide-react') || id.includes('gsap')) {
              return 'vendor-ui';
            }
          },
        },
      },
    },
  };
});
