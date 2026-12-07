// Every page of a stamped export, loaded in headless Chromium the way the host will serve it
// (deploy-once 3.9, slice S7):
//
//   node scripts/stamp_csp.mjs app/out
//   NODE_PATH=<a folder with playwright in it> node scripts/check_site.mjs app/out [--shots <folder>]
//
// It serves the folder itself on 127.0.0.1 as vercel.json asks: clean paths with a trailing slash,
// 404.html for a wrong address, and every header vercel.json gives that path, so the browser
// enforces the header's policy and the page's own together. Each page is loaded at 375 px (light)
// and 1440 px (dark).
// It fails on:
//   - any content security policy violation (the browser's securitypolicyviolation event, or a
//     console message about the policy);
//   - any request to a host other than the site and the explorer origin of chain's configuration;
//     requests to the explorer are answered here ("null", what the explorer says of a missing
//     value), so nothing leaves this machine and the check reads no real chain;
//   - any script error, and any page answered with an error status other than the wrong address;
//   - any file the page asks the site for (a script, a style sheet, a font, the router's payload,
//     including the chunks loaded while the page runs) answered with an error status or not
//     answered at all. A request the browser itself abandons (net::ERR_ABORTED, a prefetch cut off
//     when the page closes) is not counted.
// With --shots it saves a screenshot of each page at each width into that folder (never into the
// repository). It needs the `playwright` package and its Chromium, found the way `require` finds
// them; the repository has no browser dependency of its own.
//
// One difference from the host: upgrade-insecure-requests is left out of the header policy here,
// because this server speaks plain http on 127.0.0.1 and the browser would otherwise ask for
// https://127.0.0.1. Everything else is sent as vercel.json writes it.

import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join, resolve } from "node:path";
import { VERCEL_FILE, explorerOrigins, filesUnder, headersFor, servedPages } from "./site_policy.mjs";

const args = process.argv.slice(2);
const shotsAt = args.indexOf("--shots");
const shots = shotsAt === -1 ? null : resolve(args[shotsAt + 1] ?? "");
const dirs = args.filter((a, i) => shotsAt === -1 || (i !== shotsAt && i !== shotsAt + 1));
if (dirs.length !== 1 || (shotsAt !== -1 && !args[shotsAt + 1])) {
  console.error("usage: node scripts/check_site.mjs <stamped export folder> [--shots <folder>]");
  process.exit(2);
}
const OUT = resolve(dirs[0]);
if (!existsSync(join(OUT, "index.html"))) {
  console.error(`check_site: ${OUT} holds no index.html. Build and stamp the site first.`);
  process.exit(2);
}
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)("playwright"));
} catch {
  console.error("check_site: the playwright package was not found (set NODE_PATH to a folder that holds it).");
  process.exit(2);
}

const config = JSON.parse(readFileSync(VERCEL_FILE, "utf8"));
const EXPLORERS = explorerOrigins();
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
// The phone width in the light scheme, the wide one in the dark, so both schemes run.
const WIDTHS = [375, 1440];
const SCHEME = { 375: "light", 1440: "dark" };

/** The headers vercel.json gives a path, as this server sends them over plain http. */
function hostHeaders(path) {
  const out = {};
  for (const { key, value } of headersFor(path, config)) {
    out[key] = key === "Content-Security-Policy" ? value.replace(/;\s*upgrade-insecure-requests/, "") : value;
  }
  return out;
}

/** The file a path is served from, a redirect to its trailing-slash form, or null (404.html). */
function resolvePath(path) {
  const file = join(OUT, path);
  if (!file.startsWith(OUT)) return { file: null };
  if (path.endsWith("/")) return existsSync(join(file, "index.html")) ? { file: join(file, "index.html") } : { file: null };
  if (existsSync(file) && statSync(file).isFile()) return { file };
  if (existsSync(join(file, "index.html"))) return { redirect: `${path}/` };
  return { file: null };
}

