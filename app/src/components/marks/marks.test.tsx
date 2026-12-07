import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NETWORKS, createExplorer } from "@kalux/chain";
import { MARK_ADMIN_KEPT, MARK_COULD_NOT_CHECK, MARK_DOES_NOT_MEAN, MARK_LINE_GONE, MARK_RUN_SECOND, PRODUCT_NAME } from "@kalux/core";
import { memoryVault } from "../../account/test_support";
import { type AccountContext, AccountContextProvider } from "../app/session";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import * as copy from "./copy";
import { MARKS } from "./copy";
import { type MarkState, type MarkVariant, MarkBody, readMarkState } from "./MarkBody";
import { MarkPanel } from "./MarkPanel";
import { SAMPLE_EARLIER_HOLDER, SAMPLE_KEPT, SAMPLE_MARKER, SAMPLE_MARK_ACCOUNTS as A, SAMPLE_RETIRED_MARKER, sampleMarksChain } from "./sample_marks";

// The business mark on the pages (business-mark.md, slice M4): the label and its panel as each
// place draws them, read over the sample marks; the words; and the proof that the sample never
// reaches the real build, where no mark is read or drawn until the marks program is deployed.

/** The words a mark's copy never uses (D9): a mark says what was checked, never more. */
const BANNED = [/\bverif(y|ied|ies|ication)\b/i, /\btrust(ed|worthy)?\b/i, /\bsafe(ty|ly)?\b/i, /\bofficial(ly)?\b/i];

async function stateFor(name: string, account: string, variant: MarkVariant): Promise<MarkState> {
  const s = await readMarkState(sampleMarksChain(), name, account, variant);
  if (s === "aborted") throw new Error("aborted");
  return s;
}

async function drawn(name: string, account: string, variant: MarkVariant = "full"): Promise<string> {
  return renderToStaticMarkup(<MarkBody state={await stateFor(name, account, variant)} name={name} account={account} variant={variant} sample={false} />);
}

describe("each place a business is shown, over the sample marks", () => {
  it("a posting, a listing and a profile under the cedar name: the label, and a panel with every part", async () => {
    for (const variant of ["full", "profile"] as const) {
      const html = await drawn("sample-cedar-roofing", A.cedar, variant);
      const text = readable(html);
      expect(html).toContain("<details");
      expect(html).toContain("<summary");
      expect(text).toContain("Domain checked: sample-cedar-roofing.com");
      expect(text).toContain(`A marker named by the ${PRODUCT_NAME} admin checked that the website sample-cedar-roofing.com names this account.`);
      expect(text).toContain(MARKS.who(SAMPLE_MARKER));
      expect(text).toContain(MARK_DOES_NOT_MEAN);
      expect(text).toContain(MARKS.testnet);
      expect(text).toContain("kalux-mark v1 network=testnet name=sample-cedar-roofing account=" + A.cedar);
      expect(text).toContain("curl --proto '=https' -sS -w '\\n%{http_code} %{url_effective} %{redirect_url}\\n' https://sample-cedar-roofing.com/.well-known/kalux.txt");
      expect(text).toContain("https://www.sample-cedar-roofing.com/.well-known/kalux.txt");
      expect(text).toContain("dig +short TXT _kalux.sample-cedar-roofing.com");
      expect(text).toContain(MARK_RUN_SECOND);
      expect(text).toContain(MARK_LINE_GONE);
      expect(text).not.toContain(MARK_ADMIN_KEPT);
      expect(spoken(html)).toEqual([]);
      expect(text).toContain(MARKS.open);
    }
  });

  it("the judged domain as a second line, and who ended it when the end does not count", async () => {
    const text = readable(await drawn("sample-valley-farms", A.valley));
    expect(text).toContain("Domain checked: sample-valley-farms.com");
    expect(text).toContain("Judged the organisation's own domain");
    expect(text).toContain("checked that the DNS of sample-valley-farms.com names this account.");
    expect(text).toContain(`The account ${SAMPLE_RETIRED_MARKER} ended this mark at block`);
    expect(text).toContain("so an end it made from then on does not count.");
  });

  it("a card in a list: the label alone, nothing that opens inside the card's link", async () => {
    const html = await drawn("sample-cedar-roofing", A.cedar, "card");
    expect(readable(html).trim()).toBe("Domain checked: sample-cedar-roofing.com");
    expect(html).not.toContain("<details");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<a ");
  });

  it("a conversation's header: the mark of the name the other side holds", async () => {
    expect(readable(await drawn("cedar-roofing", A.harbor))).toContain("Domain checked: sample-cedar-roofing.org");
  });

  it("a request's answer under a marked name sent from another account: nothing", async () => {
    expect(await drawn("sample-cedar-roofing", A.harbor)).toBe("");
    expect(await drawn("sample-old-mill", SAMPLE_EARLIER_HOLDER)).toBe("");
  });

  it("a read that fails says core's line, everywhere, and never that there is no mark", async () => {
    for (const variant of ["card", "full", "profile"] as const) {
      const text = readable(await drawn("sample-harbor-cafe", A.harbor, variant));
      expect(text.trim()).toBe(MARK_COULD_NOT_CHECK);
      expect(text).not.toMatch(/no mark|not checked/i);
    }
  });

  it("the line for a name the admin kept shows on the profile only, never as a label, and only with no mark", async () => {
    expect(readable(await drawn(SAMPLE_KEPT.name, SAMPLE_KEPT.account, "profile")).trim()).toBe(MARK_ADMIN_KEPT);
    expect(await drawn(SAMPLE_KEPT.name, SAMPLE_KEPT.account, "full")).toBe("");
    expect(await drawn(SAMPLE_KEPT.name, SAMPLE_KEPT.account, "card")).toBe("");
    expect(await drawn(SAMPLE_KEPT.name, A.cedar, "profile")).toBe("");
  });

  it("does not write out a name this app keeps back in the token line", async () => {
    const s = await stateFor("sample-cedar-roofing", A.cedar, "full");
    const text = readable(renderToStaticMarkup(<MarkBody state={s} name="walmart-jobs" account={A.cedar} variant="full" sample={false} />));
    expect(text).not.toContain("walmart-jobs");
    expect(text).toContain(MARKS.yourselfLineNoName);
  });

  it("the sample build tags every label Sample", async () => {
    const s = await stateFor("sample-cedar-roofing", A.cedar, "card");
    const text = readable(renderToStaticMarkup(<MarkBody state={s} name="sample-cedar-roofing" account={A.cedar} variant="card" sample />));
    expect(text).toContain(MARKS.sample);
  });
});

