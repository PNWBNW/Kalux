import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NAMES_PROGRAM, NETWORKS, createExplorer, nameMappingKey } from "@kalux/chain";
import { PRODUCT_NAME, parseLocalId, parseName } from "@kalux/core";
import { ShieldProvider, createFakeShield } from "@kalux/wallet";
import { memoryVault } from "../../account/test_support";
import { checkChainName, checkChainNames, exemptionKnown, forgetNameChecks, refusalOf, shownName, trustOf } from "../../account/chain_names";
import { readProfileCard } from "../../directory/card";
import { directoryView, nextPage as nextListings, readOne as readListing } from "../../directory/directory";
import { readOneRequest } from "../../requests/service";
import { REQUESTS_LIVE } from "../../requests/test_support";
import { type AccountContext, AccountContextProvider } from "../app/session";
import { EM_DASH, FISHING, readable, strings } from "../copy_rules";
import { ListingDetail } from "../directory/ListingPage";
import { ProfileBody } from "../directory/ProfilePage";
import { ListingCard } from "../directory/parts";
import { BoardBody } from "../jobs/BoardPage";
import { NO_FILTERS, boardView, nextPage as nextPostings, readOne as readPosting } from "../jobs/board";
import { PostingCard } from "../jobs/PostingCard";
import { PostingDetail } from "../jobs/PostingPage";
import { SAMPLE_ACCOUNTS, SAMPLE_POSTINGS, SAMPLE_TABLE, type SamplePosting, sampleId, scriptedChain } from "../jobs/sample_board";
import { ConversationList } from "../messages/MessagesPages";
import { RequestsHome } from "../requests/RequestsPages";
import { type RequestsModel, RequestsModelProvider } from "../requests/model";
import { type SampleQuery, sampleModel } from "../requests/sample";
import type { MineRow } from "../../requests/service";
import { CHAIN_NAME } from "./copy";
import * as copy from "./copy";
import { KEPT_BACK_ACCOUNT, KEPT_BACK_NAME, KEPT_FOR_ACCOUNT, KEPT_FOR_NAME, NAME_POSTINGS, boardAnswersWithNames, sampleBoardWithNames, sampleDirectoryWithNames } from "./test_support";

// Names read from the chain, checked before they are shown (deploy-once design, slice S10, D14):
// the helper's rule, each view that shows a chain name with names this app keeps back (a reserved
// word, a business impostor form, a look-alike of the product's name), the exemption for a name
// held by the account `reserve_for` kept it for, and a walk over the source that fails when a view
// shows a chain name without the helper.

vi.mock("../address/useAddress", async () => ({ useAddress: (await import("../address/test_support")).useGivenAddress }));

const noop = () => {};
const explorer = createExplorer({ network: NETWORKS.testnet, fetch: async () => new Response("null") });

function visitor(): AccountContext {
  const nothing = async () => {};
  return {
    status: "out",
    vault: memoryVault(),
    chain: { explorer },
    session: null,
    state: null,
    problem: null,
    rememberedUntil: null,
    door: null,
    secret: null,
    hasRecoveryKey: null,
    namesOpen: false,
    step: "door",
    facts: { door: null, setup: null, profile: null, namesOpen: false },
    pickDoor: noop,
    open: nothing,
    reload: nothing,
    forgetSecret: noop,
    logOut: nothing,
  };
}

const render = (node: ReactNode) =>
  renderToStaticMarkup(
    <ShieldProvider explorer={explorer} appName={PRODUCT_NAME} port={createFakeShield()}>
      <AccountContextProvider value={visitor()}>{node}</AccountContextProvider>
    </ShieldProvider>,
  );

/** The three families the setup check refuses, one each: a reserved word, a business impostor form, a look-alike. */
const REFUSED = ["support", "walmart-jobs", "kalux-pro"] as const;
const [CEDAR, HARBOR, , , MILL] = SAMPLE_ACCOUNTS;
const NAMES_BASE = (() => {
  const n = SAMPLE_TABLE[NAMES_PROGRAM];
  if (!n.present) throw new Error("no names program");
  return `program/${n.id}/mapping/`;
})();
const keyOf = (name: string): string => {
  const k = nameMappingKey(name);
  if (!k.ok) throw new Error(name);
  return k.value;
};

