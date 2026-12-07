import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type PostingId, parsePostingId } from "@kalux/core";
import { listingIdText, parseListingQuery } from "../../directory/directory";
import { DIRECTORY_PATHS, LISTING_KEYS, PROFILE_KEYS, listingHref, profileHref } from "../directory/paths";
import { parsePostingQuery } from "../jobs/board";
import { JOBS_PATHS, POSTING_KEYS, logInFor, postingHref, safeBack } from "../jobs/paths";
import { MESSAGES_PATHS, THREAD_KEYS, threadHref } from "../messages/copy";
import { POST_ID_KEYS, POST_PATHS, closeHref, editHref, postingIdIn } from "../post/paths";
import { REQUESTS_PATHS, REQUEST_KEYS, requestHref } from "../requests/copy";
import { PLACE_PATHS } from "../../account/setup";
import { ADDRESS_KEYS, type AddressKey, addressOf, fragmentHref, fragmentParams } from "./fragment";
import { appRoutes, filledInFolders, linkProblem, linkProblems } from "./test_support";
import { type AddressWindow, movedOn, watchAddress } from "./useAddress";
import { CREDENTIALS_PATHS, VOUCH_KEYS, vouchHref } from "../credentials/copy";
import { HELD_PATHS, showHref } from "../credentials/held_copy";
import { ASK_NAME_KEYS, MARKS_PATHS, askNameHref } from "../marks/paths";

// Identifiers never reach the site's host: every link builder writes them after "#", and every
// page reads them from there and from nowhere else, so a link with them in the query names nothing.
// (The explorer is another host: it sees each key a page reads.)

const POSTER = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const POSTING_ID = ((): PostingId => {
  const id = parsePostingId(`5b${"0".repeat(59)}7`);
  if (!id.ok) throw new Error("sample id");
  return id.value;
})();
const LISTING_ID = 123_456_789n;

/** Every link builder in the app that names something, with the identifiers it was given. */
const BUILT: ReadonlyArray<{ builder: string; href: string; path: string; keys: readonly AddressKey[]; values: readonly string[] }> = [
  { builder: "postingHref", href: postingHref({ poster: POSTER, id: POSTING_ID }), path: JOBS_PATHS.posting, keys: POSTING_KEYS, values: [POSTER, POSTING_ID] },
  { builder: "logInFor", href: logInFor({ poster: POSTER, id: POSTING_ID }, PLACE_PATHS.login), path: PLACE_PATHS.login, keys: ["back"], values: [POSTER, POSTING_ID] },
  { builder: "listingHref", href: listingHref({ poster: POSTER, id: LISTING_ID }), path: DIRECTORY_PATHS.listing, keys: LISTING_KEYS, values: [POSTER, listingIdText(LISTING_ID)] },
  { builder: "profileHref", href: profileHref("sample-harbor-cafe"), path: DIRECTORY_PATHS.profile, keys: PROFILE_KEYS, values: ["sample-harbor-cafe"] },
  { builder: "editHref", href: editHref(POSTING_ID), path: POST_PATHS.edit, keys: POST_ID_KEYS, values: [POSTING_ID] },
  { builder: "closeHref", href: closeHref(POSTING_ID), path: POST_PATHS.close, keys: POST_ID_KEYS, values: [POSTING_ID] },
  { builder: "requestHref", href: requestHref("2001"), path: REQUESTS_PATHS.one, keys: REQUEST_KEYS, values: ["2001"] },
  { builder: "threadHref", href: threadHref("00000000000000000000000000000501"), path: MESSAGES_PATHS.thread, keys: THREAD_KEYS, values: ["00000000000000000000000000000501"] },
  {
    builder: "vouchHref",
    href: vouchHref("00000000000000000000000000000501", "00000000000000000000000000002015", "00000000000000000000000000000601"),
    path: CREDENTIALS_PATHS.vouch,
    keys: VOUCH_KEYS,
    values: ["00000000000000000000000000000501", "00000000000000000000000000002015", "00000000000000000000000000000601"],
  },
  { builder: "showHref", href: showHref("00000000000000000000000000000701"), path: HELD_PATHS.show, keys: ["id"], values: ["00000000000000000000000000000701"] },
  { builder: "askNameHref", href: askNameHref("paypal"), path: MARKS_PATHS.askName, keys: ASK_NAME_KEYS, values: ["paypal"] },
];

