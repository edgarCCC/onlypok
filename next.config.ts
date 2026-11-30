import type { NextConfig } from "next";

// Content-Security-Policy — scopée aux origines réellement utilisées par
// OnlyPok (Stripe, Daily.co, YouTube, Vimeo, Supabase + realtime, Vercel Analytics).
// 'unsafe-inline' est requis par le bootstrap Next.js sans nonce ; 'unsafe-eval'
// est volontairement EXCLU (protège contre l'exécution de scripts injectés).
// ⚠️ À valider sur un déploiement preview avant la prod : si un écran casse
// (visio, embed vidéo), élargir l'origine concernée plutôt que de retirer la CSP.
// Barre de feedback Vercel : injectée uniquement sur les déploiements preview.
const VERCEL_LIVE = process.env.VERCEL_ENV === 'preview' ? ' https://vercel.live' : '';
// React a besoin d'eval() en développement uniquement (piles d'appels, overlay).
const DEV_EVAL = process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : '';

const CSP = [
  "default-src 'self'",
  // www.youtube.com : l'API du lecteur YouTube (iframe_api), dont l'aperçu de 60 s des vidéos payantes a besoin pour se couper (VideoPreview.tsx).
  `script-src 'self' 'unsafe-inline'${DEV_EVAL} https://js.stripe.com https://va.vercel-scripts.com https://www.youtube.com${VERCEL_LIVE}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.supabase.co https://img.youtube.com https://i.ytimg.com",
  "font-src 'self' data:",
  `connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.stripe.com https://*.daily.co wss://*.daily.co https://va.vercel-scripts.com https://vitals.vercel-insights.com${VERCEL_LIVE}`,
  `frame-src 'self' https://js.stripe.com https://hooks.stripe.com https://*.daily.co https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com${VERCEL_LIVE}`,
  "media-src 'self' blob: https://*.supabase.co",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const SECURITY_HEADERS = [
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options',    value: 'nosniff' },
  { key: 'X-Frame-Options',           value: 'DENY' },
  { key: 'Referrer-Policy',           value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy',        value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Content-Security-Policy',   value: CSP },
];

const nextConfig: NextConfig = {
  turbopack: {},
  serverExternalPackages: ['sharp'],
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
      {
        protocol: 'https',
        hostname: 'img.youtube.com',
        pathname: '/vi/**',
      },
    ],
  },
  async redirects() {
    // Ancien tracker (/track) remplacé par /tracker. Un seul trainer élève : /trainer (N6 ; /coach/trainer gardé, en attente d'Edgar) ; mêmes sous-pages (ranges, equity, quiz).
    return [
      { source: '/track', destination: '/tracker', permanent: true },
      { source: '/train', destination: '/trainer', permanent: true },
      { source: '/train/:path*', destination: '/trainer/:path*', permanent: true },
    ];
  },
  async headers() {
    return [{ source: '/(.*)', headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
