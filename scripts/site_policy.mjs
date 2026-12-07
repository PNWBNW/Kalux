// The site's content security policy and host settings, in one place, for the scripts that build,
// stamp, check and serve the static export (deploy-once 3.9, slice S7):
//
//   stamp_csp.mjs      writes the per-page policy into every exported page, then checks them
//   check_hosting.mjs  checks vercel.json, the repository root and an export folder
//   build_landing.mjs  builds the landing-only export (decision D11 C) and checks it
//   check_site.mjs     loads every page in headless Chromium under vercel.json's headers
//   hosting.test.mjs   the tests of all of the above
//
// Standard library only: the repository has no build step for its scripts. The explorer's origin
// is read from chain's configuration (packages/chain/src/networks.ts), so the policy cannot name a
// host the app does not read from; hosting.test.mjs checks the reading against chain's own export.

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const NETWORKS_FILE = join(ROOT, "packages", "chain", "src", "networks.ts");
export const VERCEL_FILE = join(ROOT, "vercel.json");
export const APP_DIR = join(ROOT, "app");
export const ROUTES_DIR = join(APP_DIR, "src", "app");

/** Where each build writes its export, relative to the repository root. */
export const FULL_OUT = "app/out";
export const LANDING_OUT = "app/out-landing";

/**
 * The two ways vercel.json may build the site. The landing-only build goes first (D11 C); the
 * whole site replaces it once the programs are deployed, by changing these two lines of vercel.json.
 */
export const BUILDS = {
  landing: { buildCommand: `node scripts/build_landing.mjs && node scripts/stamp_csp.mjs ${LANDING_OUT}`, outputDirectory: LANDING_OUT },
  full: { buildCommand: `pnpm build && node scripts/stamp_csp.mjs ${FULL_OUT}`, outputDirectory: FULL_OUT },
};
export const INSTALL_COMMAND = "pnpm install --frozen-lockfile";

/**
 * The routes the landing-only build keeps, as Next.js's `--debug-build-paths` reads them (relative
 * to app/src, "app/" being the route folder): the landing page, the page for a wrong address, and
 * anything put in the route group "(landing)", which is where the landing page's legal pages go
 * when they are written. Nothing under "(app)", whose layout mounts the signed-in app and reads
 * the chain, is built.
 */
export const LANDING_ROUTES = ["app/page.tsx", "app/not-found.tsx", "app/(landing)/**"];

/**
 * The origins the app reads the chain from, as chain's configuration writes them: the constant
 * `EXPLORER_ORIGIN` and the list `EXPLORER_ORIGINS` built from it. Anything else in that list, or
 * an origin that is not plain https, throws: the policy is then written by hand, here, on purpose.
 */
export function explorerOrigins(text = readFileSync(NETWORKS_FILE, "utf8")) {
  const constant = /^const EXPLORER_ORIGIN = "([^"]+)";$/m.exec(text);
  const list = /^export const EXPLORER_ORIGINS: readonly string\[\] = \[([^\]]*)\];$/m.exec(text);
  if (!constant || !list) throw new Error("site_policy: EXPLORER_ORIGIN or EXPLORER_ORIGINS is not where it was in packages/chain/src/networks.ts");
  const names = list[1].split(",").map((s) => s.trim()).filter(Boolean);
  if (names.length !== 1 || names[0] !== "EXPLORER_ORIGIN") throw new Error("site_policy: EXPLORER_ORIGINS holds something other than EXPLORER_ORIGIN; read it here by hand");
  const origin = constant[1];
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.origin !== origin) throw new Error(`site_policy: ${origin} is not a plain https origin`);
  return [origin];
}

/** A script's hash as a policy source: SHA-256 of its text exactly as written in the page. */
export function scriptHash(text) {
  return `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`;
}

const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;

/** Every inline script of a page (a script element with no src), with its text as written. */
export function inlineScripts(html) {
  const found = [];
  for (const m of html.matchAll(SCRIPT)) {
    if (/\ssrc\s*=/i.test(` ${m[1]}`)) continue;
    found.push(m[2]);
  }
  return found;
}

