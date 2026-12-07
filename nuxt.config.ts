// https://nuxt.com/docs/api/configuration/nuxt-config
import { splashLinks } from './shared/pwa/splashScreens'

export default defineNuxtConfig({
  modules: ['@nuxt/eslint', '@nuxt/image', '@nuxt/ui', '@vueuse/nuxt', 'nuxt-auth-utils', 'motion-v/nuxt'],

  devtools: {
    enabled: true
  },

  app: {
    head: {
      htmlAttrs: {
        lang: 'fr'
      },
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        // Added to the home screen, the app opens without browser bars (the
        // only way to play full screen on an iPhone).
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        { name: 'apple-mobile-web-app-title', content: 'Cards' },
        { name: 'application-name', content: 'Cards' },
        { name: 'format-detection', content: 'telephone=no' }
      ],
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
        // iOS start-up screens (it ignores the manifest splash).
        ...splashLinks()
      ]
    }
  },

  css: ['~/assets/css/main.css'],

  colorMode: {
    preference: 'dark',
    fallback: 'dark'
  },

  runtimeConfig: {
    databaseUrl: process.env.DATABASE_URL || '',
    // Image model for card generation (server/utils/ai.ts). Empty = Nano Banana 2.1.
    aiImageModel: process.env.NUXT_AI_IMAGE_MODEL || '',
    bucketEndpoint: process.env.NUXT_BUCKET_ENDPOINT || process.env.BUCKET_ENDPOINT || process.env.S3_ENDPOINT || '',
    bucketName: process.env.NUXT_BUCKET_NAME || process.env.BUCKET_NAME || process.env.S3_BUCKET_NAME || 'quizwar',
    bucketPublicUrl: process.env.NUXT_BUCKET_PUBLIC_URL || process.env.BUCKET_PUBLIC_URL || process.env.S3_PUBLIC_URL || 'https://s3.quizwar.app',
    minioUser: process.env.MINIO_USER || process.env.S3_ACCESS_KEY_ID || '',
    minioPassword: process.env.MINIO_PASSWORD || process.env.S3_SECRET_ACCESS_KEY || '',
    oauth: {
      google: {
        clientId: process.env.NUXT_OAUTH_GOOGLE_CLIENT_ID || '',
        clientSecret: process.env.NUXT_OAUTH_GOOGLE_CLIENT_SECRET || '',
        // Behind Coolify the request host is often `localhost`; never rely on getRequestURL alone.
        redirectURL: process.env.NUXT_OAUTH_GOOGLE_REDIRECT_URL
          || (process.env.NUXT_PUBLIC_SITE_URL
            ? `${String(process.env.NUXT_PUBLIC_SITE_URL).replace(/\/$/, '')}/auth/google`
            : '')
      }
    },
    // Le cookie de session est scellé avec un secret dérivé de `appSecret`
    // (variable NUXT_APP_SECRET, 32 caractères minimum, obligatoire en production).
    session: {
      maxAge: 60 * 60 * 24 * 7,
      cookie: {
        sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
        secure: process.env.NODE_ENV === 'production'
      }
    },
    email: {
      from: process.env.NUXT_EMAIL_FROM || process.env.EMAIL_FROM || '',
      resendApiKey: process.env.NUXT_EMAIL_RESEND_API_KEY || process.env.EMAIL_RESEND_API_KEY || process.env.RESEND_API_KEY || ''
    },
    public: {
      siteUrl: process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3003',
      googleClientId: process.env.NUXT_OAUTH_GOOGLE_CLIENT_ID || '',
      yjsWebsocketUrl: process.env.NUXT_PUBLIC_YJS_WEBSOCKET_URL || 'ws://localhost:1234'
    }
  },

  routeRules: {
    // OAuth + session routes must never be prerendered (crawlLinks would bake localhost redirect_uri).
    '/auth/**': { prerender: false },
    // The service worker must never be cached, or updates would stall.
    '/sw.js': { headers: { 'cache-control': 'no-cache' } },
    '/manifest.webmanifest': { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'no-cache' } },
    '/pwa/**': { headers: { 'cache-control': 'public, max-age=604800' } }
  },
  devServer: {
    port: 3003,
    host: 'localhost'
  },

  compatibilityDate: '2024-11-01',

  nitro: {
    experimental: {
      websocket: true
    },
    serverAssets: [
      {
        baseName: 'fonts',
        dir: './server/assets/fonts'
      },
      {
        baseName: 'icc',
        dir: './server/assets/icc'
      }
    ],
    prerender: {
      // Only the public landing page is static. Crawling would bake the
      // auth-guarded pages (/dashboard, /play…) as redirects to the login.
      routes: [
        '/'
      ],
      crawlLinks: false,
      ignore: ['/auth/**']
    }
  },

  vite: {
    resolve: {
      // TipTap collaboration + our tarot sync must share one Yjs singleton.
      dedupe: ['yjs', 'lib0', 'y-protocols', 'y-websocket']
    },
    optimizeDeps: {
      include: [
        'browser-image-compression',
        'yjs',
        'y-websocket',
        'lib0',
        'y-protocols'
      ]
    }
  },

  eslint: {
    config: {
      stylistic: {
        commaDangle: 'never',
        braceStyle: '1tbs'
      }
    }
  }
})
