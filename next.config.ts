import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // Every page in this app is per-user and behind login, so Cache Components /
  // partial prefetching are left off: all data is read fresh on each request.
  reactCompiler: true,
  // Dev only: extra hostnames (e.g. this PC's LAN IP, for testing on phones) allowed to load
  // dev assets. Comma-separated in DEV_ALLOWED_ORIGINS; pair with BETTER_AUTH_TRUSTED_ORIGINS.
  allowedDevOrigins: (process.env.DEV_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  experimental: {
    // Dev only: start every `next dev` without the previous run's Turbopack cache. After a restart
    // the stored cache served outdated chunks; Turbopack then answered each HMR subscription with
    // "restart", so the browser reloaded the page several times a second (seen on Next 16.4.6).
    // The cost is a slower first compile per page after a restart. Builds are not affected.
    turbopackFileSystemCacheForDev: false,
    // Excel imports and PO files (≤ 10 MB) are uploaded through server actions; the proxy
    // buffers request bodies up to its own limit, so both leave room for the form overhead.
    serverActions: { bodySizeLimit: "12mb" },
    proxyClientMaxBodySize: "12mb",
  },
  output: "standalone",
  poweredByHeader: false,
  async headers() {
    const security = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      // Scripts are left to Next's defaults; these parts need no nonce and close clickjacking,
      // <base> hijacking, plugin content and forms posting to other sites.
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
    ];
    if (process.env.NODE_ENV === "production") {
      // HTTPS only from the first visit on; no includeSubDomains, the company's other subdomains are not ours.
      security.push({ key: "Strict-Transport-Security", value: "max-age=31536000" });
    }
    return [{ source: "/:path*", headers: security }];
  },
  serverExternalPackages: ["pg", "puppeteer-core"],
  // Never ship private files in the server bundle; do ship the font the PDFs embed.
  outputFileTracingExcludes: {
    "/*": ["./storage/**/*", "./.env*", "./.dev-credentials.txt", "./tests/**/*"],
  },
  outputFileTracingIncludes: {
    "/*": ["./node_modules/@fontsource/noto-sans-thai/files/noto-sans-thai-{thai,latin}-{400,500,600,700}-normal.woff2"],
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

export default withNextIntl(nextConfig);