// Directives both policies share, after script-src. connect-src is the site and the explorer only.
function sharedDirectives(origins) {
  return [
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    ["connect-src 'self'", ...origins].join(" "),
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ];
}

/**
 * The policy written into each page. The browser enforces it together with the header's
 * (vercel.json), so a script runs only if both allow it: here, scripts come from the site's own
 * files or match one of this page's hashes, and nothing allows 'unsafe-inline', 'unsafe-eval' or
 * 'wasm-unsafe-eval'. Directives a <meta> cannot carry (frame-ancestors) are in the header only,
 * and so is upgrade-insecure-requests.
 */
export function pagePolicy(hashes, origins = explorerOrigins()) {
  const scripts = [...new Set(hashes)].sort();
  return ["default-src 'self'", ["script-src 'self'", ...scripts].join(" "), ...sharedDirectives(origins)].join("; ");
}

/**
 * The policy sent as a header on every response (vercel.json), the outer of the two. Its
 * 'unsafe-inline' for scripts grants nothing the page's own policy does not: a script must pass
 * both, and the page's names each inline script by hash.
 */
export function headerPolicy(origins = explorerOrigins()) {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    ...sharedDirectives(origins),
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

/** Every header vercel.json must send, by path pattern. */
export function expectedHeaders(origins = explorerOrigins()) {
  return {
    every: {
      "Content-Security-Policy": headerPolicy(origins),
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=()",
    },
    hashed: { source: "/_next/static/(.*)", value: "public, max-age=31536000, immutable" },
    rest: { source: "/((?!_next/static/).*)", value: "public, max-age=0, must-revalidate" },
  };
}

const META_START = '<meta http-equiv="Content-Security-Policy" content="';
const META = /<meta http-equiv="Content-Security-Policy" content="[^"]*"\s*\/?>/gi;

/** The policy written in a page's meta, or null. */
export function stampedPolicy(html) {
  const m = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"\s*\/?>/i.exec(html);
  return m ? m[1].replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&") : null;
}

const CHARSET = /^<meta charSet="utf-8"\s*\/?>/i;

/**
 * Where the policy goes: first in <head>, after the charset declaration when the page starts with
 * one (that declaration must sit in the first 1,024 bytes, and it loads nothing). Null when the
 * page has no <head>.
 */
function policyPlace(html) {
  const head = /<head\b[^>]*>/i.exec(html);
  if (!head) return null;
  const at = head.index + head[0].length;
  const charset = CHARSET.exec(html.slice(at));
  return at + (charset ? charset[0].length : 0);
}

/**
 * The page with its policy as the first element of <head> (after the charset declaration). A
 * policy stamped before is taken out first, so stamping twice gives the same page.
 */
export function stampHtml(html, origins = explorerOrigins()) {
  const clean = html.replace(META, "");
  const at = policyPlace(clean);
  if (at === null) throw new Error("no <head> element");
  const policy = pagePolicy(inlineScripts(clean).map(scriptHash), origins);
  return `${clean.slice(0, at)}${META_START}${policy}">${clean.slice(at)}`;
}

/** Directive name to its sources. */
export function parsePolicy(policy) {
  const out = new Map();
  for (const part of policy.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/).filter(Boolean);
    if (name) out.set(name.toLowerCase(), sources);
  }
  return out;
}

const NEVER = ["'unsafe-eval'", "'wasm-unsafe-eval'", "'unsafe-hashes'", "'strict-dynamic'"];

