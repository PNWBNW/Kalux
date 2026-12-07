// Writes a content security policy into every page of the static export, as the first element of
// <head>, naming each inline script the page holds by its SHA-256 (deploy-once 3.9, slice S7).
//
//   node scripts/stamp_csp.mjs app/out           stamp every .html file, then check them all
//   node scripts/stamp_csp.mjs --check app/out   check only; change nothing
//
// A Next.js export writes inline scripts in every page (the theme script of app/src/app/layout.tsx
// and the router's own) and their text differs per page, so one header cannot name them. The page's
// policy allows scripts from the site's own files and those exact hashes, never 'unsafe-inline',
// 'unsafe-eval' or 'wasm-unsafe-eval'; connect-src is the site and the explorer origin read from
// packages/chain/src/networks.ts. The header policy in vercel.json is enforced as well.
// The check fails on a page with no policy, a policy that is not first in <head>, an inline script
// whose hash is not in it (one added after stamping), or anything checkOutput refuses.

import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkHtml, checkOutput, explorerOrigins, filesUnder, stampHtml } from "./site_policy.mjs";

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const dirs = args.filter((a) => a !== "--check");
if (dirs.length !== 1) {
  console.error("usage: node scripts/stamp_csp.mjs [--check] <export folder>");
  process.exit(2);
}
const dir = resolve(dirs[0]);
const origins = explorerOrigins();
let files;
try {
  files = filesUnder(dir);
} catch {
  console.error(`stamp_csp: ${dir} is not there. Build the site first.`);
  process.exit(2);
}
const pages = files.filter((f) => f.endsWith(".html"));
const problems = checkOutput(files).map((p) => `output: ${p}`);

if (!checkOnly) {
  for (const page of pages) {
    const path = join(dir, page);
    writeFileSync(path, stampHtml(readFileSync(path, "utf8"), origins));
  }
}
let scripts = 0;
for (const page of pages) {
  const html = readFileSync(join(dir, page), "utf8");
  scripts += (html.match(/<script\b(?![^>]*\ssrc=)[^>]*>/gi) ?? []).length;
  for (const p of checkHtml(html, origins)) problems.push(`${page}: ${p}`);
}

console.log(`stamp_csp: ${checkOnly ? "checked" : "stamped and checked"} ${pages.length} pages, ${scripts} inline scripts, connect-src 'self' ${origins.join(" ")}`);
if (problems.length > 0) {
  for (const p of problems) console.error(`  - ${p}`);
  console.error(`stamp_csp: ${problems.length} problems`);
  process.exit(1);
}
