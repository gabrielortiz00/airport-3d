import { defineConfig, type ProxyOptions } from 'vite';

// Upstream feeds send no CORS headers, so the browser talks to them through Vite.
// The browser's own headers are not forwarded: these services only need the URL.
const upstream = (target: string, prefix: string): ProxyOptions => ({
  target,
  changeOrigin: true,
  rewrite: (p) => p.replace(prefix, ''),
  timeout: 15000,
  proxyTimeout: 15000,
  configure: (proxy) => {
    proxy.on('proxyReq', (req) => {
      for (const h of ['cookie', 'referer', 'origin']) req.removeHeader(h);
      req.setHeader('user-agent', 'airport-3d/0.1');
    });
  },
});

const proxy = {
  '/api/awc': upstream('https://aviationweather.gov/api/data', '/api/awc'),
  '/api/adsblol': upstream('https://api.adsb.lol', '/api/adsblol'),
  '/api/adsbfi': upstream('https://opendata.adsb.fi', '/api/adsbfi'),
};

export default defineConfig({
  server: { proxy },
  preview: { proxy },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
