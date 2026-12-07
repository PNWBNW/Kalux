// Which build this is. The landing-only build (KALUX_SITE=landing in app/next.config.ts, made by
// scripts/build_landing.mjs) holds the landing page and the page for a wrong address, none of the
// app's pages, so the landing page links to none of them there. Next.js writes the value into the
// page when it builds; a test or the whole site's build reads anything but "landing".

export const LANDING_ONLY = process.env.NEXT_PUBLIC_KALUX_SITE === "landing";
