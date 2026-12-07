import type { NextConfig } from "next";

// A static site: no server, so it can sit on any static host (the plan is a subdomain of hewnaccounting.com).
//
// KALUX_SITE=landing is the landing-only build (deploy-once decision D11 C), made by
// scripts/build_landing.mjs: it writes into out-landing and tells the landing page that the app's
// pages are not beside it (NEXT_PUBLIC_KALUX_SITE, read in components/landing/site_build.ts). Unset
// builds the whole site into out. Any other value is a mistake in the build's settings.
const site = process.env.KALUX_SITE ?? "";
if (site !== "" && site !== "landing") throw new Error(`KALUX_SITE must be unset or "landing", not "${site}"`);
const landing = site === "landing";

const config: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_KALUX_SITE: landing ? "landing" : "full" },
  ...(landing ? { distDir: "out-landing" } : {}),
};
export default config;
