import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { PRODUCT_NAME } from "@kalux/core";
import { NETWORKS, createExplorer } from "@kalux/chain";
import { ShieldProvider, createFakeShield } from "@kalux/wallet";
import { memoryVault } from "../../account/test_support";
import { readOwnCard, readProfileCard } from "../../directory/card";
import { type ListingList, nextPage, readOne } from "../../directory/directory";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import { type AccountContext, AccountContextProvider } from "../app/session";
import { CardBody } from "./CardPage";
import * as copy from "./copy";
import { DirectoryBody } from "./DirectoryPage";
import { BadLink, ContactArea, ListingBody, ListingCardPart, ListingFromAddress } from "./ListingPage";
import { ProfileBody, ProfileFromAddress } from "./ProfilePage";
import { at, linkProblems } from "../address/test_support";
import { SAMPLE_ACCOUNTS, SAMPLE_HEIGHT, SAMPLE_BUSINESS_NAME, sampleDirectory, sampleListingId } from "./sample_directory";
import { KeptPanel, ListingForm, OwnList, WithdrawConfirm } from "./YourListingsPage";
import type { KeptPublish } from "../../directory/publish";
import { failureText } from "./parts";
import { WHEN } from "../when/copy";
import { listingHref, profileHref } from "./paths";

// The directory pages' words and markup, checked without a browser: every string in copy.ts, and
// each state of the directory, a listing, a business's own list, the card page and a profile,
// filled from the sample directory through chain's readers. Then the source: the sample never
// reaches the real build.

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

// The page is given its address by the test, in place of the browser's.
vi.mock("../address/useAddress", async () => ({ useAddress: (await import("../address/test_support")).useGivenAddress }));

const render = (node: ReactNode) =>
  renderToStaticMarkup(
    <ShieldProvider explorer={explorer} appName={PRODUCT_NAME} port={createFakeShield()}>
      <AccountContextProvider value={visitor()}>{node}</AccountContextProvider>
    </ShieldProvider>,
  );

const body = (list: ListingList | null, extra: Partial<Parameters<typeof DirectoryBody>[0]> = {}, phase: "idle" | "more" | "failed" | "first" | "not_live" = "idle") =>
  render(<DirectoryBody state={{ list, phase, failure: phase === "failed" ? { reason: "server_error", status: 503 } : null }} field={0} showByName={false} onShowByName={noop} onMore={noop} onRetry={noop} {...extra} />);

const DRAFT = { headline: "", area: "", description: "", takingClients: true };
const html: Record<string, string> = {};
const KEPT: KeptPublish = {
  key: { poster: SAMPLE_ACCOUNTS[0] as string, id: 7_771n },
  business: SAMPLE_BUSINESS_NAME,
  takingClients: true,
  text: { headline: "Sample: gutters", area: "Bend, Oregon", description: "" },
  status: "failed",
  problem: "uncertain",
  detail: "time_limit",
  mayLand: true,
};
let all: ListingList;
let first: ListingList;