const posting = (n: number, poster: string, business: string): SamplePosting => ({
  ...(SAMPLE_POSTINGS[0] as SamplePosting),
  poster,
  business,
  id: sampleId(n),
  title: `Sample: posting ${n}`,
  postedBlocksAgo: 100 + n,
});

beforeEach(() => forgetNameChecks());

describe("the helper's rule", () => {
  it("refuses what setup refuses: the app's words, business impostor forms, look-alikes, and anything not a stored name", () => {
    expect(refusalOf("support")).toEqual({ reason: "app", word: "support", exact: true });
    expect(refusalOf("walmart-jobs")?.reason).toBe("business");
    expect(refusalOf("kalux-pro")?.reason).toBe("app");
    expect(refusalOf("kaiux")?.reason).toBe("app");
    expect(refusalOf("verified-plumber")?.reason).toBe("app");
    expect(refusalOf(KEPT_BACK_NAME)).not.toBeNull();
    expect(refusalOf(KEPT_FOR_NAME)).not.toBeNull();
    expect(refusalOf("Support")).not.toBeNull();
    expect(refusalOf("")).not.toBeNull();
    expect(refusalOf("sample-cedar-roofing")).toBeNull();
  });

  it("shows a refused name as its account until an exemption is read, and never reads for a name it does not refuse", async () => {
    expect(shownName("sample-cedar-roofing", CEDAR as string)).toEqual({ kind: "name", name: "sample-cedar-roofing", trust: "trusted" });
    expect(shownName("support", CEDAR as string)).toMatchObject({ kind: "account", account: CEDAR });
    expect(shownName("support", null)).toMatchObject({ kind: "account", account: null });
    const asked: string[] = [];
    const chain = scriptedChain(new Map(), { asked });
    expect(await checkChainName(chain, "sample-cedar-roofing", CEDAR as string)).toBe("trusted");
    expect(asked).toEqual([]);
  });

  it("exempts a name only when reserved_for and owner_of both name the account shown beside it", async () => {
    const answers = new Map<string, unknown>([
      [`${NAMES_BASE}reserved_for/${keyOf("walmart")}`, KEPT_FOR_ACCOUNT],
      [`${NAMES_BASE}owner_of/${keyOf("walmart")}`, KEPT_FOR_ACCOUNT],
      [`${NAMES_BASE}reserved_for/${keyOf("support")}`, HARBOR],
      [`${NAMES_BASE}owner_of/${keyOf("support")}`, CEDAR],
      [`${NAMES_BASE}owner_of/${keyOf("kalux-pro")}`, MILL],
    ]);
    const chain = scriptedChain(answers);
    expect(await checkChainName(chain, "walmart", KEPT_FOR_ACCOUNT)).toBe("kept");
    expect(trustOf("walmart", KEPT_FOR_ACCOUNT)).toBe("kept");
    expect(shownName("walmart", KEPT_FOR_ACCOUNT)).toEqual({ kind: "name", name: "walmart", trust: "kept" });
    // The same name beside another account is not exempt.
    expect(await checkChainName(chain, "walmart", CEDAR as string)).toBe("refused");
    // Kept for one account, held by another.
    expect(await checkChainName(chain, "support", CEDAR as string)).toBe("refused");
    expect(await checkChainName(chain, "support", HARBOR as string)).toBe("refused");
    // Never kept for anyone.
    expect(await checkChainName(chain, "kalux-pro", MILL as string)).toBe("refused");
  });

  it("counts a failed read as refused, and asks again next time", async () => {
    const path = `${NAMES_BASE}reserved_for/${keyOf("walmart")}`;
    const failing = scriptedChain(new Map(), { statuses: { [path]: 503 } });
    expect(await checkChainName(failing, "walmart", KEPT_FOR_ACCOUNT)).toBe("refused");
    expect(exemptionKnown("walmart", KEPT_FOR_ACCOUNT)).toBe(false);
    const working = scriptedChain(
      new Map<string, unknown>([
        [path, KEPT_FOR_ACCOUNT],
        [`${NAMES_BASE}owner_of/${keyOf("walmart")}`, KEPT_FOR_ACCOUNT],
      ]),
    );
    await checkChainNames(working, [{ name: "walmart", account: KEPT_FOR_ACCOUNT }]);
    expect(trustOf("walmart", KEPT_FOR_ACCOUNT)).toBe("kept");
  });
});

