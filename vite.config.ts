import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import selfsigned from 'selfsigned';

const useHttps = process.env.HTTPS === 'true';
const backendTarget = useHttps ? 'https://127.0.0.1:3001' : 'http://127.0.0.1:3001';
const wsTarget = useHttps ? 'wss://127.0.0.1:3001' : 'ws://127.0.0.1:3001';

const httpsConfig = useHttps
  ? (() => {
      const pems = selfsigned.generate([{ name: 'commonName', value: 'LocalShare' }], {
        days: 30,
        keySize: 2048,
      });
      return { key: pems.private, cert: pems.cert };
    })()
  : undefined;

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    https: httpsConfig,
    proxy: {
      '/api': {
        target: backendTarget,
        changeOrigin: true,
        secure: false,
      },
      '/ws': {
        target: wsTarget,
        ws: true,
        changeOrigin: true,
        secure: false,
      },
    },
  },
});