beforeAll(async () => {
  const d = await sampleDirectory();
  const chain = d.context();
  const f = await nextPage(chain, { kind: "all" }, null);
  if (f.kind !== "ok") throw new Error(f.kind);
  first = f.value;
  const rest = await nextPage(chain, { kind: "all" }, first);
  if (rest.kind !== "ok") throw new Error(rest.kind);
  all = rest.value;
  const own = await nextPage(chain, { kind: "business", account: SAMPLE_ACCOUNTS[0] }, null);
  if (own.kind !== "ok") throw new Error(own.kind);
  const one = await readOne(chain, { poster: SAMPLE_ACCOUNTS[1], id: sampleListingId(15) });
  const mill = await readOne(chain, { poster: SAMPLE_ACCOUNTS[4], id: sampleListingId(4) });
  const withdrawn = await readOne(chain, { poster: SAMPLE_ACCOUNTS[0], id: sampleListingId(6) });
  const removed = await readOne(chain, { poster: SAMPLE_ACCOUNTS[2], id: sampleListingId(8) });
  const broken = await readOne(chain, { poster: SAMPLE_ACCOUNTS[1], id: sampleListingId(7) });
  const shown = await readProfileCard(chain, SAMPLE_BUSINESS_NAME);
  const hidden = await readProfileCard(chain, "sample-valley-farms");
  const earlier = await readProfileCard(chain, "sample-north-clinic");
  const ownCard = await readOwnCard(chain, SAMPLE_BUSINESS_NAME, SAMPLE_ACCOUNTS[0]);
  const noCard = await readOwnCard(chain, "sample-old-mill", SAMPLE_ACCOUNTS[4]);
  for (const r of [one, mill, withdrawn, removed, broken, shown, hidden, earlier, ownCard, noCard]) if (r.kind !== "ok") throw new Error(r.kind);
  const done = <T,>(r: { kind: string; value?: T }) => ({ phase: "done" as const, value: r.value as T });
  const contact = <ContactArea state="ready" onContact={noop} busy={false} outcome={null} />;
  const card = <ListingCardPart state={done(shown)} />;
  const listing = (r: typeof one) => render(<ListingBody state={done(r)} onRetry={noop} contact={contact} card={card} />);
  const cardBody = (state: Parameters<typeof CardBody>[0]["state"], blocked: string | null = null) =>
    render(<CardBody state={state} onRetry={noop} blocked={blocked} busy={false} onIssue={noop} onSwitch={noop} name={SAMPLE_BUSINESS_NAME} />);

  Object.assign(html, {
    dirNotLive: body(null, {}, "not_live"),
    dirLoading: body(null, {}, "first"),
    dirFailed: body(null, {}, "failed"),
    dirEmpty: body({ total: 0, entries: [], next: null, height: 5 }),
    dirEmptyField: body({ total: 0, entries: [], next: null, height: 5 }, { field: 6 }),
    dirFirst: body(first),
    dirMore: body(first, {}, "more"),
    dirMoreFailed: body(first, {}, "failed"),
    dirAll: body(all),
    dirShown: body(all, { showByName: true }),
    listingOpen: listing(one),
    listingMill: listing(mill),
    listingWithdrawn: listing(withdrawn),
    listingRemoved: listing(removed),
    listingBroken: listing(broken),
    listingNone: render(<ListingBody state={{ phase: "done", value: { item: null, height: 5 } }} onRetry={noop} contact={contact} card={card} />),
    listingLoading: render(<ListingBody state={{ phase: "loading" }} onRetry={noop} contact={contact} card={card} />),
    listingNotLive: render(<ListingBody state={{ phase: "not_live" }} onRetry={noop} contact={contact} card={card} />),
    listingFailed: render(<ListingBody state={{ phase: "failed", failure: { reason: "timeout" } }} onRetry={noop} contact={contact} card={card} />),
    contactOut: render(<ContactArea state="logged_out" onContact={noop} busy={false} outcome={null} />),
    contactNotOpen: render(<ContactArea state="not_open" onContact={noop} busy={false} outcome={null} />),
    contactNoName: render(<ContactArea state="no_name" onContact={noop} busy={false} outcome={null} />),
    contactRefused: render(<ContactArea state="ready" onContact={noop} busy={false} outcome={{ ok: false, reason: "own_name" }} />),
    badMissing: render(<BadLink problem="missing" />),
    badPoster: render(<BadLink problem="bad_poster" />),
    badId: render(<BadLink problem="bad_id" />),
    ownList: render(<OwnList state={{ list: own.value, phase: "idle", failure: null }} onMore={noop} onRetry={noop} onRefresh={noop} onEdit={noop} onWithdraw={noop} />),
    ownEmpty: render(<OwnList state={{ list: { total: 0, entries: [], next: null, height: 5 }, phase: "idle", failure: null }} onMore={noop} onRetry={noop} onRefresh={noop} />),
    ownNotLive: render(<OwnList state={{ list: null, phase: "not_live", failure: null }} onMore={noop} onRetry={noop} onRefresh={noop} />),
    form: render(<ListingForm heading={copy.DIRECTORY.form.newHeading} draft={DRAFT} onDraft={noop} field="Roofing" problems={[]} submit={copy.DIRECTORY.form.publish} busyLabel={copy.DIRECTORY.form.publishing} busy={false} blocked={null} onSubmit={noop} />),
    formErrors: render(
      <ListingForm
        heading={copy.DIRECTORY.form.newHeading}
        draft={DRAFT}
        onDraft={noop}
        field="Roofing"
        problems={[
          { field: "headline", code: "required", message: "Write the headline." },
          { field: "description", code: "too_long", message: "The description is too long." },
        ]}
        submit={copy.DIRECTORY.form.publish}
        busyLabel={copy.DIRECTORY.form.publishing}
        busy={false}
        blocked={copy.DIRECTORY.wallet.none}
        onSubmit={noop}
        onCancel={noop}
      />,
    ),
    withdraw: render(<WithdrawConfirm headline="Sample: roofs" busy={false} onYes={noop} onNo={noop} />),
    keptUncertain: render(<KeptPanel kept={KEPT} busy={null} blocked={null} note={null} onRetry={noop} onGiveUp={noop} />),
    keptWalletError: render(<KeptPanel kept={{ ...KEPT, detail: "wallet_error" }} busy={null} blocked={null} note={copy.DIRECTORY.kept.giveUpRefused.may_still_land} onRetry={noop} onGiveUp={noop} />),
    keptAsking: render(<KeptPanel kept={{ ...KEPT, status: "asking", problem: null, detail: null }} busy="retry" blocked={null} note={null} onRetry={noop} onGiveUp={noop} />),
    keptDeclined: render(<KeptPanel kept={{ ...KEPT, problem: "declined", detail: "declined", mayLand: false }} busy={null} blocked={copy.DIRECTORY.wallet.none} note={null} onRetry={noop} onGiveUp={noop} />),
    // An earlier try may still land, and the last try (Try again) stopped before Shield, or Shield did not sign it.
    keptLastRefused: render(<KeptPanel kept={{ ...KEPT, problem: "refused", detail: "busy" }} busy={null} blocked={null} note={null} onRetry={noop} onGiveUp={noop} />),
    keptLastDeclined: render(<KeptPanel kept={{ ...KEPT, problem: "declined", detail: "declined" }} busy={null} blocked={null} note={null} onRetry={noop} onGiveUp={noop} />),
    keptSample: render(<KeptPanel kept={KEPT} sample busy={null} blocked={null} note={null} onRetry={noop} onGiveUp={noop} />),
    formPending: render(<ListingForm heading={copy.DIRECTORY.form.newHeading} draft={DRAFT} onDraft={noop} field="Roofing" problems={[]} submit={copy.DIRECTORY.form.publish} busyLabel={copy.DIRECTORY.form.publishing} busy={false} blocked={copy.DIRECTORY.kept.blocked} onSubmit={noop} />),
    cardIssued: cardBody(done(ownCard)),
    cardNone: cardBody(done(noCard), copy.DIRECTORY.wallet.none),
    cardNoName: cardBody({ phase: "done", value: { state: "no_name" } }),
    cardNotLive: cardBody({ phase: "not_live" }),
    cardLoading: cardBody({ phase: "loading" }),
    profileShown: render(<ProfileBody state={done(shown)} onRetry={noop} />),
    profileHidden: render(<ProfileBody state={done(hidden)} onRetry={noop} />),
    profileEarlier: render(<ProfileBody state={done(earlier)} onRetry={noop} />),
    profileNotLive: render(<ProfileBody state={{ phase: "not_live" }} onRetry={noop} />),
  });
}, 60_000);