describe("the job board and a posting", () => {
  it("leaves postings under a reserved word, an impostor form and a look-alike off the board, counted, and shows one kept for its holder", async () => {
    const postings = [posting(1, CEDAR as string, "sample-cedar-roofing"), posting(2, MILL as string, "support"), posting(3, HARBOR as string, "walmart-jobs"), posting(4, KEPT_BACK_ACCOUNT, "kalux-pro"), ...NAME_POSTINGS];
    const chain = scriptedChain(await boardAnswersWithNames(postings));
    const page = await nextPostings(chain, { kind: "board" }, null);
    if (page.kind !== "ok") throw new Error(page.kind);
    const view = boardView(page.value, NO_FILTERS, false);
    const shown = view.rows.flatMap((r) => (r.kind === "posting" ? [r.posting.business] : []));
    expect(shown.sort()).toEqual(["sample-cedar-roofing", KEPT_FOR_NAME].sort());
    expect(view.keptBack).toBe(4);
    // Asking to see postings whose name moved does not bring them back.
    expect(boardView(page.value, NO_FILTERS, true).keptBack).toBe(4);
    const html = render(<BoardBody state={{ list: page.value, phase: "idle", failure: null }} filters={NO_FILTERS} onFilters={noop} showByName={false} onShowByName={noop} onMore={noop} onRetry={noop} />);
    const text = readable(html);
    expect(text).toContain(CHAIN_NAME.hidden.postings(4));
    for (const name of [...REFUSED, KEPT_BACK_NAME]) expect(text.includes(name), name).toBe(false);
    expect(text).toContain(KEPT_FOR_NAME);
  });

  it("marks a posting opened by its address: the account in the name's place, with the line, and no name", async () => {
    const chain = await sampleBoardWithNames();
    const read = await readPosting(chain, KEPT_BACK_ACCOUNT, sampleId(201));
    if (read.kind !== "ok" || read.value === null) throw new Error("not read");
    for (const html of [render(<PostingDetail posting={read.value} signedIn={false} applyOpen />), render(<PostingCard posting={read.value} name="held" />)]) {
      const text = readable(html);
      expect(text.includes(KEPT_BACK_NAME)).toBe(false);
      expect(text).toContain(CHAIN_NAME.line);
      expect(text).toContain(KEPT_BACK_ACCOUNT);
    }
    const kept = await readPosting(chain, KEPT_FOR_ACCOUNT, sampleId(202));
    if (kept.kind !== "ok" || kept.value === null) throw new Error("not read");
    const text = readable(render(<PostingDetail posting={kept.value} signedIn={false} />));
    expect(text).toContain(KEPT_FOR_NAME);
    expect(text.includes(CHAIN_NAME.line)).toBe(false);
  });
});