const server = createServer((req, res) => {
  const [rawPath, query] = (req.url ?? "/").split("?");
  let path;
  try {
    path = decodeURIComponent(rawPath ?? "/");
  } catch {
    path = "/";
  }
  const found = resolvePath(path);
  const headers = hostHeaders(path);
  if (found.redirect) {
    res.writeHead(308, { ...headers, location: `${found.redirect}${query ? `?${query}` : ""}` });
    res.end();
    return;
  }
  const file = found.file ?? join(OUT, "404.html");
  res.writeHead(found.file ? 200 : 404, { ...headers, "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const SITE = `http://127.0.0.1:${server.address().port}`;

const pages = [...servedPages(filesUnder(OUT)), "/no-such-page/"];
const problems = [];
let loads = 0;
let explorerReads = 0;
if (shots) mkdirSync(shots, { recursive: true });

const browser = await chromium.launch();
try {
  for (const width of WIDTHS) {
    const context = await browser.newContext({ viewport: { width, height: width < 768 ? 800 : 1000 }, colorScheme: SCHEME[width] });
    // Every policy violation the page sees, recorded before any of its scripts run.
    await context.addInitScript(() => {
      window.__violations = [];
      document.addEventListener("securitypolicyviolation", (e) => {
        window.__violations.push(`${e.violatedDirective} blocked ${e.blockedURI || "inline"} (${e.sourceFile || "the page"}:${e.lineNumber})`);
      });
    });
    await context.route(
      (url) => EXPLORERS.some((o) => url.href.startsWith(`${o}/`)),
      (route) => {
        explorerReads += 1;
        return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "null" });
      },
    );
    for (const path of pages) {
      const page = await context.newPage();
      const seen = [];
      const where = `${path} at ${width} px`;
      page.on("request", (r) => {
        const url = r.url();
        if (/^(?:data|blob|about):/.test(url)) return;
        const origin = new URL(url).origin;
        if (origin !== SITE && !EXPLORERS.includes(origin)) problems.push(`${where}: a request to ${origin} (${url.slice(0, 120)})`);
      });
      page.on("console", (m) => {
        if (/content security policy/i.test(m.text())) seen.push(`console: ${m.text().slice(0, 200)}`);
      });
      page.on("pageerror", (e) => problems.push(`${where}: a script error: ${String(e).slice(0, 200)}`));
      page.on("response", (r) => {
        if (r.url().startsWith(SITE) && r.request().resourceType() !== "document" && r.status() >= 400) problems.push(`${where}: ${r.status()} for ${r.url().slice(SITE.length)}`);
      });
      page.on("requestfailed", (r) => {
        const error = r.failure()?.errorText ?? "";
        if (r.url().startsWith(SITE) && !error.includes("ERR_ABORTED")) problems.push(`${where}: ${r.url().slice(SITE.length)} failed (${error})`);
      });
      const response = await page.goto(`${SITE}${path}`, { waitUntil: "load" });
      await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(250);
      const status = response?.status() ?? 0;
      const expected = path === "/no-such-page/" ? 404 : 200;
      if (status !== expected) problems.push(`${where}: answered ${status}, not ${expected}`);
      const violations = await page.evaluate(() => window.__violations ?? []);
      for (const v of [...violations, ...seen]) problems.push(`${where}: ${v}`);
      const stamped = await page.evaluate(() => document.head.querySelector('meta[http-equiv="Content-Security-Policy"]') !== null);
      if (!stamped) problems.push(`${where}: no policy in the page`);
      if (shots) {
        const name = path === "/" ? "home" : path.replaceAll("/", "-").replace(/^-|-$/g, "");
        await page.screenshot({ path: join(shots, `${width}-${name}.png`), fullPage: true });
      }
      loads += 1;
      await page.close();
    }
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}

console.log(`check_site: ${pages.length} pages at ${WIDTHS.join(" and ")} px, ${loads} loads, ${explorerReads} explorer reads answered here`);
if (problems.length > 0) {
  for (const p of [...new Set(problems)]) console.error(`  - ${p}`);
  console.error(`check_site: ${new Set(problems).size} problems`);
  process.exit(1);
}
console.log("check_site: no policy violation, no script error, no request to any host but the site and the explorer");
