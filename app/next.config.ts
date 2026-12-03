import type { NextConfig } from "next";

// A static site: no server, so it can sit on any static host (the plan is a subdomain of hewnaccounting.com).
const config: NextConfig = { output: "export", trailingSlash: true, images: { unoptimized: true } };
export default config;