describe("the directory, a listing, a profile and a card", () => {
  it("leaves a listing under a name kept back out of the directory, counted, and shows one kept for its holder", async () => {
    const d = await sampleDirectoryWithNames();
    const page = await nextListings(d.context(), { kind: "all" }, null);
    if (page.kind !== "ok") throw new Error(page.kind);
    const view = directoryView(page.value, false);
    const names = view.rows.flatMap((r) => (r.kind === "listing" ? [r.item.listing.business] : []));
    expect(names).toContain(KEPT_FOR_NAME);
    expect(names).not.toContain(KEPT_BACK_NAME);
    expect(view.keptBack).toBe(1);
  });

  it("marks a listing opened by its address, links to no profile by the name, and draws the card with the account", async () => {
    const d = await sampleDirectoryWithNames();
    const chain = d.context();
    const listings = [...d.listings.values()];
    const back = listings.find((l) => l.name === KEPT_BACK_NAME);
    if (!back) throw new Error("no listing");
    const one = await readListing(chain, { poster: back.poster, id: [...d.byBusiness.get(back.poster) ?? []][0] as bigint });
    if (one.kind !== "ok" || one.value.item === null || typeof one.value.item === "string") throw new Error("not read");
    const item = one.value.item;
    for (const html of [render(<ListingDetail item={item} height={one.value.height} contact={null} card={null} />), render(<ListingCard item={item} name="held" height={one.value.height} />)]) {
      expect(readable(html).includes(KEPT_BACK_NAME)).toBe(false);
      expect(html.includes(`#name=${KEPT_BACK_NAME}`)).toBe(false);
      expect(readable(html)).toContain(CHAIN_NAME.line);
    }
    const card = await readProfileCard(chain, KEPT_BACK_NAME);
    if (card.kind !== "ok") throw new Error(card.kind);
    const face = readable(render(<ProfileBody state={{ phase: "done", value: card.value }} onRetry={noop} />));
    expect(face.includes(KEPT_BACK_NAME)).toBe(false);
    expect(face).toContain(KEPT_BACK_ACCOUNT);
    expect(face).toContain(CHAIN_NAME.line);
    const keptCard = await readProfileCard(chain, KEPT_FOR_NAME);
    if (keptCard.kind !== "ok") throw new Error(keptCard.kind);
    const keptFace = readable(render(<ProfileBody state={{ phase: "done", value: keptCard.value }} onRetry={noop} />));
    expect(keptFace).toContain(KEPT_FOR_NAME);
    expect(keptFace.includes(CHAIN_NAME.line)).toBe(false);
  });
});

/**
 * The requests sample with one more answer on the first request, under a name this app keeps back
 * (sent from KEPT_BACK_ACCOUNT): the page shows the account in its place, with the plain line.
 */
function requestsModelWithNames(q: SampleQuery = { as: "customer", absent: false, stage: "idle" }): RequestsModel {
  const model = sampleModel(q);
  const rows = model.mine.rows;
  if (rows === null || rows.length === 0) return model;
  const [first, ...rest] = rows as readonly MineRow[];
  const first_ = first as MineRow;
  const opened = first_.answers.find((a) => a.kind === "opened");
  if (opened === undefined || opened.kind !== "opened") return model;
  const keptBack = { ...opened, business: KEPT_BACK_ACCOUNT, answer: { ...opened.answer, from: (() => { const n = parseName(KEPT_BACK_NAME); if (!n.ok) throw new Error("name"); return n.value; })(), text: "Sample answer, under a name this app keeps back." } };
  const answers = [...first_.answers];
  answers.splice(answers.indexOf(opened) + 1, 0, keptBack);
  return { ...model, mine: { ...model.mine, rows: [{ ...first_, answers }, ...rest] } };
}

describe("an answer to a request, and a conversation", () => {
  it("shows an answer under a name kept back with the account and the line, and the others as names", () => {
    const html = renderToStaticMarkup(
      <RequestsModelProvider value={requestsModelWithNames()}>
        <RequestsHome />
      </RequestsModelProvider>,
    );
    const text = readable(html);
    expect(text.includes(KEPT_BACK_NAME)).toBe(false);
    expect(text).toContain(KEPT_BACK_ACCOUNT);
    expect(text).toContain(CHAIN_NAME.line);
    expect(text).toContain("sample-cedar-roofing");
  });

  it("shows a conversation under a refused name by its account, with the line", () => {
    const id = parseLocalId("a".repeat(32));
    if (!id.ok) throw new Error("id");
    const row = { id: id.value, name: "walmart-jobs", address: HARBOR as string, hello: "connected" as const, requestedBy: null, application: false, lastAt: 1, unread: 0, preview: null, waiting: 0, failed: false };
    const text = readable(renderToStaticMarkup(<ConversationList rows={[row, { ...row, name: "sample-river-bakery" }]} />));
    expect(text.includes("walmart-jobs")).toBe(false);
    expect(text).toContain(HARBOR);
    expect(text).toContain(CHAIN_NAME.line);
    expect(text).toContain("sample-river-bakery");
  });
});

