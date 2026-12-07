// Checks what the static host is given (deploy-once 3.9, slice S7):
//
//   node scripts/check_hosting.mjs                         vercel.json and the repository root
//   node scripts/check_hosting.mjs app/out                 ... and a stamped export of the whole site
//   node scripts/check_hosting.mjs --landing app/out-landing   ... and the landing-only export
//
// vercel.json: files only (no framework, functions, rewrites or redirects), clean paths, every
// header of 3.9 with the policy's connect-src read from chain's configuration, in exactly three
// rules, and only the keys it needs. Each header exactly once on each sample path and, given an
// export, on every path that export serves. The root: no api/ folder, from which a host builds server
// functions whatever vercel.json says. An export: nothing but files a static export writes, every
// page stamped (stamp_csp.mjs's check), no link to a page it does not hold; and for the
// landing-only export, no program id anywhere and no page of the signed-in app (decision D11 C).

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { VERCEL_FILE, checkHtml, checkLanding, checkOutput, checkRoot, checkServedHeaders, checkVercel, deadLinks, explorerOrigins, filesUnder, servedPaths } from "./site_policy.mjs";

const args = process.argv.slice(2);
const landing = args.includes("--landing");
const dirs = args.filter((a) => a !== "--landing");
if (dirs.length > 1 || (landing && dirs.length !== 1)) {
  console.error("usage: node scripts/check_hosting.mjs [[--landing] <export folder>]");
  process.exit(2);
}

const origins = explorerOrigins();
const problems = [];
let config;
try {
  config = JSON.parse(readFileSync(VERCEL_FILE, "utf8"));
} catch (e) {
  problems.push(`vercel.json: cannot be read (${e.message})`);
}
if (config) problems.push(...checkVercel(config, origins).map((p) => `vercel.json: ${p}`));
problems.push(...checkRoot());

let summary = "vercel.json and the repository root";
if (dirs.length === 1) {
  const dir = resolve(dirs[0]);
  let files;
  try {
    files = filesUnder(dir);
  } catch {
    console.error(`check_hosting: ${dir} is not there. Build the site first.`);
    process.exit(2);
  }
  const pages = files.filter((f) => f.endsWith(".html"));
  problems.push(...checkOutput(files).map((p) => `output: ${p}`));
  if (config) problems.push(...checkServedHeaders(servedPaths(files), config, origins).map((p) => `vercel.json on this export: ${p}`));
  for (const page of pages) for (const p of checkHtml(readFileSync(join(dir, page), "utf8"), origins)) problems.push(`${page}: ${p}`);
  problems.push(...(landing ? checkLanding(dir, files) : deadLinks(dir, files)));
  summary += `, and ${pages.length} pages of ${landing ? "the landing-only" : "an"} export (${files.length} files)`;
}

console.log(`check_hosting: checked ${summary}`);
if (problems.length > 0) {
  for (const p of problems) console.error(`  - ${p}`);
  console.error(`check_hosting: ${problems.length} problems`);
  process.exit(1);
}
console.log("check_hosting: no problems");