function copyStrings(value: unknown): string[] {
  if (typeof value === "function") {
    const out = (value as (...a: unknown[]) => unknown)(3, 3);
    const again = (value as (...a: unknown[]) => unknown)("Sample", "Sample");
    return [out, again].flatMap((s) => (typeof s === "string" ? [s] : s && typeof s === "object" ? strings(s) : []));
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return Object.values(value).flatMap(copyStrings);
  return strings(value);
}

describe("the directory pages' words", () => {
  const words = copyStrings(copy);
  let everything = "";
  beforeAll(() => {
    everything = [...words, ...Object.values(html).flatMap((h) => [readable(h), ...spoken(h)])].join("\n").toLowerCase();
  });

  it("has words to check", () => {
    expect(words.length).toBeGreaterThan(120);
  });

  it("has no em dash and no word from fishing", () => {
    for (const text of words) expect(text.includes(EM_DASH), text).toBe(false);
    for (const [page, h] of Object.entries(html)) expect(h.includes(EM_DASH), page).toBe(false);
    for (const word of FISHING) expect(word.exec(everything)?.[0], String(word)).toBeUndefined();
  });

  it("claims no protection that is not built, nothing live, nothing sent or published before the chain says so (rule K-04)", () => {
    const forbidden: readonly (string | RegExp)[] = [
      "end-to-end",
      "anonymous",
      "untraceable",
      "guarantee",
      "100%",
      "live now",
      "now live",
      "launched",
      "our server",
      "we store",
      "we keep",
      "synced",
      "backed up",
      "in the cloud",
      "encrypted",
      "verified",
      "private",
      /(?<!nothing )has been (sent|published|issued)\b/,
      /\b(is|are) erased\b/,
    ];
    for (const claim of forbidden) {
      const found = typeof claim === "string" ? everything.includes(claim) : claim.test(everything);
      expect(found, String(claim)).toBe(false);
    }
    for (const m of everything.matchAll(/\b(is|are) live\b/g)) expect(everything.slice(Math.max(0, m.index - 60), m.index), m[0]).toMatch(/\bwhen\b|nothing $/);
    // A write is called done only once it is in a block.
    for (const done of [copy.DIRECTORY.outcome.published, copy.DIRECTORY.outcome.saved, copy.DIRECTORY.outcome.withdrawn, copy.DIRECTORY.outcome.issued]) expect(done).toMatch(/in a block/);
    for (const refusal of Object.values(copy.DIRECTORY.refusals)) expect(refusal).toMatch(/Nothing was signed|[Nn]othing was asked of Shield/);
  });

  it("says before signing that a listing and a card are public and permanent", () => {
    expect(readable(html.form ?? "")).toContain(copy.DIRECTORY.form.public);
    expect(copy.DIRECTORY.form.public).toMatch(/public/);
    expect(copy.DIRECTORY.form.public).toMatch(/history/);
    for (const page of ["cardIssued", "cardNone"]) expect(readable(html[page] ?? ""), page).toContain(copy.DIRECTORY.ownCard.publicNote);
    expect(copy.DIRECTORY.ownCard.publicNote).toMatch(/public and permanent/);
    expect(copy.DIRECTORY.ownCard.publicNote).toMatch(/does not erase/);
  });

  it("says how times are worked out, and with no block time read the card names its block, not a month", () => {
    for (const page of ["dirFirst", "listingOpen", "ownList"]) expect(readable(html[page] ?? ""), page).toContain(WHEN.note);
    expect(readable(html.cardIssued ?? "")).toMatch(/Block [0-9,]+/);
    expect(readable(html.cardIssued ?? "")).toContain(WHEN.card.blockOnlyNote);
    const months = /January|February|March|April|May|June|July|August|September|October|November|December/;
    for (const page of ["cardIssued", "listingOpen", "profileShown"]) expect(readable(html[page] ?? ""), page).not.toMatch(months);
  });
});

describe("the directory's states", () => {
  it("says plainly what opens when the listings program is live", () => {
    expect(readable(html.dirNotLive ?? "")).toContain(copy.DIRECTORY.notLive.title);
    expect(html.dirNotLive).toContain(copy.DIRECTORY.beingBuilt);
  });

  it("holds the list's place while reading, with a line for screen readers", () => {
    expect(html.dirLoading).toContain('aria-busy="true"');
    expect(html.dirLoading).toContain(copy.DIRECTORY.directory.loading);
  });

  it("puts the chain's reason in plain words, with a retry", () => {
    expect(readable(html.dirFailed ?? "")).toContain(failureText({ reason: "server_error" }));
    expect(readable(html.dirFailed ?? "")).toContain(copy.DIRECTORY.retry);
    expect(failureText({ reason: "rate_limited", retryAfterMs: 12_000 })).toContain("about 12 seconds");
    expect(failureText({ reason: "made_up" })).toContain("made_up");
  });

  it("an empty directory, and an empty field, say so", () => {
    expect(readable(html.dirEmpty ?? "")).toContain(copy.DIRECTORY.directory.empty.title);
    expect(readable(html.dirEmptyField ?? "")).toContain("No listing in Roofing yet.");
  });

  it("says where it is, and offers the next page until the end", () => {
    const f = readable(html.dirFirst ?? "");
    expect(f).toContain("Read 12 of 15 listings, newest first.");
    expect(f).toContain(copy.DIRECTORY.directory.loadMore);
    expect(f).not.toContain(copy.DIRECTORY.directory.end);
    const a = readable(html.dirAll ?? "");
    expect(a).toContain("Read 15 of 15 listings");
    expect(a).toContain(copy.DIRECTORY.directory.end);
    expect(html.dirMore).toContain('aria-busy="true"');
    expect(readable(html.dirMoreFailed ?? "")).toContain(copy.DIRECTORY.retry);
  });

  it("marks the gap, leaves out what was withdrawn, hides the hopped name with a count, and never shows removed", () => {
    const a = readable(html.dirAll ?? "");
    expect(a).toContain(copy.DIRECTORY.gap.title);
    expect(a).toContain("Listing 7 of 15, counted from the first one published.");
    expect(a).toContain("1 withdrawn listing left out.");
    expect(a).toContain("1 listing hidden");
    expect(a).not.toContain("rough-sawn lumber");
    expect(a).not.toContain("farm stand produce");
    expect(a).not.toContain("gutter cleaning");
    const s = readable(html.dirShown ?? "");
    expect(s).toContain("rough-sawn lumber");
    expect(s).toContain(copy.DIRECTORY.card.nameNotHeld);
    expect(s).toContain(copy.DIRECTORY.directory.hide);
  });

  it("shows each card's field of work, area, whether it takes clients, and links to the listing", () => {
    const a = html.dirAll ?? "";
    expect(readable(a)).toContain("Home care");
    expect(readable(a)).toContain(copy.DIRECTORY.card.notTaking);
    // Next writes a link's address without the trailing slash; the export serves both.
    expect(a).toContain(listingHref({ poster: SAMPLE_ACCOUNTS[1], id: sampleListingId(15) }).replace("/#", "#").replace(/&/g, "&amp;"));
  });
});

describe("one listing's states", () => {
  it("shows every fact, that it is public, the business's card and Contact", () => {
    const o = readable(html.listingOpen ?? "");
    for (const words of ["Sample: coffee cart for markets and fairs", "sample-harbor-cafe", "Catering", "Astoria, Oregon", copy.DIRECTORY.listing.public, copy.DIRECTORY.listing.cardHeading, copy.DIRECTORY.contact.button, copy.DIRECTORY.contact.line]) expect(o).toContain(words);
    expect(html.listingOpen).toContain(profileHref("sample-harbor-cafe").replace("/#", "#"));
  });

  it("warns when the business name is no longer held in its field, and offers no Contact or card then", () => {
    const m = readable(html.listingMill ?? "");
    expect(m).toContain(copy.DIRECTORY.listing.nameNotHeld.title);
    expect(m).not.toContain(copy.DIRECTORY.contact.button);
    expect(m).not.toContain(copy.DIRECTORY.listing.cardHeading);
  });

  it("never links a name its publisher no longer holds to the profile of whoever holds it now", async () => {
    // Cedar's name released and taken by another account in the same field, which shows its own card.
    const d = await sampleDirectory();
    d.hop(SAMPLE_BUSINESS_NAME, SAMPLE_ACCOUNTS[4], "roofing");
    d.issueCard(SAMPLE_BUSINESS_NAME, SAMPLE_ACCOUNTS[4], true);
    const r = await readOne(d.context(), { poster: SAMPLE_ACCOUNTS[0], id: sampleListingId(14) });
    if (r.kind !== "ok" || r.value.item === null || typeof r.value.item === "string") throw new Error("not read");
    expect(r.value.item.listing.businessName).toBe("not_held");
    expect(await readProfileCard(d.context(), SAMPLE_BUSINESS_NAME)).toMatchObject({ kind: "ok", value: { state: "shown" } });
    const page = render(<ListingBody state={{ phase: "done", value: r.value }} onRetry={noop} contact={<p>CONTACT</p>} card={<p>CARD</p>} />);
    expect(readable(page)).toContain("Sample: free roof checks after a storm");
    expect(readable(page)).toContain(SAMPLE_BUSINESS_NAME);
    expect(readable(page)).toContain(copy.DIRECTORY.listing.nameNotHeld.title);
    expect(page).not.toContain("/profile");
    expect(readable(page)).not.toContain(copy.DIRECTORY.listing.profile);
    expect(page).not.toContain("CONTACT");
    expect(page).not.toContain("CARD");
    // Held, both links are there.
    expect((html.listingOpen ?? "").match(/href="[^"]*profile[^"]*"/g)).toHaveLength(2);
  });

  it("a withdrawn listing says so and offers no Contact; a removed one shows none of its words", () => {
    expect(readable(html.listingWithdrawn ?? "")).toContain(copy.DIRECTORY.listing.withdrawn);
    expect(readable(html.listingWithdrawn ?? "")).not.toContain(copy.DIRECTORY.contact.button);
    expect(readable(html.listingRemoved ?? "")).toContain(copy.DIRECTORY.listing.removed.title);
    expect(readable(html.listingRemoved ?? "")).not.toContain("farm stand");
    expect(readable(html.listingBroken ?? "")).toContain(copy.DIRECTORY.listing.bad.title);
    expect(readable(html.listingNone ?? "")).toContain(copy.DIRECTORY.listing.none.title);
  });

  it("says what is wrong with a bad link, and that nothing was read", () => {
    expect(readable(html.badMissing ?? "")).toContain(copy.DIRECTORY.listing.badLink.missing);
    expect(readable(html.badPoster ?? "")).toContain(copy.DIRECTORY.listing.badLink.bad_poster);
    expect(readable(html.badId ?? "")).toContain(copy.DIRECTORY.listing.badLink.line);
  });

  it("Contact asks a visitor to log in, says why it is not offered, and says why it could not start", () => {
    expect(readable(html.contactOut ?? "")).toContain(copy.DIRECTORY.contact.logIn);
    expect(readable(html.contactNotOpen ?? "")).toContain(copy.DIRECTORY.contact.notOpen);
    expect(readable(html.contactNoName ?? "")).toContain(copy.DIRECTORY.contact.noName);
    expect(readable(html.contactRefused ?? "")).toContain(copy.DIRECTORY.contact.reasons.own_name);
  });
});

describe("a business's own listings", () => {
  it("lists every one with its status, with Edit and Withdraw on the listed ones", () => {
    const o = readable(html.ownList ?? "");
    expect(o).toContain("Read 4 of 4 listings");
    expect(o).toContain(copy.DIRECTORY.status.withdrawn);
    expect((html.ownList ?? "").match(new RegExp(`>${copy.DIRECTORY.yours.withdraw}<`, "g"))?.length).toBe(3);
    expect(readable(html.ownEmpty ?? "")).toContain(copy.DIRECTORY.yours.empty.title);
    expect(readable(html.ownNotLive ?? "")).toContain(copy.DIRECTORY.notLive.title);
  });

  it("the form labels every field, ties each error to its field, and says why nothing can be sent", () => {
    const f = html.formErrors ?? "";
    expect(f).toContain('aria-invalid="true"');
    expect(readable(f)).toContain("Write the headline.");
    expect(readable(f)).toContain("The description is too long.");
    expect(readable(f)).toContain(copy.DIRECTORY.wallet.none);
    expect(f).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
    expect(readable(html.form ?? "")).toContain(copy.DIRECTORY.form.field("Roofing"));
  });

  it("asks before withdrawing, and says what stays", () => {
    expect(readable(html.withdraw ?? "")).toContain(copy.DIRECTORY.withdraw.title);
    expect(readable(html.withdraw ?? "")).toContain(copy.DIRECTORY.withdraw.line);
  });
});

describe("a listing kept on its way (audit C3)", () => {
  it("shows what it says, how its last try ended, and Try again", () => {
    const u = readable(html.keptUncertain ?? "");
    expect(u).toContain(copy.DIRECTORY.kept.heading);
    expect(u).toContain("Sample: gutters");
    expect(u).toContain(copy.DIRECTORY.kept.states.uncertain);
    expect(u).toContain(copy.DIRECTORY.kept.retry);
    expect(readable(html.keptWalletError ?? "")).toContain(copy.DIRECTORY.kept.states.walletError);
    expect(readable(html.keptAsking ?? "")).toContain(copy.DIRECTORY.kept.states.asking);
    expect(readable(html.keptAsking ?? "")).toContain(copy.DIRECTORY.kept.retrying);
  });

  it("offers Give up only when it surely never reached the network, and says why not otherwise", () => {
    for (const page of ["keptUncertain", "keptWalletError", "keptAsking"]) {
      expect(readable(html[page] ?? ""), page).not.toContain(`${copy.DIRECTORY.kept.giveUp}`);
      expect(readable(html[page] ?? ""), page).toContain(copy.DIRECTORY.kept.mayLandNote);
    }
    expect(readable(html.keptDeclined ?? "")).toContain(copy.DIRECTORY.kept.giveUp);
    expect(readable(html.keptDeclined ?? "")).toContain(copy.DIRECTORY.kept.states.declined);
    expect(readable(html.keptWalletError ?? "")).toContain(copy.DIRECTORY.kept.giveUpRefused.may_still_land);
  });

  it("a last try that sent nothing does not hide an earlier try that may still land", () => {
    const refused = readable(html.keptLastRefused ?? "");
    expect(refused).toContain(copy.DIRECTORY.kept.earlier.refused);
    expect(refused).not.toContain(copy.DIRECTORY.kept.states.refused);
    expect(refused).toContain(copy.DIRECTORY.kept.mayLandNote);
    expect(refused).not.toContain(`${copy.DIRECTORY.kept.giveUp}`);
    const declined = readable(html.keptLastDeclined ?? "");
    expect(declined).toContain(copy.DIRECTORY.kept.earlier.declined);
    expect(declined).not.toContain(copy.DIRECTORY.kept.states.declined);
    for (const words of Object.values(copy.DIRECTORY.kept.earlier)) {
      expect(words).toMatch(/last try/);
      expect(words).toMatch(/An earlier try may still land\.$/);
    }
  });

  it("Try again is off while Shield is not connected to the linked account, and says why", () => {
    expect(readable(html.keptDeclined ?? "")).toContain(copy.DIRECTORY.wallet.none);
    expect(html.keptDeclined).toMatch(/<button[^>]*disabled[^>]*>Try again</);
  });

  it("the form says why a new publish waits while one may still land", () => {
    expect(readable(html.formPending ?? "")).toContain(copy.DIRECTORY.kept.blocked);
    expect(html.formPending).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
  });

  it("a sample is labelled Sample and says nothing was asked of Shield", () => {
    expect(readable(html.keptSample ?? "")).toContain("Sample");
    expect(readable(html.keptSample ?? "")).toContain(copy.DIRECTORY.kept.sampleNote);
  });
});

describe("the card", () => {
  it("shows only the name, the kind of account and the block it was issued in", () => {
    const c = readable(html.cardIssued ?? "");
    expect(c).toContain(SAMPLE_BUSINESS_NAME);
    expect(c).toContain("Business");
    // Rendered with no block time and no chain height: the block, and no "since" at all.
    expect(c).toContain(WHEN.card.block);
    expect(c).not.toContain(WHEN.card.since);
    const rows = (html.cardIssued ?? "").match(/<dt/g) ?? [];
    expect(rows.length).toBe(2);
    expect(c).toContain(copy.DIRECTORY.ownCard.hide);
  });

  it("offers to issue a card that is not issued, shown or hidden from the start", () => {
    const n = html.cardNone ?? "";
    expect(readable(n)).toContain(copy.DIRECTORY.ownCard.issue);
    expect(readable(n)).toContain(copy.DIRECTORY.ownCard.startHidden);
    expect(readable(n)).toContain(copy.DIRECTORY.wallet.none);
    expect(readable(html.cardNoName ?? "")).toContain(copy.DIRECTORY.ownCard.noName.title);
    expect(readable(html.cardNotLive ?? "")).toContain(copy.DIRECTORY.ownCard.notLive.title);
  });

  it("a profile draws a shown card, and nothing for a hidden one or one an earlier holder left", () => {
    expect(readable(html.profileShown ?? "")).toContain(SAMPLE_BUSINESS_NAME);
    expect(html.profileHidden).not.toContain("<dl");
    expect(readable(html.profileHidden ?? "")).toContain(copy.DIRECTORY.profile.states.hidden.title);
    expect(html.profileEarlier).not.toContain("<dl");
    expect(readable(html.profileEarlier ?? "")).toContain(copy.DIRECTORY.profile.states.earlier_holder.title);
    expect(readable(html.profileNotLive ?? "")).toContain(copy.DIRECTORY.ownCard.notLive.title);
  });
});

describe("the directory pages' markup", () => {
  it("points every aria reference at something on the page", () => {
    for (const [page, h] of Object.entries(html)) {
      for (const m of h.matchAll(/aria-(?:describedby|labelledby)="([^"]*)"/g)) {
        for (const id of (m[1] ?? "").split(" ")) expect(h.includes(`id="${id}"`), `${page}: ${id}`).toBe(true);
      }
      for (const m of h.matchAll(/<input[^>]*\sid="([^"]+)"/g)) expect(h.includes(`for="${m[1]}"`) || /type="radio"/.test(m[0]), `${page}: ${m[1]}`).toBe(true);
    }
  });

  it("sets what a business wrote in its own direction, and lets it break anywhere", () => {
    expect(html.listingOpen).toContain('dir="auto"');
    expect(html.dirAll).toContain("[overflow-wrap:anywhere]");
  });

  it("clamps a long headline inside its link, so nothing around the link cuts its focus ring", () => {
    const headings = [...(html.dirAll ?? "").matchAll(/<h3 class="([^"]*)"><a [^>]*class="([^"]*)"[^>]*><span class="([^"]*)">/g)];
    expect(headings.length).toBeGreaterThan(0);
    for (const [, h3, link, span] of headings) {
      expect(h3).not.toMatch(/line-clamp|overflow-hidden|truncate/);
      expect(link).toContain("focus-visible:outline-2");
      expect(span).toContain("line-clamp-2");
    }
  });
});

