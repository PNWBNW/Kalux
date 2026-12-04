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
import { ADDRESS_KEYS, type AddressKey, addressOf, fragmentHref, fragmentParams, movedToFragment } from "./fragment";

// Identifiers never reach a host: every link builder writes them after "#", every page reads them
// from there, and an old link with them in the query is read the same and moved.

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
    const at = (href: string, keys: readonly AddressKey[]) => addressOf(`https://kalux.invalid${href}`, keys);
    expect(parsePostingQuery(at(postingHref({ poster: POSTER, id: POSTING_ID }), POSTING_KEYS))).toEqual({ ok: true, poster: POSTER, id: POSTING_ID });
    expect(parseListingQuery(at(listingHref({ poster: POSTER, id: LISTING_ID }), LISTING_KEYS))).toEqual({ ok: true, poster: POSTER, id: LISTING_ID });
    expect(at(profileHref("sample-harbor-cafe"), PROFILE_KEYS).get("name")).toBe("sample-harbor-cafe");
    expect(postingIdIn(at(editHref(POSTING_ID), POST_ID_KEYS))).toBe(POSTING_ID);
    expect(postingIdIn(at(closeHref(POSTING_ID), POST_ID_KEYS))).toBe(POSTING_ID);
    expect(at(requestHref("2001"), REQUEST_KEYS).get("id")).toBe("2001");
    expect(at(threadHref("00000000000000000000000000000501"), THREAD_KEYS).get("id")).toBe("00000000000000000000000000000501");
    expect(safeBack(at(logInFor({ poster: POSTER, id: POSTING_ID }, PLACE_PATHS.login), ["back"]).get("back"))).toBe(postingHref({ poster: POSTER, id: POSTING_ID }));
  });

  it("no source file of the app writes an identifier into a query (a builder this list missed)", () => {
    const root = fileURLToPath(new URL("../../", import.meta.url));
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
      });
    const keys = ADDRESS_KEYS.join("|");
    // "?key=", or "&key=" after a "?" with no "#" between: an identifier in a query.
    const query = new RegExp(`\\?([^#\\s"'\`]*&)?(${keys})=`);
    const setter = new RegExp(`searchParams\\.(set|append)\\(\\s*["'\`](${keys})["'\`]`);
    // The scan catches the builders as they were written before this rule.
    for (const old of ["`${REQUESTS_PATHS.one}?id=${id}`", "`${JOBS_PATHS.posting}?poster=${a}&id=${b}`", "`${login}?back=${x}`", "`${DIRECTORY_PATHS.profile}?name=${n}`", 'url.searchParams.set("id", id)']) {
      expect(query.test(old) || setter.test(old), old).toBe(true);
    }
    expect(query.test("`/jobs/posting/#poster=${a}&id=${b}`")).toBe(false);
    const offenders = walk(root).filter((p) => {
      const text = readFileSync(p, "utf8");
      return query.test(text) || setter.test(text);
    });
    expect(offenders.map((p) => relative(root, p))).toEqual([]);
    // And every exported builder is in the list above.
    const builders = walk(root).flatMap((p) => [...readFileSync(p, "utf8").matchAll(/export (?:const|function) (\w+Href|logInFor)\b/g)].map((m) => m[1]));
    expect([...new Set(builders)].filter((b) => b !== "fragmentHref").sort()).toEqual(BUILT.map((b) => b.builder).sort());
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

describe("an old link, with the identifiers in the query", () => {
  const old = `https://kalux.invalid/jobs/posting/?poster=${POSTER}&id=${POSTING_ID}`;

  it("is read the same as the new form", () => {
    expect(parsePostingQuery(addressOf(old, POSTING_KEYS))).toEqual({ ok: true, poster: POSTER, id: POSTING_ID });
    expect(addressOf("https://kalux.invalid/messages/thread/?id=501", THREAD_KEYS).get("id")).toBe("501");
    expect(addressOf("https://kalux.invalid/profile/?name=sample-harbor-cafe", PROFILE_KEYS).get("name")).toBe("sample-harbor-cafe");
  });

  it("is moved to the fragment form, query emptied, as a path on this site", () => {
    expect(movedToFragment(old, POSTING_KEYS)).toBe(postingHref({ poster: POSTER, id: POSTING_ID }));
    expect(movedToFragment("https://kalux.invalid/requests/request/?id=2001", REQUEST_KEYS)).toBe(requestHref("2001"));
  });

  it("keeps a query key that names nothing where it is", () => {
    expect(movedToFragment("https://kalux.invalid/messages/thread/?as=business&id=501", THREAD_KEYS)).toBe("/messages/thread/?as=business#id=501");
  });

  it("lets the fragment win when both name something, and still empties the query", () => {
    const both = `https://kalux.invalid/messages/thread/?id=111#id=222`;
    expect(movedToFragment(both, THREAD_KEYS)).toBe("/messages/thread/#id=222");
    expect(addressOf(both, THREAD_KEYS).get("id")).toBe("222");
  });

  it("is left alone when its query names nothing", () => {
    expect(movedToFragment(`https://kalux.invalid${postingHref({ poster: POSTER, id: POSTING_ID })}`, POSTING_KEYS)).toBeNull();
    expect(movedToFragment("https://kalux.invalid/messages/thread/?as=business", THREAD_KEYS)).toBeNull();
    expect(movedToFragment("https://kalux.invalid/jobs/posting/?id=1", [])).toBeNull();
  });

  it("the log-in page's back is rebuilt by safeBack on the way, or dropped", () => {
    const rewrite = (_k: AddressKey, v: string) => safeBack(v);
    const back = `/jobs/posting/?poster=${POSTER}&id=${POSTING_ID}`;
    const moved = movedToFragment(`https://kalux.invalid/login/?back=${encodeURIComponent(back)}`, ["back"], rewrite);
    expect(moved).toBe(logInFor({ poster: POSTER, id: POSTING_ID }, PLACE_PATHS.login));
    expect(movedToFragment(`https://kalux.invalid/login/?back=${encodeURIComponent("https://elsewhere.example/")}`, ["back"], rewrite)).toBe("/login/");
  });
});
