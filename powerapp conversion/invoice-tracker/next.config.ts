import type { NextConfig } from "next";
import { parseServerConfig } from "./src/lib/config";

// The real site's build stops, naming the setting, when a server setting is missing or wrong, so a broken
// site is never put live (code review, 2026-11-24). The running app checks them again (src/instrumentation.ts).
if (process.env.VERCEL_ENV === "production") parseServerConfig(process.env);

// Sent with every answer. The app is never shown inside another site's frame, the browser never guesses a
// file's type, and after the first visit the browser only uses https (reviews SEC-08).
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  // pictures only from this site (its own picture route, Next's image route, inline icons); no plugins; forms and
  // <base> only to this site (security review, 2026-11-24). Scripts are not limited: Next.js writes inline ones.
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; img-src 'self' data: blob:; object-src 'none'; base-uri 'self'; form-action 'self'",
  },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // A second build beside the one being served (checks while the app runs): NEXT_DIST_DIR=.next-check.
  ...(process.env.NEXT_DIST_DIR && { distDir: process.env.NEXT_DIST_DIR }),
  // the developer button (testing only, never on the real site) in the corner where it covers nothing
  devIndicators: { position: "bottom-right" },
  // `npm run dev` only: addresses the development server may send its code to, besides localhost. A
  // Codespace is opened at 127.0.0.1 (VS Code on a computer) or *.app.github.dev (in a browser); without
  // these the page loads but its code is refused, and nothing on it works. No effect on a real deployment.
  allowedDevOrigins: ["127.0.0.1", "*.app.github.dev"],
  poweredByHeader: false,
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // List files and CJI3 files are uploaded through Server Actions; the default limit is 1 MB. Each is
    // capped at 4 MB (src/lib/files/workbooks.ts), under Vercel's limit of about 4.5 MB
    // for a request.
    serverActions: {
      bodySizeLimit: "4.5mb",
      // On the local emulators only: a Codespace opened in a browser (https://<name>-3000.app.github.dev)
      // reaches the app through GitHub's forwarding, which says the page is on the github.dev address
      // (x-forwarded-host) but rewrites the form's Origin to localhost:3000. Next.js would refuse every
      // form as a forged request. A real deployment keeps the strict same-address check.
      ...(process.env.NEXT_PUBLIC_USE_EMULATORS === "true" && {
        allowedOrigins: ["localhost:3000", "127.0.0.1:3000", "*.app.github.dev"],
      }),
    },
    // src/proxy.ts runs before every request, and Next.js buffers the body for it: same limit.
    proxyClientMaxBodySize: "4.5mb",
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
