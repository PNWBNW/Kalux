// Builds the landing-only export (deploy-once decision D11 C) into app/out-landing, then checks it:
//
//   node scripts/build_landing.mjs
//
// The landing page goes up before the programs are deployed, so its build must not carry their
// ids. KALUX_SITE=landing tells app/next.config.ts to write into app/out-landing and to tell the
// landing page that the app's pages are not beside it; Next.js's `--debug-build-paths` builds only
// LANDING_ROUTES (site_policy.mjs): the landing page, the page for a wrong address and the route
// group "(landing)" for its legal pages. Every route under "(app)" is left out.
//
// Next.js names the option for debugging, so nothing here trusts it: checkLanding then fails the
// build on any program id in the output, any page that is not a landing page and any link to a
// page the build does not hold. Stamp the policy afterwards: node scripts/stamp_csp.mjs app/out-landing

import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { APP_DIR, LANDING_OUT, LANDING_ROUTES, ROOT, checkLanding, checkOutput, filesUnder } from "./site_policy.mjs";

const out = join(ROOT, LANDING_OUT);
rmSync(out, { recursive: true, force: true });
const next = join(APP_DIR, "node_modules", ".bin", "next");
const run = spawnSync(next, ["build", "--debug-build-paths", LANDING_ROUTES.join(",")], {
  cwd: APP_DIR,
  stdio: "inherit",
  env: { ...process.env, KALUX_SITE: "landing" },
});
if (run.status !== 0) {
  console.error(`build_landing: next build failed (${run.status ?? run.signal})`);
  process.exit(1);
}

const files = filesUnder(out);
const problems = [...checkOutput(files), ...checkLanding(out, files)];
const pages = files.filter((f) => f.endsWith(".html"));
console.log(`build_landing: ${pages.length} pages (${pages.join(", ")}), ${files.length} files in ${LANDING_OUT}`);
if (problems.length > 0) {
  for (const p of problems) console.error(`  - ${p}`);
  console.error(`build_landing: ${problems.length} problems; the landing-only build is not fit to publish`);
  process.exit(1);
}
console.log("build_landing: no program id, no page of the app, no link to a page it does not hold, no import that reaches the chain or the wallet");
