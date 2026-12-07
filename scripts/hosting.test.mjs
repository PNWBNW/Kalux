// Tests of the hosting scripts (deploy-once 3.9 and section 7, slice S7). Run from the repository
// root: pnpm exec vitest run --dir scripts
// They read the real vercel.json, chain's real explorer origin and the real route folder; the
// exports they check are written here, small, into a temporary folder.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { EXPLORER_ORIGINS } from "../packages/chain/src/networks";
import {
  BUILDS,
  LANDING_ROUTES,
  VERCEL_FILE,
  checkHtml,
  checkLanding,
  checkOutput,
  checkPolicy,
  checkRoot,
  checkServedHeaders,
  checkVercel,
  deadLinks,
  explorerOrigins,
  filesUnder,
  headerPolicy,
  headersFor,
  importsOf,
  inlineScripts,
  landingRouteFiles,
  pagePolicy,
  parsePolicy,
  routeFiles,
  routeOf,
  scriptHash,
  servedPaths,
  stampHtml,
  stampedPolicy,
} from "./site_policy.mjs";

const vercel = JSON.parse(readFileSync(VERCEL_FILE, "utf8"));
const temp = mkdtempSync(join(tmpdir(), "kalux-hosting-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

/** A folder holding the given files, under the temporary folder. */
let made = 0;
function folder(files) {
  made += 1;
  const dir = join(temp, String(made));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

// A page as Next.js exports one: the charset first, a theme script, a file script, a payload.
const PAGE = [
  '<!DOCTYPE html><html lang="en"><head><meta charSet="utf-8"/>',
  "<script>document.documentElement.dataset.theme='light'</script>",
  '<script src="/_next/static/chunks/a.js" async=""></script>',
  "<title>Sample</title></head><body><main id=\"main\"><a href=\"/\">Home</a></main>",
  '<script>(self.__next_f=self.__next_f||[]).push([0])</script></body></html>',
].join("");
const PAGE_BARE = PAGE.replace('<meta charSet="utf-8"/>', "");

describe("the explorer origin", () => {
  it("is read from chain's configuration, the same list chain exports", () => {
    expect(explorerOrigins()).toEqual([...EXPLORER_ORIGINS]);
  });

  it("refuses a list it cannot read as written", () => {
    expect(() => explorerOrigins('const EXPLORER_ORIGIN = "https://a.example";\nexport const EXPLORER_ORIGINS: readonly string[] = [EXPLORER_ORIGIN, "https://b.example"];')).toThrow();
    expect(() => explorerOrigins('const EXPLORER_ORIGIN = "http://a.example";\nexport const EXPLORER_ORIGINS: readonly string[] = [EXPLORER_ORIGIN];')).toThrow();
    expect(() => explorerOrigins('const EXPLORER_ORIGIN = "https://a.example/v2";\nexport const EXPLORER_ORIGINS: readonly string[] = [EXPLORER_ORIGIN];')).toThrow();
    expect(() => explorerOrigins("nothing here")).toThrow();
  });
});

describe("stamping a page", () => {
  it("puts the policy first in <head>, after the charset, naming every inline script by hash", () => {
    const stamped = stampHtml(PAGE);
    expect(stamped.startsWith('<!DOCTYPE html><html lang="en"><head><meta charSet="utf-8"/><meta http-equiv="Content-Security-Policy" content="')).toBe(true);
    const scripts = parsePolicy(stampedPolicy(stamped)).get("script-src");
    expect(inlineScripts(PAGE)).toHaveLength(2);
    for (const text of inlineScripts(PAGE)) expect(scripts).toContain(scriptHash(text));
    expect(scripts[0]).toBe("'self'");
    expect(scripts).toHaveLength(3);
    expect(checkHtml(stamped)).toEqual([]);
  });

  it("puts the policy first in <head> when the page has no charset", () => {
    const stamped = stampHtml(PAGE_BARE);
    expect(stamped).toContain('<head><meta http-equiv="Content-Security-Policy"');
    expect(checkHtml(stamped)).toEqual([]);
  });

  it("gives the same page when stamped twice", () => {
    expect(stampHtml(stampHtml(PAGE))).toBe(stampHtml(PAGE));
  });

  it("hashes the text exactly as written", () => {
    expect(scriptHash("")).toBe("'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='");
  });

  it("writes connect-src as the site and chain's explorer origins, and never allows eval or inline scripts", () => {
    const policy = parsePolicy(pagePolicy([scriptHash("x")]));
    expect(policy.get("connect-src")).toEqual(["'self'", ...EXPLORER_ORIGINS]);
    expect(policy.get("script-src")).not.toContain("'unsafe-inline'");
    for (const sources of policy.values()) {
      expect(sources).not.toContain("'unsafe-eval'");
      expect(sources).not.toContain("'wasm-unsafe-eval'");
    }
  });

  it("fails a page with an inline script added after stamping", () => {
    const tampered = stampHtml(PAGE).replace("</body>", "<script>alert(1)</script></body>");
    expect(checkHtml(tampered).join("\n")).toMatch(/an inline script is not in the policy/);
  });

  it("fails a page with no policy, two policies, or a policy that is not first", () => {
    expect(checkHtml(PAGE).join("\n")).toMatch(/not the first element/);
    const stamped = stampHtml(PAGE);
    const meta = /<meta http-equiv="Content-Security-Policy" content="[^"]*">/.exec(stamped)[0];
    expect(checkHtml(stamped.replace("</head>", `${meta}</head>`)).join("\n")).toMatch(/2 policies/);
    const moved = stamped.replace(meta, "").replace("<title>", `${meta}<title>`);
    expect(checkHtml(moved).join("\n")).toMatch(/not the first element/);
  });

  it("fails a page with an inline event handler", () => {
    expect(checkHtml(stampHtml(PAGE.replace("<main id", '<main onclick="x()" id'))).join("\n")).toMatch(/inline event handler/);
  });

  it("fails a policy that allows eval, WebAssembly eval, inline scripts, any host or another connect-src", () => {
    const good = pagePolicy([scriptHash("x")]);
    expect(checkPolicy(good)).toEqual([]);
    expect(checkPolicy(good.replace("script-src 'self'", "script-src 'self' 'unsafe-eval'")).join("\n")).toMatch(/unsafe-eval/);
    expect(checkPolicy(good.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'")).join("\n")).toMatch(/wasm-unsafe-eval/);
    expect(checkPolicy(good.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")).join("\n")).toMatch(/unsafe-inline/);
    expect(checkPolicy(good.replace("img-src 'self'", "img-src 'self' https:")).join("\n")).toMatch(/whole scheme/);
    expect(checkPolicy(good.replace("connect-src 'self'", "connect-src 'self' wss://relay.example")).join("\n")).toMatch(/connect-src/);
    expect(checkPolicy(good.replace("connect-src 'self'", "connect-src *")).join("\n")).toMatch(/any host/);
  });
});

describe("an export folder", () => {
  const exported = ["index.html", "404.html", "jobs/index.html", "jobs/index.txt", "_next/static/chunks/a.js", "_next/static/chunks/a.css", "_next/static/media/a.woff2", "favicon.svg", "icon-192.png"];

  it("passes when it holds only what a static export writes", () => {
    expect(checkOutput(exported)).toEqual([]);
  });

  it("fails with a server function, an api/ folder, middleware, a source map or no index", () => {
    expect(checkOutput([...exported, "api/hello.js"]).join("\n")).toMatch(/api\/ folder/);
    expect(checkOutput([...exported, "functions/a.func/index.js"]).join("\n")).toMatch(/server function/);
    expect(checkOutput([...exported, "middleware.js"]).join("\n")).toMatch(/middleware/);
    expect(checkOutput([...exported, "_next/static/chunks/a.js.map"]).join("\n")).toMatch(/not a file a static export writes/);
    expect(checkOutput(exported.filter((f) => f !== "index.html")).join("\n")).toMatch(/no index.html/);
  });

  it("finds a link to a page the build does not hold", () => {
    const dir = folder({ "index.html": '<a href="/jobs/#id=1">j</a><a href="/directory/">d</a><link href="/favicon.svg"/>', "jobs/index.html": "", "favicon.svg": "" });
    expect(deadLinks(dir, filesUnder(dir))).toEqual(["index.html: links to /directory/, which this build does not hold"]);
  });
});

describe("the repository root", () => {
  it("holds no api/ folder", () => {
    expect(checkRoot()).toEqual([]);
  });

  it("fails with an api/ folder", () => {
    const dir = folder({ "api/hello.js": "export default () => {}" });
    expect(checkRoot(dir).join("\n")).toMatch(/api\/ folder at the repository root/);
  });
});

describe("vercel.json", () => {
  it("passes every check", () => {
    expect(checkVercel(vercel)).toEqual([]);
  });

  it("sends the header policy with connect-src equal to chain's explorer origins", () => {
    const every = vercel.headers.find((r) => r.source === "/(.*)");
    const csp = every.headers.find((h) => h.key === "Content-Security-Policy").value;
    expect(csp).toBe(headerPolicy());
    expect(parsePolicy(csp).get("connect-src")).toEqual(["'self'", ...EXPLORER_ORIGINS]);
    expect(parsePolicy(csp).get("frame-ancestors")).toEqual(["'none'"]);
  });

  it("sends every header of the design on every path", () => {
    const keys = headersFor("/jobs/", vercel).map((h) => h.key);
    for (const key of ["Content-Security-Policy", "Referrer-Policy", "X-Content-Type-Options", "X-Frame-Options", "Cross-Origin-Opener-Policy", "Cross-Origin-Resource-Policy", "Strict-Transport-Security", "Permissions-Policy", "Cache-Control"]) {
      expect(keys).toContain(key);
    }
  });

  it("gives each sample path exactly one Cache-Control, hashed files for good and pages never", () => {
    const cache = (path) => headersFor(path, vercel).filter((h) => h.key === "Cache-Control").map((h) => h.value);
    expect(cache("/")).toEqual(["public, max-age=0, must-revalidate"]);
    expect(cache("/jobs/")).toEqual(["public, max-age=0, must-revalidate"]);
    expect(cache("/_next/static/chunks/a.js")).toEqual(["public, max-age=31536000, immutable"]);
  });

  it("builds one of the two builds, the landing-only one first (decision D11 C)", () => {
    expect(vercel.buildCommand).toBe(BUILDS.landing.buildCommand);
    expect(vercel.outputDirectory).toBe(BUILDS.landing.outputDirectory);
    expect(checkVercel({ ...vercel, ...BUILDS.full })).toEqual([]);
    expect(checkVercel({ ...vercel, buildCommand: BUILDS.full.buildCommand }).join("\n")).toMatch(/not one of the two builds/);
  });

  it("fails a second Cache-Control rule over the same path", () => {
    const doubled = { ...vercel, headers: [...vercel.headers, { source: "/(.*)", headers: [{ key: "Cache-Control", value: "no-store" }] }] };
    expect(checkVercel(doubled).join("\n")).toMatch(/gets 2 Cache-Control headers/);
  });

  it("fails anything that would run on a server, and a framework", () => {
    for (const key of ["rewrites", "redirects", "functions", "routes", "middleware"]) {
      expect(checkVercel({ ...vercel, [key]: [] }).join("\n"), key).toMatch(/files only/);
    }
    expect(checkVercel({ ...vercel, framework: "nextjs" }).join("\n")).toMatch(/framework/);
  });

  it("fails a missing or changed header", () => {
    const without = { ...vercel, headers: vercel.headers.map((r) => ({ ...r, headers: r.headers.filter((h) => h.key !== "Referrer-Policy") })) };
    expect(checkVercel(without).join("\n")).toMatch(/Referrer-Policy on every path is missing/);
    const loose = JSON.parse(JSON.stringify(vercel).replace("connect-src 'self'", "connect-src 'self' https://other.example"));
    expect(checkVercel(loose).join("\n")).toMatch(/Content-Security-Policy on every path/);
  });

  it("fails a fourth rule, however narrow, that loosens the policy, caches pages for good or allows framing", () => {
    const loose = {
      source: "/directory/(.*)",
      headers: [
        { key: "Content-Security-Policy", value: "default-src *; script-src * 'unsafe-inline' 'unsafe-eval'; frame-ancestors *" },
        { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        { key: "X-Frame-Options", value: "ALLOWALL" },
      ],
    };
    const text = checkVercel({ ...vercel, headers: [...vercel.headers, loose] }).join("\n");
    expect(text).toMatch(/not exactly 3 rules/);
    expect(text).toMatch(/\/directory\/ gets 2 content-security-policy headers/);
    expect(text).toMatch(/\/directory\/ gets 2 Cache-Control headers/);
    const cors = { source: "/directory/(.*)", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] };
    expect(checkVercel({ ...vercel, headers: [...vercel.headers, cors] }).join("\n")).toMatch(/not exactly 3 rules/);
  });

  it("fails the three rules out of order, a header added to a rule, a rule with a condition", () => {
    const [every, hashed, rest] = vercel.headers;
    expect(checkVercel({ ...vercel, headers: [hashed, every, rest] }).join("\n")).toMatch(/not exactly 3 rules, in this order/);
    const more = { ...every, headers: [...every.headers, { key: "Access-Control-Allow-Origin", value: "*" }] };
    expect(checkVercel({ ...vercel, headers: [more, hashed, rest] }).join("\n")).toMatch(/sends .*Access-Control-Allow-Origin.*, not exactly/);
    const pages = { ...rest, headers: [...rest.headers, { key: "X-Frame-Options", value: "SAMEORIGIN" }] };
    expect(checkVercel({ ...vercel, headers: [every, hashed, pages] }).join("\n")).toMatch(/not only Cache-Control/);
    const when = { ...hashed, has: [{ type: "header", key: "x" }] };
    expect(checkVercel({ ...vercel, headers: [every, when, rest] }).join("\n")).toMatch(/holds has/);
  });

  it("fails any top-level key it does not name, such as \"public\", \"github\" or \"images\"", () => {
    for (const [key, value] of [["public", true], ["github", { enabled: true }], ["images", { sizes: [1] }], ["regions", ["iad1"]]]) {
      expect(checkVercel({ ...vercel, [key]: value }).join("\n"), key).toMatch(new RegExp(`"${key}" is set`));
    }
  });

  it("gives every path an export serves each header once, and pages and files outside /_next/static/ no lasting cache", () => {
    const files = ["index.html", "404.html", "jobs/index.html", "jobs/index.txt", "_next/static/chunks/a.js", "favicon.svg"];
    const paths = servedPaths(files);
    expect(paths).toEqual(expect.arrayContaining(["/", "/404/", "/404.html", "/jobs/", "/jobs/index.txt", "/_next/static/chunks/a.js", "/favicon.svg"]));
    expect(checkServedHeaders(paths, vercel)).toEqual([]);
    // A rule over a path no sample names is still caught once the export holds that path.
    const odd = { ...vercel, headers: [...vercel.headers, { source: "/jobs/index.txt", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] }] };
    const text = checkServedHeaders(paths, odd).join("\n");
    expect(text).toMatch(/\/jobs\/index.txt gets 2 Cache-Control headers/);
    expect(text).toMatch(/\/jobs\/index.txt is sent Cache-Control "public, max-age=31536000, immutable"/);
  });

  it("refuses a source with a named parameter, which it cannot match", () => {
    const named = { ...vercel, headers: [...vercel.headers, { source: "/:path*", headers: [] }] };
    expect(checkVercel(named).join("\n")).toMatch(/named parameter/);
  });
});

describe("the landing-only build (decision D11 C)", () => {
  const routes = routeFiles();

  it("keeps the landing page and the page for a wrong address, and no route of the app", () => {
    const kept = landingRouteFiles(routes);
    expect(kept).toContain("app/page.tsx");
    expect(kept).toContain("app/not-found.tsx");
    expect(kept.some((f) => f.startsWith("app/(app)/"))).toBe(false);
    expect(routes.some((f) => f.startsWith("app/(app)/"))).toBe(true);
    expect(LANDING_ROUTES).toContain("app/(landing)/**");
    expect(landingRouteFiles(["app/(landing)/terms/page.tsx", "app/(app)/jobs/page.tsx"])).toEqual(["app/(landing)/terms/page.tsx"]);
  });

  it("serves each page at its address, route groups left out", () => {
    expect(routeOf("app/page.tsx")).toBe("/");
    expect(routeOf("app/(app)/jobs/posting/page.tsx")).toBe("/jobs/posting/");
    expect(routeOf("app/(landing)/terms/page.tsx")).toBe("/terms/");
  });

  it("has no landing route that imports the chain, the wallet or the app's root", () => {
    const dir = folder({ "index.html": "<p>x</p>", "404.html": "" });
    expect(checkLanding(dir, filesUnder(dir), { routes })).toEqual([]);
    const read = (f) => (f === "app/page.tsx" ? 'import { NETWORKS } from "@kalux/chain";' : "");
    expect(checkLanding(dir, filesUnder(dir), { routes, read }).join("\n")).toMatch(/app\/page.tsx: a landing route reaches @kalux\/chain/);
    const wallet = (f) => (f === "app/not-found.tsx" ? "import { x } from '@kalux/wallet/src/a';" : "");
    expect(checkLanding(dir, filesUnder(dir), { routes, read: wallet }).join("\n")).toMatch(/reaches @kalux\/wallet/);
    const root = (f) => (f === "app/page.tsx" ? 'import { AppRoot } from "@/components/app/AppRoot";' : "");
    expect(checkLanding(dir, filesUnder(dir), { routes, read: root }).join("\n")).toMatch(/reaches components\/app\/AppRoot.ts, the signed-in app/);
  });

  it("follows imports from the landing routes and the root layout, any number of files away", () => {
    const dir = folder({ "index.html": "<p>x</p>", "404.html": "" });
    const files = {
      "app/page.tsx": 'import { A } from "@/components/landing/A";\nimport "./globals.css";',
      "components/landing/A.tsx": 'export { B } from "./B";',
      "components/landing/B.ts": 'import type { ListingKey } from "@kalux/chain";',
    };
    const read = (f) => files[f] ?? (f.startsWith("app/") ? "" : null);
    const text = checkLanding(dir, filesUnder(dir), { routes, read }).join("\n");
    expect(text).toMatch(/app\/page.tsx -> components\/landing\/A.tsx -> components\/landing\/B.ts: a landing route reaches @kalux\/chain/);
    const layout = { "app/layout.tsx": 'const W = await import("../components/app/Wallet");' };
    const fromLayout = (f) => layout[f] ?? (f === "components/app/Wallet.tsx" ? "" : f.startsWith("app/") ? "" : null);
    expect(checkLanding(dir, filesUnder(dir), { routes, read: fromLayout }).join("\n")).toMatch(/app\/layout.tsx: a landing route reaches components\/app\/Wallet.tsx/);
    const lost = (f) => (f === "app/page.tsx" ? 'import { X } from "../nowhere";' : f.startsWith("app/") ? "" : null);
    expect(checkLanding(dir, filesUnder(dir), { routes, read: lost }).join("\n")).toMatch(/imports ..\/nowhere, which this check cannot find/);
  });

  it("reads every form of import", () => {
    const text = [
      'import a from "a";',
      "import { b,\n  c } from 'b';",
      'import type { T } from "t";',
      'import "side";',
      'export * from "re";',
      'export { d } from "d";',
      'const e = await import("dyn");',
      'const s = "import x from y";',
    ].join("\n");
    expect(importsOf(text)).toEqual(["a", "b", "t", "side", "re", "d", "dyn"]);
  });

  it("fails an output holding any program id", () => {
    for (const id of ["kalux_names_v1", "kalux_jobs_v1", "kalux_cards_v2"]) {
      const dir = folder({ "index.html": "<p>x</p>", "404.html": "", "_next/static/chunks/a.js": `var p="${id}.aleo";` });
      expect(checkLanding(dir, filesUnder(dir), { routes, read: () => "" }).join("\n"), id).toMatch(new RegExp(`a.js: holds ${id}`));
    }
  });

  it("fails an output holding a page of the app, or a link to one", () => {
    const withPage = folder({ "index.html": "", "404.html": "", "jobs/index.html": "" });
    expect(checkLanding(withPage, filesUnder(withPage), { routes, read: () => "" }).join("\n")).toMatch(/jobs\/index.html: not a landing page/);
    const withLink = folder({ "index.html": '<a href="/directory/">d</a>', "404.html": "" });
    expect(checkLanding(withLink, filesUnder(withLink), { routes, read: () => "" }).join("\n")).toMatch(/links to \/directory\//);
  });
});