describe("a listing's address and a profile's", () => {
  const key = { poster: SAMPLE_ACCOUNTS[0], id: sampleListingId(1) };
  const bad = copy.DIRECTORY.listing.badLink;

  it("opens the listing named after #", () => {
    const page = readable(at(listingHref(key), () => render(<ListingFromAddress />)));
    expect(page).not.toContain(bad.title);
    expect(page).toContain(copy.DIRECTORY.listing.loading);
  });

  it("names no listing when the poster and id are in the query: the page says so and reads nothing", () => {
    const page = readable(at(`/directory/listing/?poster=${key.poster}&id=${key.id}`, () => render(<ListingFromAddress />)));
    expect(page).toContain(bad.title);
    expect(page).toContain(bad.missing);
    expect(page).toContain(bad.line);
    expect(page).not.toContain(copy.DIRECTORY.listing.loading);
  });

  it("opens the profile of the name after #", () => {
    const page = readable(at(profileHref(SAMPLE_BUSINESS_NAME), () => render(<ProfileFromAddress />)));
    expect(page).toContain(copy.DIRECTORY.profile.heading(SAMPLE_BUSINESS_NAME));
    expect(page).not.toContain(copy.DIRECTORY.profile.bad.title);
  });

  it("names no profile when the name is in the query: the page says so and reads nothing", () => {
    const page = readable(at(`/profile/?name=${SAMPLE_BUSINESS_NAME}`, () => render(<ProfileFromAddress />)));
    expect(page).toContain(copy.DIRECTORY.profile.bad.title);
    expect(page).toContain(copy.DIRECTORY.profile.bad.line);
    expect(page).not.toContain(SAMPLE_BUSINESS_NAME);
  });

  it("shows nothing until the page runs in a browser", () => {
    expect(render(<ListingFromAddress />)).toBe("");
    expect(render(<ProfileFromAddress />)).toBe("");
  });

  it("no link on any of these pages carries a query or goes to a path the app has no page for", () => {
    expect(Object.keys(html).length).toBeGreaterThan(10);
    for (const [page, h] of Object.entries(html)) expect(linkProblems(h), page).toEqual([]);
    expect(Object.values(html).join("")).toMatch(/href="\/directory\/listing\/?#poster=aleo1[a-z0-9]+&amp;id=[0-9]+"/);
  });
});

