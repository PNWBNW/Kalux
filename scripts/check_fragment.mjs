// Identifiers in the address, checked in a headless browser against the built site (app/out).
//
// NOT IN CI YET. The app's own tests have no browser, so they cannot run `useAddress`, which follows
// the address (app/src/components/address/useAddress.ts): they check its parts and each page
// rendered at a given address. This script checks `useAddress` itself. It is meant to join the
// hosting slice's headless-browser job (deploy-once S7) when that job exists; until then it runs
// only when someone runs it, and the repository has no browser dependency of its own.
//
//   pnpm build
//   NODE_PATH=<a folder with playwright in it> node scripts/check_fragment.mjs
//
// It serves app/out itself on 127.0.0.1, so nothing else needs to run. It needs the `playwright`
// package and its Chromium, found the way `require` finds them. It reads nothing but the built
// site: calls to the explorer are answered "null" here, and no wallet is used.
//
// What it holds, on the pages of a real build (no sample data):
//   - a profile opens the name after "#"; another name typed in the address bar, the router's own
//     navigation to the same page, Back and Forward each open that name with no reload;
//   - no request the browser makes to the site carries a name, a poster or an id;
//   - the skip link moves focus to the page's content and leaves the fragment alone;
//   - a posting's page reads a fragment added in place;
//   - a link with the identifiers in the query names nothing: the page says the link does not
//     name an item, and the address is left as it was given.
// The words it looks for are the pages' own (jobs/copy.ts, directory/copy.ts); if those change,
// change them here.

import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = fileURLToPath(new URL("../app/out/", import.meta.url));
const NO_POSTING = "This link does not name a posting";
const NO_NAME = "This link does not name a registered name";
const POSTER = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const ID = `5b${"5a".repeat(30)}`;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".txt": "text/plain", ".woff2": "font/woff2" };

if (!existsSync(join(OUT, "index.html"))) {
  console.error("check_fragment: app/out is not there. Run pnpm build first.");
  process.exit(2);
}
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)("playwright"));
} catch {
  console.error("check_fragment: the playwright package was not found (set NODE_PATH to a folder that holds it).");
  process.exit(2);
}

/** The built site, served as a static host would: a folder answers with its index.html. */
const asked = [];
const server = createServer((req, res) => {
  asked.push(req.url ?? "");
  const path = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
  let file = normalize(join(OUT, path));
  if (!file.startsWith(OUT.endsWith(sep) ? OUT : OUT + sep) && file + sep !== OUT) file = join(OUT, "404.html");
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) file = join(OUT, "404.html");
  res.writeHead(existsSync(file) && !file.endsWith("404.html") ? 200 : 404, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const SITE = `http://127.0.0.1:${server.address().port}`;

const problems = [];
let passed = 0;
const ok = (cond, what) => {
  if (cond) passed += 1;
  else problems.push(what);
  console.log(`${cond ? "ok  " : "FAIL"} ${what}`);
};

const browser = await chromium.launch();
async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  // Nothing leaves this machine: any call that is not to the built site is answered here.
  await context.route((url) => !url.href.startsWith(SITE), (route) => route.fulfill({ status: 200, contentType: "application/json", body: "null" }));
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e)));
  return page;
}
const mark = (page) => page.evaluate(() => (window.__kept = "same document"));
const kept = (page) => page.evaluate(() => window.__kept === "same document");
const where = (page) => page.evaluate(() => ({ search: location.search, hash: location.hash }));
const heading = (page) => page.locator("main h1").first().innerText().catch(() => "");
const main = (page) => page.evaluate(() => document.querySelector("main")?.innerText ?? "");
const shows = (page, name) => page.getByRole("heading", { name }).waitFor({ timeout: 8000 }).catch(() => {});
/** What the site was asked for since `from` that holds one of `values` before "#". */
const sent = (from, values) => asked.slice(from).filter((u) => values.some((v) => decodeURIComponent(u).includes(v)));