describe("a request read by its id", () => {
  it("takes only the canonical id the list reads give, before anything is read", async () => {
    const asked: string[] = [];
    const chain = scriptedChain(new Map([["block/height/latest", 100]]), { asked, table: REQUESTS_LIVE });
    for (const bad of ["007", "00", "+7", "7.0", "1e3", " 7", (1n << 248n).toString(), "9".repeat(81)]) {
      expect(await readOneRequest({ chain }, bad), bad).toEqual({ ok: false, reason: "bad_id" });
    }
    expect(asked).toEqual([]);
    expect(await readOneRequest({ chain }, "7")).toEqual({ ok: false, reason: "no_request" });
    expect(await readOneRequest({ chain }, "0")).toEqual({ ok: false, reason: "no_request" });
    expect(await readOneRequest({ chain }, ((1n << 248n) - 1n).toString())).toEqual({ ok: false, reason: "no_request" });
    expect(asked.length).toBeGreaterThan(0);
  });
});

// ---- The walk: every view that shows a chain name goes through the helper ------------------------

const root = fileURLToPath(new URL("../..", import.meta.url));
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

/**
 * Every component that shows a name read from the chain, and which names. Each must use the helper
 * (ChainName, NameText with useShownName, or shownText); a new view that shows one must be added here.
 */
const VIEWS: Readonly<Record<string, string>> = {
  "components/jobs/PostingCard.tsx": "a posting's business name, on the board and a business's own list",
  "components/jobs/PostingPage.tsx": "a posting's business name, opened by its address",
  "components/post/RemovedPosting.tsx": "a removed posting's business name, to its poster",
  "components/apply/ApplyParts.tsx": "the business name an application goes to, and where one went",
  "components/directory/parts.tsx": "a listing's business name in the directory, and the name on a card",
  "components/directory/ListingPage.tsx": "a listing's business name, opened by its address",
  "components/directory/ProfilePage.tsx": "a profile's name, opened by link",
  "components/requests/RequestsPages.tsx": "the business name an answer gives",
  "components/messages/MessagesPages.tsx": "the name a conversation is with",
};

/**
 * Names that are shown without the helper, and why each is safe. Anything else that looks like a
 * chain name fails the walk.
 */
const NOT_CHAIN_NAMES: readonly { file: string; pattern: RegExp; why: string }[] = [
  { file: "components/apply/ApplyParts.tsx", pattern: /<bdi>\{(r|row)\.name\}<\/bdi>/g, why: "a name an applicant claims, inside the sealed application; apply/service.ts drops it when reserved" },
  { file: "components/requests/RequestsPages.tsx", pattern: /\{t\.name\}/g, why: "a name the customer typed or picked from businessesInField's list, which the helper filters" },
  { file: "components/cards/JobCard.tsx", pattern: /\{job\.business\}/g, why: "the landing page's own sample card (only landing/ draws it), never a chain name" },
  { file: "components/app/AccountPage.tsx", pattern: /state\.profile\.name/g, why: "the account's own name, from its vault, checked as it was typed" },
];