describe("MarkPanel in the real build", () => {
  function visitor(): AccountContext {
    const nothing = async () => {};
    const explorer = createExplorer({ network: NETWORKS.testnet, fetch: async () => new Response("null") });
    return { status: "out", vault: memoryVault(), chain: { explorer }, session: null, state: null, problem: null, rememberedUntil: null, door: null, secret: null, hasRecoveryKey: null, namesOpen: false, step: "door", facts: { door: null, setup: null, profile: null, namesOpen: false }, pickDoor: () => {}, open: nothing, reload: nothing, forgetSecret: () => {}, logOut: nothing } as unknown as AccountContext;
  }

  it("draws nothing: no guess before a read, and no program to read", () => {
    for (const variant of ["card", "full", "profile"] as const) {
      expect(renderToStaticMarkup(<MarkPanel name="sample-cedar-roofing" account={A.cedar} variant={variant} />)).toBe("");
      expect(renderToStaticMarkup(
        <AccountContextProvider value={visitor()}>
          <MarkPanel name="sample-cedar-roofing" account={A.cedar} variant={variant} />
        </AccountContextProvider>,
      )).toBe("");
    }
  });
});

describe("the words", () => {
  const all = async () => {
    const states: Promise<string>[] = [];
    const pairs: [string, string, MarkVariant][] = [
      ["sample-cedar-roofing", A.cedar, "full"],
      ["sample-valley-farms", A.valley, "full"],
      ["cedar-roofing", A.harbor, "full"],
      ["sample-harbor-cafe", A.harbor, "full"],
      [SAMPLE_KEPT.name, SAMPLE_KEPT.account, "profile"],
    ];
    for (const [n, a, v] of pairs) states.push(drawn(n, a, v));
    return (await Promise.all(states)).map(readable).join(" ");
  };

  it("never say verified, trusted, safe or official, in this copy or on a drawn mark", async () => {
    const words = [...strings(copy), MARKS.who(SAMPLE_MARKER), MARKS.heights(1, 2, 3), MARKS.endIgnored(SAMPLE_MARKER, 1, 2)];
    const page = await all();
    for (const w of [...words, page]) for (const banned of BANNED) expect(banned.test(w), `${banned} in ${w.slice(0, 80)}`).toBe(false);
    expect(page).toContain("Domain checked:");
  });

  it("follow the voice: no em dash, no word from fishing, never the product's name written out", async () => {
    const page = await all();
    for (const w of [...strings(copy), page]) {
      expect(w.includes(EM_DASH)).toBe(false);
      for (const f of FISHING) expect(f.test(w), `${f} in ${w.slice(0, 60)}`).toBe(false);
    }
    const root = fileURLToPath(new URL(".", import.meta.url));
    for (const file of readdirSync(root).filter((f) => !/test|sample/.test(f))) expect(/\bKalux\b/.test(readFileSync(join(root, file), "utf8")), file).toBe(false);
  });
});