/** What is wrong with a policy, as either one is written; an empty list when nothing is. */
export function checkPolicy(policy, origins = explorerOrigins(), { header = false } = {}) {
  const problems = [];
  const directives = parsePolicy(policy);
  for (const [name, sources] of directives) {
    for (const bad of NEVER) if (sources.includes(bad)) problems.push(`${name} allows ${bad}`);
    if (sources.includes("*") || sources.some((s) => /^(?:https?|data|blob|wss?):$/.test(s) && !(name === "img-src" && /^(?:data|blob):$/.test(s)))) {
      problems.push(`${name} allows a whole scheme or any host`);
    }
  }
  const scripts = directives.get("script-src") ?? [];
  if (header) {
    if (scripts.join(" ") !== "'self' 'unsafe-inline'") problems.push(`the header's script-src is "${scripts.join(" ")}", not 'self' 'unsafe-inline'`);
    if ((directives.get("frame-ancestors") ?? []).join(" ") !== "'none'") problems.push("frame-ancestors is not 'none'");
  } else {
    if (scripts.includes("'unsafe-inline'")) problems.push("script-src allows 'unsafe-inline'");
    if (scripts[0] !== "'self'" || scripts.slice(1).some((s) => !s.startsWith("'sha256-"))) problems.push(`script-src is not 'self' and hashes: ${scripts.join(" ")}`);
  }
  const connect = (directives.get("connect-src") ?? []).join(" ");
  if (connect !== ["'self'", ...origins].join(" ")) problems.push(`connect-src is "${connect}", not 'self' and the explorer`);
  for (const [name, value] of [["default-src", "'self'"], ["object-src", "'none'"], ["base-uri", "'none'"], ["form-action", "'none'"], ["frame-src", "'none'"]]) {
    if ((directives.get(name) ?? []).join(" ") !== value) problems.push(`${name} is not ${value}`);
  }
  return problems;
}

/** What is wrong with one stamped page; an empty list when nothing is. */
export function checkHtml(html, origins = explorerOrigins()) {
  const problems = [];
  const at = policyPlace(html);
  if (at === null) return ["no <head> element"];
  if (!html.slice(at).startsWith(META_START)) problems.push("the policy is not the first element of <head>");
  const all = html.match(META) ?? [];
  if (all.length !== 1) problems.push(`${all.length} policies in the page, not one`);
  const policy = stampedPolicy(html);
  if (!policy) return [...problems, "no policy"];
  const scripts = parsePolicy(policy).get("script-src") ?? [];
  for (const text of inlineScripts(html)) {
    const hash = scriptHash(text);
    if (!scripts.includes(hash)) problems.push(`an inline script is not in the policy (${hash}: ${text.slice(0, 60)})`);
  }
  // Inline event handlers would need 'unsafe-hashes'; the export has none, and none may appear.
  if (/<[a-z][^>]*\son[a-z]+\s*=/i.test(html.replace(SCRIPT, ""))) problems.push("an inline event handler (on...=) in the markup");
  return [...problems, ...checkPolicy(policy, origins)];
}