try {
  // ---- A profile: the name after "#", followed without a reload.
  {
    const page = await newPage();
    const from = asked.length;
    await page.goto(`${SITE}/profile/#name=sample-harbor-cafe`);
    await shows(page, "sample-harbor-cafe");
    ok((await heading(page)) === "sample-harbor-cafe", "profile: opens the name after #");
    await mark(page);
    await page.evaluate(() => (location.hash = "#name=river-bakery"));
    await shows(page, "river-bakery");
    ok((await heading(page)) === "river-bakery" && (await kept(page)), "profile: a name typed in the address bar opens that name, no reload");
    await page.evaluate(() => window.next.router.push("/profile/#name=north-clinic"));
    await shows(page, "north-clinic");
    ok((await heading(page)) === "north-clinic" && (await kept(page)), "profile: the router's own navigation to the same page opens that name, no reload");
    await page.goBack();
    await shows(page, "river-bakery");
    ok((await heading(page)) === "river-bakery" && (await kept(page)), "profile: Back opens the name before, no reload");
    await page.goForward();
    await shows(page, "north-clinic");
    ok((await heading(page)) === "north-clinic" && (await kept(page)), "profile: Forward opens the name after, no reload");
    const leaked = sent(from, ["sample-harbor-cafe", "river-bakery", "north-clinic"]);
    ok(leaked.length === 0, `profile: nothing the site was asked for carries a name (${leaked.join(", ") || "none"})`);

    // The skip link is the first stop of the Tab key.
    await page.keyboard.press("Tab");
    const first = await page.evaluate(() => document.activeElement?.getAttribute("href") ?? "");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    const after = await where(page);
    const focus = await page.evaluate(() => document.activeElement?.id ?? "");
    ok(first === "#main" && focus === "main" && after.hash === "#name=north-clinic", `profile: the skip link moves focus to the content and keeps the fragment (${first}, ${focus}, ${after.hash})`);
    ok((await heading(page)) === "north-clinic", "profile: still the same profile after skipping");
    ok(page.errors.length === 0, `profile: no script errors (${page.errors.join(" | ") || "none"})`);
    await page.context().close();
  }

  // ---- A profile named in the query names nothing, and the address is left alone.
  {
    const page = await newPage();
    await page.goto(`${SITE}/profile/?name=sample-harbor-cafe`);
    await page.getByText(NO_NAME).first().waitFor({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(600);
    const text = await main(page);
    const at = await where(page);
    ok(text.includes(NO_NAME) && (await heading(page)) !== "sample-harbor-cafe", "profile: a name in the query names nothing, and the page says so");
    ok(at.search === "?name=sample-harbor-cafe" && at.hash === "", `profile: the address is left as it was given (${at.search}${at.hash})`);
    await page.context().close();
  }

  // ---- A posting: no fragment, then a fragment added in place.
  {
    const page = await newPage();
    const from = asked.length;
    await page.goto(`${SITE}/jobs/posting/`);
    await page.getByText(NO_POSTING).first().waitFor({ timeout: 8000 }).catch(() => {});
    ok((await main(page)).includes(NO_POSTING), "posting: with nothing after # the page says the link names no posting");
    await mark(page);
    await page.evaluate(([p, i]) => (location.hash = `#poster=${p}&id=${i}`), [POSTER, ID]);
    await page.waitForFunction((words) => !(document.querySelector("main")?.innerText ?? "").includes(words), NO_POSTING, { timeout: 8000 }).catch(() => {});
    ok(!(await main(page)).includes(NO_POSTING) && (await kept(page)), "posting: a poster and id added after # are read, no reload");
    const leaked = sent(from, [POSTER, ID]);
    ok(leaked.length === 0, `posting: nothing the site was asked for carries the poster or the id (${leaked.join(", ") || "none"})`);
    ok(page.errors.length === 0, `posting: no script errors (${page.errors.join(" | ") || "none"})`);
    await page.context().close();
  }

  // ---- A posting named in the query names nothing, whether or not part of it is after "#".
  for (const [what, tail] of [
    ["the poster and id in the query", `?poster=${POSTER}&id=${ID}`],
    ["the poster in the query and the id after #", `?poster=${POSTER}#id=${ID}`],
  ]) {
    const page = await newPage();
    await page.goto(`${SITE}/jobs/posting/${tail}`);
    await page.getByText(NO_POSTING).first().waitFor({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(600);
    const at = await where(page);
    ok((await main(page)).includes(NO_POSTING), `posting: ${what} names nothing, and the page says so`);
    ok(`${at.search}${at.hash}` === tail, `posting: ${what}: the address is left as it was given`);
    await page.context().close();
  }

  // ---- The log-in page with a way back in the query: opens as the plain log-in page.
  {
    const page = await newPage();
    const back = encodeURIComponent(`/jobs/posting/#poster=${POSTER}&id=${ID}`);
    await page.goto(`${SITE}/login/?back=${back}`);
    await page.locator("main").first().waitFor({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(600);
    const at = await where(page);
    ok(at.search === `?back=${back}` && at.hash === "", "log-in: a way back in the query is left where it was, unread");
    ok(page.errors.length === 0, `log-in: no script errors (${page.errors.join(" | ") || "none"})`);
    await page.context().close();
  }
} finally {
  await browser.close();
  server.close();
}

console.log(`\ncheck_fragment: ${passed} passed, ${problems.length} failed`);
if (problems.length > 0) {
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