// ---- Every place, and the sample never ships ---------------------------------------------------

const src = fileURLToPath(new URL("../..", import.meta.url));
const appRoot = fileURLToPath(new URL("../../..", import.meta.url));
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}
const code = (p: string) =>
  readFileSync(p, "utf8")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join("\n");

/** Every view that shows a business, with the name and the account it passes, and how it draws the mark. */
const PLACES: Readonly<Record<string, RegExp>> = {
  "components/jobs/PostingPage.tsx": /<MarkPanel name=\{posting\.business\} account=\{posting\.key\.poster\} \/>/,
  "components/jobs/PostingCard.tsx": /<MarkPanel name=\{posting\.business\} account=\{posting\.key\.poster\} variant="card" \/>/,
  "components/directory/ListingPage.tsx": /<MarkPanel name=\{l\.business\} account=\{l\.key\.poster\} \/>/,
  "components/directory/parts.tsx": /<MarkPanel name=\{l\.business\} account=\{l\.key\.poster\} variant="card" \/>/,
  "components/directory/ProfilePage.tsx": /<MarkPanel name=\{name\} account=\{holder\} variant="profile" \/>/,
  "components/requests/RequestsPages.tsx": /<MarkPanel name=\{a\.answer\.from\} account=\{a\.business\} \/>/,
  "components/messages/MessagesPages.tsx": /<MarkPanel name=\{c\.them\.name\} account=\{c\.them\.address\} \/>/,
};

describe("the places and the source", () => {
  const shipped = files(src).filter((p) => !/\.test\.tsx?$/.test(p) && !p.endsWith("test_support.ts"));

  it("each place draws the mark once, passing the account it shows, and nothing else draws one", () => {
    for (const [file, line] of Object.entries(PLACES)) {
      const text = code(join(src, file));
      expect(line.test(text), file).toBe(true);
      expect(text.match(/<MarkPanel\b/g)?.length, file).toBe(1);
    }
    for (const path of shipped) {
      const file = relative(src, path);
      if (file in PLACES || file.startsWith("components/marks/")) continue;
      expect(/<MarkPanel\b|<MarkBody\b/.test(code(path)), file).toBe(false);
    }
  });

  it("imports the sample marks only from the sample build's source, and that one from nowhere", () => {
    for (const path of shipped) {
      const text = code(path);
      if (!path.endsWith("marks/sample_source.ts")) expect(/["'][^"']*sample_marks["']/.test(text), path).toBe(false);
      expect(/marks\/sample_source["']/.test(text) || (path.includes("/marks/") && /["']\.\/sample_source["']/.test(text)), path).toBe(false);
    }
    expect(code(join(src, "components/marks/source.ts"))).toContain("SAMPLE_BUILD: boolean = false");
  });

  it("loads the mark rule only through MarkPanel's dynamic import", () => {
    for (const path of shipped) {
      const file = relative(src, path);
      if (file === "components/marks/MarkBody.tsx") continue;
      const text = code(path);
      expect(/from ["'][^"']*marks\/standing["']|from ["']\.\/MarkBody["']/.test(text.replace(/import type [^;]+;/g, "")), file).toBe(false);
    }
    expect(code(join(src, "components/marks/MarkPanel.tsx"))).toContain('import("./MarkBody")');
  });

  it("the exported site, when built, holds none of the sample", () => {
    const out = join(appRoot, "out");
    if (!existsSync(out)) return;
    const exported = readdirSync(out, { recursive: true }).map(String).filter((n) => /\.(html|js|txt|css)$/.test(n)).map((n) => join(out, n));
    expect(exported.length).toBeGreaterThan(10);
    for (const path of exported) {
      const text = readFileSync(path, "utf8");
      for (const marker of ["SAMPLE-FIXTURE-MARKS", "sample-cedar-roofing.com", "sample-valley-farms.com", "sample-cedar-roofing.org", SAMPLE_MARKER, SAMPLE_RETIRED_MARKER, SAMPLE_EARLIER_HOLDER]) {
        expect(text.includes(marker), `${path}: ${marker}`).toBe(false);
      }
    }
  });
});