/** Refuses an href that carries any identifier before "#": in its path or in a query. */
function identifierBeforeFragment(href: string, path: string, values: readonly string[]): string | null {
  const url = new URL(href, "https://kalux.invalid");
  if (url.search !== "" || href.split("#")[0]?.includes("?")) return `a query: ${url.search || href}`;
  if (url.pathname !== path) return `a path other than the page's own: ${url.pathname}`;
  for (const v of values) if (url.pathname.includes(v) || url.pathname.includes(encodeURIComponent(v))) return `an identifier in the path: ${v}`;
  return null;
}

describe("every link builder", () => {
  it.each(BUILT)("$builder puts its identifiers after # and nowhere else", ({ href, path, keys, values }) => {
    expect(identifierBeforeFragment(href, path, values)).toBeNull();
    const fragment = fragmentParams(new URL(href, "https://kalux.invalid").hash);
    expect([...fragment.keys()].sort()).toEqual([...keys].sort());
    const all = [...fragment.values()].join(" ");
    for (const v of values) expect(all).toContain(v);
  });

  it("the check refuses a builder that writes ?id=, ?name=, ?poster= or ?back=, or an identifier in the path", () => {
    for (const bad of [
      `/messages/thread/?id=501`,
      `/profile/?name=sample-harbor-cafe`,
      `/jobs/posting/?poster=${POSTER}&id=${POSTING_ID}`,
      `/login/?back=${encodeURIComponent(`/jobs/posting/#poster=${POSTER}`)}`,
      `/jobs/posting/?poster=${POSTER}#id=${POSTING_ID}`,
    ]) {
      expect(identifierBeforeFragment(bad, new URL(bad, "https://kalux.invalid").pathname, [POSTER]), bad).not.toBeNull();
    }
    expect(identifierBeforeFragment(`/profile/sample-harbor-cafe/`, DIRECTORY_PATHS.profile, ["sample-harbor-cafe"])).not.toBeNull();
    expect(identifierBeforeFragment(`/jobs/posting/${POSTER}/`, `/jobs/posting/${POSTER}/`, [POSTER])).not.toBeNull();
  });

  it("each page reads back exactly what its builder wrote", () => {
    const at = (href: string) => addressOf(`https://kalux.invalid${href}`);
    expect(parsePostingQuery(at(postingHref({ poster: POSTER, id: POSTING_ID })))).toEqual({ ok: true, poster: POSTER, id: POSTING_ID });
    expect(parseListingQuery(at(listingHref({ poster: POSTER, id: LISTING_ID })))).toEqual({ ok: true, poster: POSTER, id: LISTING_ID });
    expect(at(profileHref("sample-harbor-cafe")).get("name")).toBe("sample-harbor-cafe");
    expect(postingIdIn(at(editHref(POSTING_ID)))).toBe(POSTING_ID);
    expect(postingIdIn(at(closeHref(POSTING_ID)))).toBe(POSTING_ID);
    expect(at(requestHref("2001")).get("id")).toBe("2001");
    expect(at(threadHref("00000000000000000000000000000501")).get("id")).toBe("00000000000000000000000000000501");
    expect(safeBack(at(logInFor({ poster: POSTER, id: POSTING_ID }, PLACE_PATHS.login)).get("back"))).toBe(postingHref({ poster: POSTER, id: POSTING_ID }));
    expect(at(askNameHref("paypal")).get("name")).toBe("paypal");
  });

  const root = fileURLToPath(new URL("../../", import.meta.url));
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
    });
  const keys = ADDRESS_KEYS.join("|");
  const ROUTE = appRoutes()
    .filter((r) => r !== "/")
    .map((r) => r.replaceAll("/", "\\/"))
    .join("|");
  /** Every way the scan knows to put something before "#", or to read it from there. */
  const RULES: ReadonlyArray<{ what: string; re: RegExp }> = [
    // "?key=", or "&key=" after a "?" with no "#" between.
    { what: "an identifier in a query", re: new RegExp(`\\?([^#\\s"'\`]*&)?(${keys})=`) },
    { what: "a query written or read through a URL", re: /\bsearchParams\b|useSearchParams|new URLSearchParams\(|\.search\s*=(?!=)|location\.search\b/ },
    { what: "a query opened after a value in a template", re: /\$\{[^}]*\}\?(?![.?])/ },
    { what: "a text that opens a query", re: /["'`]\?(?!["'`]\s*[,)\]])/ },
    { what: "a query after a path", re: /\/\?[A-Za-z$"'`]/ },
    { what: "something joined onto a page's path", re: /PATHS\.\w+\s*\+|PATHS\.\w+\}\$\{/ },
    { what: "something after a page's path", re: new RegExp(`(${ROUTE})(\\$\\{|["'\`]\\s*\\+)`) },
    { what: "a fragment written by hand", re: new RegExp(`#(${keys})=`) },
  ];
  /** The text the scan reads: comments say what they like, so they are left out. */
  const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
  const broken = (text: string): string[] => RULES.filter((r) => r.re.test(code(text))).map((r) => r.what);
  // The address module is where the fragment is written and read. A sample page (never in a real
  // build) may read its own switches from the query of its own address, and in no other way.
  const SAMPLE_SWITCHES = "new URLSearchParams(window.location.search)";
  const scanned = (p: string): string => {
    const text = readFileSync(p, "utf8");
    return /\/sample\.tsx$/.test(p) ? text.replaceAll(SAMPLE_SWITCHES, "") : text;
  };
  const sources = walk(root).filter((p) => !relative(root, p).startsWith(join("components", "address")));

  it("the scan refuses a query or a path identifier however it is spelled", () => {
    for (const bad of [
      // The builders as they were written before this rule.
      "`${REQUESTS_PATHS.one}?id=${id}`",
      "`${JOBS_PATHS.posting}?poster=${a}&id=${b}`",
      "`${login}?back=${x}`",
      "`${DIRECTORY_PATHS.profile}?name=${n}`",
      'url.searchParams.set("id", id)',
      // Other spellings of the same thing.
      "export const threadHref = (id: string) => `${MESSAGES_PATHS.thread}?${new URLSearchParams({ id })}`;",
      'export const threadHref = (id: string) => MESSAGES_PATHS.thread + "?" + "id=" + id;',
      "export const threadHref = (id: string) => `${MESSAGES_PATHS.thread}?thread=${id}`;",
      "export const requestHref = (id: string) => `${REQUESTS_PATHS.one}?request=${id}`;",
      "const u = new URL(p, base); u.search = `id=${id}`;",
      'const q = new URLSearchParams(); q.set("id", id); return `${p}?${q}`;',
      "export const postingLink = (k) => `/jobs/posting/${k.poster}/${k.id}/`;",
      "export const postingLink = (k) => `${JOBS_PATHS.posting}${k.poster}/`;",
      'export const profileLink = (n) => "/profile/" + n;',
      'const where = "/messages/thread/?" + q;',
      "const params = useSearchParams();",
      "const id = new URL(window.location.href).searchParams.get(\"id\");",
      "const q = window.location.search;",
      "export const threadHref = (id: string) => `${p}#id=${id}`;",
    ]) {
      expect(broken(bad), bad).not.toEqual([]);
    }
    for (const fine of [
      "export const threadHref = (id: string) => fragmentHref(MESSAGES_PATHS.thread, { id });",
      "const a = b?.c ?? (d ? e : f);",
      "const key = `${query.poster}#${query.id}`;",
      'if (path.includes("?") || path.includes("#")) throw new Error("no");',
      "// `/jobs/posting/?poster=…` is how it was written before\nconst x = 1;",
      "<Link href={JOBS_PATHS.board}>",
      // A word search is no query: only the address's own `search` is refused.
      "const at = text.search(/x/); const shown = rows.filter((r) => r.title.includes(filters.search));",
    ]) {
      expect(broken(fine), fine).toEqual([]);
    }
  });

  it("no source file of the app writes or reads anything before # (a builder this list missed)", () => {
    const offenders = sources.flatMap((p) => broken(scanned(p)).map((what) => `${relative(root, p)}: ${what}`));
    expect(offenders).toEqual([]);
  });

  it("every function that builds an address is in the list above", () => {
    // By what it does: whatever calls fragmentHref builds an address.
    const callers = sources.flatMap((p) => {
      const text = readFileSync(p, "utf8");
      return [...text.matchAll(/fragmentHref\(/g)].map((m) => {
        const named = [...text.slice(0, m.index).matchAll(/export (?:const|function) (\w+)/g)].at(-1);
        return named?.[1] ?? `${relative(root, p)}: fragmentHref called outside an exported function`;
      });
    });
    expect([...new Set(callers)].sort()).toEqual(BUILT.map((b) => b.builder).sort());
    // And by its name.
    const named = walk(root).flatMap((p) => [...readFileSync(p, "utf8").matchAll(/export (?:const|function) (\w+Href|logInFor)\b/g)].map((m) => m[1]));
    expect([...new Set(named)].filter((b) => b !== "fragmentHref").sort()).toEqual(BUILT.map((b) => b.builder).sort());
  });

  it("no page takes an identifier in its path: the router fills in no folder's name", () => {
    expect(filledInFolders()).toEqual([]);
    expect(appRoutes()).toEqual(expect.arrayContaining([JOBS_PATHS.posting, DIRECTORY_PATHS.listing, DIRECTORY_PATHS.profile, POST_PATHS.edit, POST_PATHS.close, REQUESTS_PATHS.one, MESSAGES_PATHS.thread, PLACE_PATHS.login]));
  });

  it.each(BUILT)("$builder writes a link the rendered-page check accepts", ({ href }) => {
    expect(linkProblem(href)).toBeNull();
  });

  it("the rendered-page check refuses a query or a path identifier, whatever the key is called", () => {
    for (const bad of [
      `/messages/thread/?id=501`,
      `/messages/thread/?thread=501`,
      `/requests/request/?request=2001#id=2001`,
      `/login/?back=${encodeURIComponent(`/jobs/posting/#poster=${POSTER}`)}`,
      `/jobs/posting/${POSTER}/${POSTING_ID}/`,
      `/profile/sample-harbor-cafe/`,
      `/profile/sample-harbor-cafe`,
      `//elsewhere.example/jobs/`,
      `jobs/posting/#id=${POSTING_ID}`,
    ]) {
      expect(linkProblem(bad), bad).not.toBeNull();
      expect(linkProblems(`<a class="x" href="${bad.replaceAll("&", "&amp;")}">x</a>`), bad).toHaveLength(1);
    }
    for (const fine of ["#main", "/", "/jobs/", "/jobs", "/favicon.svg", "https://elsewhere.example/a?b=c", `/profile/#name=a%3Fb`, postingHref({ poster: POSTER, id: POSTING_ID })]) {
      expect(linkProblem(fine), fine).toBeNull();
    }
    expect(linkProblems(`<a href="/jobs/">a</a><a href="${postingHref({ poster: POSTER, id: POSTING_ID }).replaceAll("&", "&amp;")}">b</a>`)).toEqual([]);
  });
});

describe("the fragment", () => {
  it("encodes values so one can never end it early or add a key", () => {
    const href = fragmentHref("/profile/", { name: "a&id=7#x y" });
    expect(href.indexOf("#")).toBe(href.lastIndexOf("#"));
    expect(fragmentParams(new URL(href, "https://kalux.invalid").hash).get("name")).toBe("a&id=7#x y");
    expect([...fragmentParams(new URL(href, "https://kalux.invalid").hash).keys()]).toEqual(["name"]);
  });

  it("refuses a path that is not the app's own, or that carries a query or a fragment", () => {
    for (const bad of ["https://elsewhere.example/", "//elsewhere.example/", "profile/", "/profile/?x=1", "/profile/#a"]) {
      expect(() => fragmentHref(bad, { name: "x" }), bad).toThrow();
    }
  });

  it("gives the bare path when nothing is named", () => {
    expect(fragmentHref("/messages/thread/", {})).toBe("/messages/thread/");
  });
});

describe("a link with the identifiers in the query", () => {
  const inQuery = `https://kalux.invalid/jobs/posting/?poster=${POSTER}&id=${POSTING_ID}`;

  it("names nothing: the query is never read", () => {
    expect(parsePostingQuery(addressOf(inQuery))).toEqual({ ok: false, problem: "missing" });
    expect(parseListingQuery(addressOf(`https://kalux.invalid/directory/listing/?poster=${POSTER}&id=${listingIdText(LISTING_ID)}`))).toEqual({ ok: false, problem: "missing" });
    expect(addressOf("https://kalux.invalid/messages/thread/?id=00000000000000000000000000000501").get("id")).toBeNull();
    expect(addressOf("https://kalux.invalid/requests/request/?id=2001").get("id")).toBeNull();
    expect(addressOf("https://kalux.invalid/profile/?name=sample-harbor-cafe").get("name")).toBeNull();
    expect(postingIdIn(addressOf(`https://kalux.invalid/jobs/edit/?id=${POSTING_ID}`))).toBeNull();
    expect([...addressOf(inQuery).keys()]).toEqual([]);
  });

  it("is not pieced together with the fragment: a poster in the query and an id after # is a link with a part missing", () => {
    expect(parsePostingQuery(addressOf(`https://kalux.invalid/jobs/posting/?poster=${POSTER}#id=${POSTING_ID}`))).toEqual({ ok: false, problem: "missing" });
  });

  it("does not hide what the fragment names", () => {
    expect(addressOf("https://kalux.invalid/messages/thread/?id=111#id=222").get("id")).toBe("222");
    expect(parsePostingQuery(addressOf(`https://kalux.invalid/jobs/posting/?x=1#poster=${POSTER}&id=${POSTING_ID}`))).toEqual({ ok: true, poster: POSTER, id: POSTING_ID });
  });

  it("an address that cannot be read names nothing", () => {
    expect([...addressOf("http://[").keys()]).toEqual([]);
    expect([...addressOf("https://kalux.invalid/jobs/posting/").keys()]).toEqual([]);
  });

  it("the log-in page's back, given in the query or naming its posting in a query, goes nowhere", () => {
    const fragmentBack = logInFor({ poster: POSTER, id: POSTING_ID }, PLACE_PATHS.login);
    expect(safeBack(addressOf(`https://kalux.invalid${fragmentBack}`).get("back"))).toBe(postingHref({ poster: POSTER, id: POSTING_ID }));
    const queryPosting = `/jobs/posting/?poster=${POSTER}&id=${POSTING_ID}`;
    expect(safeBack(queryPosting)).toBeNull();
    expect(safeBack(addressOf(`https://kalux.invalid/login/#back=${encodeURIComponent(queryPosting)}`).get("back"))).toBeNull();
    expect(safeBack(addressOf(`https://kalux.invalid/login/?back=${encodeURIComponent(postingHref({ poster: POSTER, id: POSTING_ID }))}`).get("back"))).toBeNull();
    // A query on the way back is dropped, never carried: the result is rebuilt from the checked parts.
    expect(safeBack(`/jobs/posting/?poster=aleo1other&x=1#poster=${POSTER}&id=${POSTING_ID}`)).toBe(postingHref({ poster: POSTER, id: POSTING_ID }));
    for (const elsewhere of ["https://elsewhere.example/", "//elsewhere.example/jobs/posting/", `/jobs/posting/%2e%2e/#poster=${POSTER}&id=${POSTING_ID}`, `\\jobs\\posting`, `/profile/#poster=${POSTER}&id=${POSTING_ID}`]) {
      expect(safeBack(elsewhere), elsewhere).toBeNull();
    }
  });
});

// `useAddress` itself needs a browser (scripts/check_fragment.mjs). These are its two parts that do not.
describe("following the address without a reload", () => {
  function fakeWindow(href: string) {
    const listeners = new Map<string, Set<() => void>>();
    const win = {
      location: { href },
      addEventListener: (type: string, fn: () => void) => void (listeners.get(type) ?? listeners.set(type, new Set()).get(type))?.add(fn),
      removeEventListener: (type: string, fn: () => void) => void listeners.get(type)?.delete(fn),
    };
    const fire = (type: string) => [...(listeners.get(type) ?? [])].forEach((fn) => fn());
    const count = () => [...listeners.values()].reduce((n, s) => n + s.size, 0);
    return { win: win as AddressWindow & { location: { href: string } }, fire, count };
  }

  it("hears an edit of the address bar (hashchange) and Back or Forward (popstate), and nothing after it stops", () => {
    const { win, fire, count } = fakeWindow("https://kalux.invalid/profile/#name=one");
    let heard = 0;
    const stop = watchAddress(win, () => heard++);
    fire("hashchange");
    fire("popstate");
    expect(heard).toBe(2);
    fire("click");
    expect(heard).toBe(2);
    stop();
    expect(count()).toBe(0);
    fire("hashchange");
    fire("popstate");
    expect(heard).toBe(2);
  });

  it("sees that the router moved the address with no event: only once the address differs from the one read", () => {
    const { win } = fakeWindow("https://kalux.invalid/profile/#name=one");
    expect(movedOn("https://kalux.invalid/profile/#name=one", win)).toBe(false);
    win.location.href = "https://kalux.invalid/profile/#name=two";
    expect(movedOn("https://kalux.invalid/profile/#name=one", win)).toBe(true);
    expect(movedOn("https://kalux.invalid/profile/#name=two", win)).toBe(false);
    // Before the page runs in a browser nothing was read, so there is nothing to read again.
    expect(movedOn(null, win)).toBe(false);
  });
});