describe("the source", () => {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const appRoot = fileURLToPath(new URL("../../..", import.meta.url));
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
    });
  }
  const shipped = files(root).filter((p) => !/\.test\.tsx?$/.test(p) && !p.endsWith("test_support.ts"));
  const code = (p: string) =>
    readFileSync(p, "utf8")
      .split("\n")
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .join("\n");

  it("imports the sample directory only from the sample build's source, and that one from nowhere", () => {
    for (const path of shipped) {
      const text = code(path);
      if (!path.endsWith("directory/sample_source.ts")) expect(/from ["'][^"']*sample_directory["']/.test(text), path).toBe(false);
      expect(/["'][^"']*directory\/sample_source["']|["']\.\/sample_source["']/.test(text) && !path.includes("/jobs/"), path).toBe(false);
    }
    expect(code(join(root, "components/directory/source.ts"))).toContain("SAMPLE_BUILD: boolean = false");
  });

  it("never writes out a program or function name, and never the product's name", () => {
    const dirs = [join(root, "components/directory"), join(root, "directory"), join(root, "app/(app)/directory"), join(root, "app/(app)/card"), join(root, "app/(app)/profile")];
    for (const path of dirs.flatMap(files)) {
      // The fake chain stands in for the programs, so it names their functions; it never ships (below).
      if (/\.test\.tsx?$/.test(path) || path.endsWith("test_support.ts") || path.endsWith("sample_directory.ts")) continue;
      const text = code(path);
      expect(/kalux_[a-z]+_v\d+|\.aleo\b/.test(text), path).toBe(false);
      expect(/["'](publish|update|withdraw|issue|set_shown)["']/.test(text), path).toBe(false);
      expect(/\bKalux\b/.test(text), path).toBe(false);
      expect(text.includes(EM_DASH), path).toBe(false);
    }
  });

  it("the exported site, when built, holds none of the sample", () => {
    const out = join(appRoot, "out");
    if (!existsSync(out)) return;
    const exported = readdirSync(out, { recursive: true }).map(String).filter((n) => /\.(html|js|txt|css)$/.test(n)).map((n) => join(out, n));
    expect(exported.length).toBeGreaterThan(10);
    expect(existsSync(join(out, "directory", "index.html"))).toBe(true);
    for (const path of exported) {
      const text = readFileSync(path, "utf8");
      expect(text.includes("sample-cedar-roofing"), path).toBe(false);
      expect(text.includes("sample-north-clinic"), path).toBe(false);
      expect(text.includes(String(SAMPLE_HEIGHT)), path).toBe(false);
      expect(text.includes("sample-old-mill"), path).toBe(false);
      expect(text.includes("Sample: cedar shake"), path).toBe(false);
    }
  });
});