/** Raw renders of a chain name: `{x.business}`, `fn(x.business)` for words, `x.answer.from` in words, a party's or row's name, a card face's name. */
const RAW = [
  /(?<!=)\{\s*(?![A-Z])[\w.?]+\.business\s*\}/g,
  /(?<!Href|useShownName|ChainName)\(\s*(?![A-Z])[\w.?]+\.business\s*\)/g,
  /answerFrom\(\s*[\w.?]*answer\.from\s*\)/g,
  /(?<!useShownName\(\s*[\w.?]*)them\.name\s*\?\?/g,
  /\{\s*row\.name\s*\?\?/g,
  /name:\s*face\.name/g,
  /(?<!=)\{\s*(?:r|row|t)\.name\s*\}/g,
];

/** Where `source` shows a chain name raw, after the allowed patterns are taken out. */
function rawChainNames(source: string, allowed: readonly RegExp[] = []): string[] {
  let text = source;
  for (const a of allowed) text = text.replace(a, "");
  return RAW.flatMap((r) => [...text.matchAll(r)].map((m) => m[0]));
}

describe("every view that shows a chain name goes through the helper", () => {
  const shipped = files(join(root, "components")).filter((p) => !/\.test\.tsx?$/.test(p) && !p.endsWith("test_support.ts") && !/\/(landing|names)\//.test(p) && !/sample/.test(p));

  it("finds a raw chain name in a planted view", () => {
    expect(rawChainNames(`<p><bdi>{posting.business}</bdi></p>`)).toHaveLength(1);
    expect(rawChainNames(`<p>{APPLY.panel.to(posting.business)}</p>`)).toHaveLength(1);
    expect(rawChainNames(`<p>{R.mine.answerFrom(a.answer.from)}</p>`)).toHaveLength(1);
    expect(rawChainNames(`const name = c.them.name ?? MESSAGES.list.unnamed;`)).toHaveLength(1);
    expect(rawChainNames(`card={{ name: face.name }}`)).toHaveLength(1);
    expect(rawChainNames(`<Link href={profileHref(l.business)}>`)).toHaveLength(0);
    expect(rawChainNames(`<MineAt business={r.business} poster={r.poster} />`)).toHaveLength(0);
    expect(rawChainNames(`const shown = useShownName(posting.business, posting.key.poster);`)).toHaveLength(0);
  });

  it("draws the sample job card only on the landing page", () => {
    for (const path of shipped) if (/from ["'][^"']*cards\/JobCard["']/.test(code(path))) throw new Error(`${relative(root, path)} draws JobCard`);
  });

  it("each listed view uses the helper", () => {
    for (const file of Object.keys(VIEWS)) {
      const text = code(join(root, file));
      expect(/from ["']\.\.\/names\/ChainName["']/.test(text), file).toBe(true);
      expect(/useShownName\(|<ChainName\b/.test(text), file).toBe(true);
    }
  });

  it("no component shows a chain name without the helper", () => {
    for (const path of shipped) {
      const file = relative(root, path);
      const allowed = NOT_CHAIN_NAMES.filter((a) => a.file === file).map((a) => a.pattern);
      const raw = rawChainNames(code(path), allowed);
      expect(raw, file).toEqual([]);
    }
  });

  it("the lists and pages that read a name from the chain check it first", () => {
    const logic: Readonly<Record<string, RegExp>> = {
      "components/jobs/board.ts": /checkChainNames\(|checkChainName\(/,
      "directory/directory.ts": /checkChainNames\(|checkChainName\(/,
      "directory/card.ts": /checkChainName\(/,
      "requests/service.ts": /checkChainNames\(/,
      "requests/private.ts": /checkChainNames\(/,
    };
    for (const [file, pattern] of Object.entries(logic)) expect(pattern.test(code(join(root, file))), file).toBe(true);
  });
});

describe("the words", () => {
  it("follow the voice rules", () => {
    const all = strings(copy).concat([CHAIN_NAME.hidden.postings(1), CHAIN_NAME.hidden.postings(2), CHAIN_NAME.hidden.listings(1), CHAIN_NAME.hidden.businesses(3)]);
    for (const s of all) {
      expect(s.includes(EM_DASH), s).toBe(false);
      for (const f of FISHING) expect(f.test(s.toLowerCase()), s).toBe(false);
      expect(/\bverified\b/i.test(s), s).toBe(false);
    }
  });
});

describe("the fixture never ships", () => {
  it("is imported by no route and no shipped file", () => {
    for (const path of files(root)) {
      if (/\.test\.tsx?$/.test(path) || path.endsWith("test_support.ts")) continue;
      expect(/["'][^"']*names\/test_support["']/.test(code(path)), path).toBe(false);
    }
  });

  it("the exported site, when built, holds none of it", () => {
    const out = join(appRoot, "out");
    if (!existsSync(out)) return;
    for (const name of readdirSync(out, { recursive: true }).map(String)) {
      if (!/\.(html|js|txt)$/.test(name)) continue;
      const text = readFileSync(join(out, name), "utf8");
      for (const mark of ["SAMPLE-FIXTURE-NAMES", KEPT_BACK_NAME, KEPT_FOR_NAME, KEPT_BACK_ACCOUNT]) expect(text.includes(mark), `${name}: ${mark}`).toBe(false);
    }
  });
});