/** Every file under a folder, as paths relative to it with "/" between parts. */
export function filesUnder(dir) {
  const out = [];
  const walk = (at) => {
    for (const name of readdirSync(at)) {
      const path = join(at, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push(relative(dir, path).split(sep).join("/"));
    }
  };
  walk(dir);
  return out.sort();
}

// What a Next.js static export of this app holds: pages, the router's payloads, scripts, styles,
// fonts and images. Anything else (a server function, a source map, a file with no type) fails.
const EXPORTED = /\.(?:html|txt|js|css|woff2|png|svg|ico|webmanifest)$/;

/** What is wrong with an export folder as a whole: files no static export writes, server code. */
export function checkOutput(files) {
  const problems = [];
  for (const file of files) {
    const top = file.split("/")[0];
    if (top === "api") problems.push(`${file}: an api/ folder in the output (a host may run it as a server function)`);
    if (/(?:^|\/)(?:functions|\.vercel)\//.test(file) || /\.func(?:\/|$)/.test(file)) problems.push(`${file}: server function output`);
    if (/(?:^|\/)_?middleware\.[a-z]+$/.test(file)) problems.push(`${file}: middleware`);
    if (!EXPORTED.test(file)) problems.push(`${file}: not a file a static export writes`);
  }
  if (!files.includes("index.html")) problems.push("no index.html");
  if (!files.includes("404.html")) problems.push("no 404.html");
  return problems;
}

/**
 * What is wrong with the repository root as a host sees it: a host builds server functions from an
 * `api/` folder there whatever vercel.json says, so none may exist.
 */
export function checkRoot(root = ROOT) {
  return existsSync(join(root, "api")) ? ["an api/ folder at the repository root (a host builds server functions from it)"] : [];
}

/**
 * Where a link inside the site leads in an export: "/a/" is "a/index.html", "/a.svg" is "a.svg".
 * The fragment and the query are left off. Null for a link that is not to this site.
 */
export function linkedFile(href) {
  if (!href.startsWith("/") || href.startsWith("//")) return null;
  const path = decodeURIComponent(href.split("#")[0].split("?")[0]);
  if (path.endsWith("/")) return `${path.slice(1)}index.html`;
  return path.slice(1);
}

/** Every link and source in a page that points inside the site. */
export function siteLinks(html) {
  return [...html.matchAll(/\s(?:href|src)="(\/[^"]*)"/g)].map((m) => m[1].replaceAll("&amp;", "&")).filter((h) => !h.startsWith("//"));
}

/** Each page that links to a file the export does not hold. */
export function deadLinks(dir, files) {
  const have = new Set(files);
  const problems = [];
  for (const page of files.filter((f) => f.endsWith(".html"))) {
    for (const href of siteLinks(readFileSync(join(dir, page), "utf8"))) {
      const file = linkedFile(href);
      if (file !== null && file !== "" && !have.has(file)) problems.push(`${page}: links to ${href}, which this build does not hold`);
    }
  }
  return [...new Set(problems)];
}

/** A program id of this app's, which the landing-only build must never hold (D11 C). */
export const PROGRAM_ID = /kalux_[a-z0-9_]*_v[0-9]+/;

/** Each file of an export that holds a program id, with the first id found. */
export function programIdsIn(dir, files) {
  const found = [];
  for (const file of files) {
    const m = PROGRAM_ID.exec(readFileSync(join(dir, file), "latin1"));
    if (m) found.push(`${file}: holds ${m[0]}`);
  }
  return found;
}

/** Every route file under app/src/app, as paths relative to app/src ("app/(app)/jobs/page.tsx"). */
export function routeFiles(routesDir = ROUTES_DIR) {
  return filesUnder(routesDir).filter((f) => /\.(?:tsx|ts|jsx|js|mdx)$/.test(f) && !/\.test\./.test(f)).map((f) => `app/${f}`);
}

/** A `--debug-build-paths` pattern as a regular expression: "**" any depth, "*" one part. */
export function routePattern(pattern) {
  let out = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const c = pattern[i];
    if (c === "*" && pattern[i + 1] === "*") {
      out += ".*";
      i += 1;
    } else if (c === "*") out += "[^/]*";
    else out += c.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

/** The route files the landing-only build keeps. */
export function landingRouteFiles(files = routeFiles()) {
  const patterns = LANDING_ROUTES.map(routePattern);
  return files.filter((f) => patterns.some((p) => p.test(f)));
}

/** The address a page file is served at: route groups "(x)" are not part of it. */
export function routeOf(pageFile) {
  const parts = pageFile.replace(/^app\//, "").split("/").slice(0, -1).filter((p) => !/^\(.*\)$/.test(p));
  return parts.length === 0 ? "/" : `/${parts.join("/")}/`;
}

/** The exported page for an address: "/" is "index.html", "/a/" is "a/index.html". */
export function pageFileFor(route) {
  return route === "/" ? "index.html" : `${route.slice(1)}index.html`;
}

// The pages Next.js writes for a wrong address in any build.
const NOT_FOUND_PAGES = ["404.html", "404/index.html", "_not-found/index.html"];

// What no file the landing-only build compiles may import: the chain and the wallet, which carry
// the program ids, and the signed-in app's root. The packages below the chain (crypto, vault, core)
// never import either; scripts/check_boundaries.py holds them to that, so this check need not
// follow them.
const FORBIDDEN_PACKAGE = /^@kalux\/(?:chain|wallet)(?:\/|$)/;
const FORBIDDEN_FILE = /^components\/app\//;

// Every module a source file names: imports and re-exports (type-only ones too, so the rule has no
// exception to reason about), imports for effect only, and dynamic imports. A match inside a
// comment counts as well; that can only make the check stricter.
const IMPORT = /(?:^|[\s;}])(?:import|export)\s+(?:[^"';]*?\s+from\s+)?["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;

/** The modules a source file names, in order. */
export function importsOf(text) {
  return [...text.matchAll(IMPORT)].map((m) => m[1] ?? m[2]);
}

const SOURCE = /\.(?:[cm]?[jt]sx?)$/;
const EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs"];

/**
 * Where an import leads, as a path relative to app/src: a relative path from the importing file, or
 * "@/" for app/src itself, tried as written, with each extension, then as a folder's index. A
 * package name is returned as `{ bare }`; a file that is not source code (a style sheet) as
 * `{ asset }`; an import that leads nowhere as `{ missing }`.
 */
export function resolveImport(from, spec, read) {
  let base;
  if (spec.startsWith("./") || spec.startsWith("../")) base = posix.normalize(posix.join(posix.dirname(from), spec));
  else if (spec.startsWith("@/")) base = spec.slice(2);
  else return { bare: spec };
  for (const file of [base, ...EXTENSIONS.map((e) => `${base}${e}`), ...EXTENSIONS.map((e) => `${base}/index${e}`)]) {
    if (SOURCE.test(file) && read(file) !== null) return { file };
  }
  if (/\.[a-z0-9]+$/i.test(base) && !SOURCE.test(base)) return { asset: base };
  return { missing: base };
}

/** The files every page of any build compiles: the route folder's own top level (its layout). */
function rootRouteFiles(routes) {
  return routes.filter((f) => /^app\/[^/]+$/.test(f));
}

/**
 * Each way a landing route reaches the chain, the wallet or the app's root, following relative and
 * "@/" imports from every file the landing-only build compiles: the landing routes and the route
 * folder's top level (the root layout wraps every page). One problem per forbidden import, with
 * the chain of files that leads to it.
 */
export function landingImports(routes, read) {
  const problems = [];
  const from = new Map();
  const queue = [...new Set([...landingRouteFiles(routes), ...rootRouteFiles(routes)])];
  for (const f of queue) from.set(f, null);
  const trail = (f) => {
    const out = [];
    for (let at = f; at !== null; at = from.get(at)) out.unshift(at);
    return out.join(" -> ");
  };
  while (queue.length > 0) {
    const file = queue.shift();
    const text = read(file);
    if (text === null) {
      problems.push(`${trail(file)}: cannot be read`);
      continue;
    }
    for (const spec of importsOf(text)) {
      const to = resolveImport(file, spec, read);
      if (to.bare !== undefined) {
        if (FORBIDDEN_PACKAGE.test(to.bare)) problems.push(`${trail(file)}: a landing route reaches ${to.bare}`);
      } else if (to.missing !== undefined) {
        problems.push(`${trail(file)}: imports ${spec}, which this check cannot find`);
      } else if (to.file !== undefined) {
        if (FORBIDDEN_FILE.test(to.file)) problems.push(`${trail(file)}: a landing route reaches ${to.file}, the signed-in app`);
        if (!from.has(to.file)) {
          from.set(to.file, file);
          queue.push(to.file);
        }
      }
    }
  }
  return problems;
}

/** A source file under app/src, or null when there is none. */
function readSource(file) {
  try {
    return readFileSync(join(APP_DIR, "src", file), "utf8");
  } catch {
    return null;
  }
}

/**
 * What is wrong with a landing-only export (decision D11 C): a program id anywhere in it, a page
 * that is not a landing page (one of the signed-in app's), a link to a page it does not hold, or a
 * file the landing-only build compiles that reaches the chain, the wallet or the app's root through
 * its imports, however many files away. The output check proves the ids are absent from what was
 * built; the import check keeps the source from depending on the bundler to leave them out.
 */
export function checkLanding(dir, files, { routes = routeFiles(), read = readSource } = {}) {
  const problems = [...programIdsIn(dir, files)];
  const kept = landingRouteFiles(routes);
  const keptPages = new Set([...kept.filter((f) => /\/page\.[a-z]+$/.test(f)).map((f) => pageFileFor(routeOf(f))), ...NOT_FOUND_PAGES]);
  for (const page of files.filter((f) => f.endsWith(".html"))) {
    if (!keptPages.has(page)) problems.push(`${page}: not a landing page; the landing-only build holds only ${[...keptPages].join(", ")}`);
  }
  problems.push(...landingImports(routes, read));
  return [...problems, ...deadLinks(dir, files)];
}

/**
 * A vercel.json `source` as a regular expression. Only the forms this repository uses are read: a
 * path whose groups are written as regular expressions. A named parameter (":name") is refused, so
 * a new kind of rule cannot be matched wrongly here and pass.
 */
export function sourcePattern(source) {
  if (!source.startsWith("/")) throw new Error(`a source must start with "/": ${source}`);
  if (/:[A-Za-z_]/.test(source.replace(/\(\?[=!<]/g, ""))) throw new Error(`a named parameter is not read here: ${source}`);
  return new RegExp(`^${source}$`);
}

/** The headers vercel.json gives one path, each rule that matches, in order. */
export function headersFor(path, config) {
  const out = [];
  for (const rule of config.headers ?? []) {
    if (sourcePattern(rule.source).test(path)) for (const h of rule.headers) out.push({ key: h.key, value: h.value, source: rule.source });
  }
  return out;
}

/** Paths every check of vercel.json tries: pages, a hashed file, near misses of the hashed folder. */
export const SAMPLE_PATHS = ["/", "/jobs/", "/404.html", "/favicon.svg", "/_next/static/chunks/a.js", "/_next/static/media/a.woff2", "/_next/static-x/a.js", "/jobs/_next/static/a.js", "/jobs/__next._tree.txt", "/directory/", "/directory/listing/"];

/** The only keys vercel.json may hold. Anything else ("public", "github", "images", ...) fails. */
export const VERCEL_KEYS = ["$schema", "framework", "installCommand", "buildCommand", "outputDirectory", "cleanUrls", "trailingSlash", "headers"];

/** The header rules vercel.json holds, exactly these, in this order. */
export const EVERY_SOURCE = "/(.*)";

/**
 * What is wrong with the headers vercel.json gives each of these paths: each header exactly once,
 * every header of the design present, and Cache-Control for good under /_next/static/ only.
 */
export function checkServedHeaders(paths, config, origins = explorerOrigins()) {
  const want = expectedHeaders(origins);
  const problems = [];
  try {
    for (const rule of config.headers ?? []) sourcePattern(rule.source);
  } catch (e) {
    return [e.message];
  }
  for (const path of paths) {
    const headers = headersFor(path, config);
    const counts = new Map();
    for (const h of headers) counts.set(h.key.toLowerCase(), (counts.get(h.key.toLowerCase()) ?? 0) + 1);
    if ((counts.get("cache-control") ?? 0) !== 1) problems.push(`${path} gets ${counts.get("cache-control") ?? 0} Cache-Control headers, not one`);
    for (const [key, n] of counts) if (n > 1 && key !== "cache-control") problems.push(`${path} gets ${n} ${key} headers, not one`);
    for (const key of Object.keys(want.every)) if (!counts.has(key.toLowerCase())) problems.push(`${path} gets no ${key}`);
    const expected = path.startsWith("/_next/static/") ? want.hashed.value : want.rest.value;
    for (const h of headers) {
      if (h.key.toLowerCase() === "cache-control" && h.value !== expected) problems.push(`${path} is sent Cache-Control "${h.value}", not "${expected}"`);
    }
  }
  return problems;
}

/** What is wrong with vercel.json; an empty list when nothing is. */
export function checkVercel(config, origins = explorerOrigins()) {
  const problems = [];
  const want = expectedHeaders(origins);
  for (const key of Object.keys(config)) {
    if (!VERCEL_KEYS.includes(key)) problems.push(`"${key}" is set: vercel.json may hold only ${VERCEL_KEYS.join(", ")} (this site is files only)`);
  }
  if (config.framework !== null) problems.push('"framework" is not null: the host could build server code');
  if (config.cleanUrls !== true) problems.push('"cleanUrls" is not true');
  if (config.trailingSlash !== true) problems.push('"trailingSlash" is not true (the export writes folder/index.html)');
  if (config.installCommand !== INSTALL_COMMAND) problems.push(`"installCommand" is not "${INSTALL_COMMAND}"`);
  const build = Object.values(BUILDS).find((b) => b.buildCommand === config.buildCommand && b.outputDirectory === config.outputDirectory);
  if (!build) problems.push(`"buildCommand" and "outputDirectory" are not one of the two builds: ${JSON.stringify(BUILDS)}`);

  // Exactly three rules, in order: every header of the design on every path, then Cache-Control
  // split by the hashed folder. A rule holds a source and its headers only (no "has" or "missing").
  const rules = Array.isArray(config.headers) ? config.headers : [];
  const sources = [EVERY_SOURCE, want.hashed.source, want.rest.source];
  if (rules.length !== sources.length || rules.some((r, i) => r?.source !== sources[i])) {
    problems.push(`"headers" is not exactly ${sources.length} rules, in this order: ${sources.join(", ")} (it has ${rules.map((r) => r?.source).join(", ") || "none"})`);
  }
  for (const rule of rules) {
    const extra = Object.keys(rule ?? {}).filter((k) => k !== "source" && k !== "headers");
    if (extra.length > 0) problems.push(`the rule for "${rule.source}" holds ${extra.join(", ")}: a rule is a source and its headers only`);
    for (const h of Array.isArray(rule?.headers) ? rule.headers : []) {
      const odd = Object.keys(h).filter((k) => k !== "key" && k !== "value");
      if (odd.length > 0) problems.push(`a header of "${rule.source}" holds ${odd.join(", ")}`);
    }
  }
  const keysOf = (rule) => (Array.isArray(rule?.headers) ? rule.headers.map((h) => h.key) : []);
  const everyKeys = [...keysOf(rules[0])].sort();
  const wantKeys = Object.keys(want.every).sort();
  if (rules[0]?.source === EVERY_SOURCE && everyKeys.join("\n") !== wantKeys.join("\n")) {
    problems.push(`the rule for "${EVERY_SOURCE}" sends ${everyKeys.join(", ") || "nothing"}, not exactly ${wantKeys.join(", ")}`);
  }
  for (const rule of rules.slice(1, 3)) {
    if (keysOf(rule).join("\n") !== "Cache-Control") problems.push(`the rule for "${rule?.source}" sends ${keysOf(rule).join(", ") || "nothing"}, not only Cache-Control`);
  }

  const every = rules.find((r) => r?.source === EVERY_SOURCE);
  if (!every) problems.push(`no header rule for "${EVERY_SOURCE}"`);
  for (const [key, value] of Object.entries(want.every)) {
    const got = every?.headers?.find((h) => h.key === key)?.value;
    if (got !== value) problems.push(`${key} on every path is ${got === undefined ? "missing" : `"${got}"`}, not "${value}"`);
  }
  const csp = every?.headers?.find((h) => h.key === "Content-Security-Policy")?.value;
  if (csp) problems.push(...checkPolicy(csp, origins, { header: true }).map((p) => `the header policy: ${p}`));
  for (const { source, value } of [want.hashed, want.rest]) {
    const rule = rules.find((r) => r?.source === source);
    const got = rule?.headers?.find((h) => h.key === "Cache-Control")?.value;
    if (got !== value) problems.push(`Cache-Control on "${source}" is ${got === undefined ? "missing" : `"${got}"`}, not "${value}"`);
  }
  return [...problems, ...checkServedHeaders(SAMPLE_PATHS, config, origins)];
}

/**
 * Every path an export answers, as the host is asked for it: each file at its own path, a folder's
 * index.html at the folder ("/a/"), and, with cleanUrls, any other page without ".html" ("/404/").
 */
export function servedPaths(files) {
  const out = new Set(servedPages(files));
  for (const f of files) {
    out.add(`/${f}`);
    if (f.endsWith(".html") && !f.endsWith("index.html")) out.add(`/${f.slice(0, -".html".length)}/`);
  }
  return [...out].sort();
}

/** Each page an export serves, as the host is asked for it: "a/index.html" is "/a/". */
export function servedPages(files) {
  return files
    .filter((f) => f === "index.html" || f.endsWith("/index.html"))
    .map((f) => (f === "index.html" ? "/" : `/${f.slice(0, -"index.html".length)}`));
}
