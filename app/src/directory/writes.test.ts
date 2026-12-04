// Publishing, editing and withdrawing a listing, and issuing, showing and hiding a card, each a
// round trip: the directory's own function, the wallet's real write path (function table, pinned
// editions), a fake Shield, and a fake chain that runs the call as the program would. Chain's
// deployments are replaced here so its own table lists the three programs; writes.real.test.ts
// holds that against the real table nothing is sent.

import { ACCOUNT_KINDS } from "@kalux/core";
import { describe, expect, it, vi } from "vitest";
import { FakeDirectory, SAMPLE_ACCOUNTS } from "../components/directory/sample_directory";
import { issueCard, readOwnCard, readProfileCard, setCardShown } from "./card";
import { nextPage } from "./directory";
import { type ListingDraft, publishListing, publishRoom, updateListing, withdrawListing } from "./publish";
import { shieldOver, writeDeps } from "./test_support";

// The pins are the SHA-256 of each program's stand-in text below ("program <id>;" and a newline).
const PINS = await vi.hoisted(async () => {
  const { CARDS_PROGRAM, LISTINGS_PROGRAM, NAMES_PROGRAM } = await import("../../../packages/chain/src/program_names");
  return {
    [NAMES_PROGRAM]: { edition: 1, sha256: "7095c8ac9def705edaff6f2f4a2b5a06acf419ab355970a1d4dc1eb54871e73c" },
    [LISTINGS_PROGRAM]: { edition: 0, sha256: "73841e1d241f08cc4adaf2cb2dd09c0e846f9c2ca72a3bb025b99db6a4c7c9e1" },
    [CARDS_PROGRAM]: { edition: 0, sha256: "aa367e0845ed6f6481cbc71cd5a25ebd91a394fd246f1209597791dc772244b4" },
  };
});
vi.mock("../../../packages/chain/src/deployments", () => ({ DEPLOYMENTS: { testnet: PINS, mainnet: {} } }));

const { CARDS_PROGRAM, LISTINGS_PROGRAM, NAMES_PROGRAM, buildProgramTable, setCardShownInputs } = await import("@kalux/chain");
const TABLE = buildProgramTable("testnet", PINS);
const idOf = (program: typeof NAMES_PROGRAM | typeof LISTINGS_PROGRAM | typeof CARDS_PROGRAM): string => {
  const entry = TABLE[program];
  if (!entry.present) throw new Error("not in the test table");
  return entry.id;
};
const PROGRAMS = Object.fromEntries(
  ([NAMES_PROGRAM, LISTINGS_PROGRAM, CARDS_PROGRAM] as const).map((p) => [idOf(p), { text: `program ${idOf(p)};\n`, edition: PINS[p].edition }]),
);
const shownCall = setCardShownInputs(true);
if (!shownCall.ok) throw new Error("no set-shown call");
const SET_SHOWN = shownCall.value.function;

const [ME, OTHER, THIRD] = SAMPLE_ACCOUNTS;
const NAME = "sample-cedar-roofing";
const DRAFT: ListingDraft = { headline: "Roof repairs", area: "Bend, Oregon", description: "Cedar shake and metal roofs.", takingClients: true };

// Text that does not deflate: printable ASCII and two-byte letters (Latin, Greek, Cyrillic),
// picked at random, filled to every limit.
const ASCII = Array.from({ length: 94 }, (_, i) => String.fromCharCode(0x21 + i));
const TWO = Array.from({ length: 0x530 - 0xa1 }, (_, i) => 0xa1 + i)
  .filter((c) => c !== 0xad && (c < 0x300 || c >= 0x370) && (c < 0x378 || c > 0x37f))
  .map((c) => String.fromCharCode(c));
function noise(bytes: number, next: () => number): string {
  let out = "";
  for (;;) {
    const set = next() < 0.5 ? ASCII : TWO;
    const c = set[Math.floor(next() * set.length)] as string;
    if (new TextEncoder().encode(out + c).length > bytes) return out;
    out += c;
  }
}
function mulberry(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry(42);
export const NOISE: ListingDraft = { headline: noise(120, rnd), area: noise(120, rnd), description: noise(1500, rnd), takingClients: true };

let seed = 1;
const random = (n: number) => {
  const b = new Uint8Array(n);
  b[0] = seed++;
  b[5] = 0x33;
  return b;
};

function world() {
  const chain = new FakeDirectory({ table: TABLE, programs: PROGRAMS });
  chain.register(NAME, ME, "business", "roofing");
  chain.register("sample-person", THIRD, "person");
  return chain;
}

async function own(chain: FakeDirectory) {
  const r = await nextPage(chain.context(), { kind: "business", account: ME }, null);
  if (r.kind !== "ok") throw new Error(`read failed: ${r.kind}`);
  return r.value;
}

describe("a listing, round trip", () => {
  it("publishes, edits and withdraws, each read back from the chain", async () => {
    const chain = world();
    const { port, fake } = await shieldOver(chain, ME);
    const deps = writeDeps(chain, port, ME);

    const published = await publishListing(deps, { name: NAME, linked: ME }, DRAFT, random);
    expect(published.state).toBe("done");
    expect(fake.calls.execute.map((c) => [c.program, c.function])).toEqual([[idOf(LISTINGS_PROGRAM), "publish"]]);
    const key = published.key;
    if (!key) throw new Error("no key");

    let list = await own(chain);
    expect(list.total).toBe(1);
    const first = list.entries[0];
    expect(first?.kind === "listing" && first.item.text).toEqual({ headline: DRAFT.headline, area: DRAFT.area, description: DRAFT.description });
    expect(first?.kind === "listing" && first.item.listing.fieldOfWork).toBe(6);
    expect(first?.kind === "listing" && first.item.listing.businessName).toBe("held");

    const edited = await updateListing(deps, ME, key, { ...DRAFT, headline: "Roof repairs and new roofs", takingClients: false });
    expect(edited).toEqual({ state: "done" });
    list = await own(chain);
    const after = list.entries[0];
    expect(after?.kind === "listing" && after.item.text.headline).toBe("Roof repairs and new roofs");
    expect(after?.kind === "listing" && after.item.listing.takingClients).toBe(false);

    const withdrawn = await withdrawListing(deps, ME, key);
    expect(withdrawn).toEqual({ state: "done" });
    list = await own(chain);
    expect(list.entries[0]?.kind === "listing" && list.entries[0].item.listing.stored).toBe("withdrawn");
    expect(fake.calls.execute.map((c) => c.function)).toEqual(["publish", "update", "withdraw"]);
  });

  it("a listing withdrawn is refused before signing when withdrawn again or edited", async () => {
    const chain = world();
    const { port, fake } = await shieldOver(chain, ME);
    const deps = writeDeps(chain, port, ME);
    const p = await publishListing(deps, { name: NAME, linked: ME }, DRAFT, random);
    if (!p.key) throw new Error("no key");
    await withdrawListing(deps, ME, p.key);
    const sent = fake.calls.execute.length;
    expect(await withdrawListing(deps, ME, p.key)).toEqual({ state: "refused", reason: "not_listed" });
    expect(await updateListing(deps, ME, p.key, DRAFT)).toEqual({ state: "refused", reason: "not_listed" });
    expect(fake.calls.execute.length).toBe(sent);
  });

  it("Shield declining sends nothing and the chain is unchanged", async () => {
    const chain = world();
    const { port } = await shieldOver(chain, ME, { decline: true });
    const out = await publishListing(writeDeps(chain, port, ME), { name: NAME, linked: ME }, DRAFT, random);
    expect(out.state).toBe("declined");
    expect(chain.board.length).toBe(0);
  });

  it("a write the chain rejects is shown as failed, never as done", async () => {
    const chain = world();
    const { port, rejected } = await shieldOver(chain, ME);
    const deps = writeDeps(chain, port, ME);
    // The chain changes between the check and the block: another listing takes the last place.
    chain.settings.set(0, 1n);
    const send = deps.send;
    const racing = { ...deps, send: async (r: Parameters<typeof send>[0]) => {
      await chain.put(ME, NAME, 999n, { headline: "Other", area: "Bend", description: "" });
      return send(r);
    } };
    const out = await publishListing(racing, { name: NAME, linked: ME }, DRAFT, random);
    expect(out).toEqual({ state: "failed", detail: "rejected" });
    expect(rejected).toEqual(["over_cap"]);
  });
});

describe("refused before Shield is asked", () => {
  async function refusedWith(set: (chain: FakeDirectory) => void, me = { name: NAME as string | null, linked: ME as string | null }, signer: string | null = ME, draft = DRAFT) {
    const chain = world();
    set(chain);
    const { port, fake } = await shieldOver(chain, ME);
    const out = await publishListing(writeDeps(chain, port, signer), me, draft, random);
    expect(fake.calls.execute).toEqual([]);
    return out;
  }

  it("the listing fee setting is not 0", async () => {
    expect(await refusedWith((c) => c.settings.set(1, 100n))).toEqual({ state: "refused", reason: "fee_not_zero" });
  });

  it("the account is at the cap of listed listings", async () => {
    const out = await refusedWith((c) => {
      c.settings.set(0, 2n);
      c.open.set(ME, 2);
    });
    expect(out).toEqual({ state: "refused", reason: "over_cap" });
  });

  it("the name is held by another account", async () => {
    expect(await refusedWith((c) => c.hop(NAME, OTHER, "roofing"))).toEqual({ state: "refused", reason: "name_not_held" });
  });

  it("the name is a person's", async () => {
    const chain = world();
    const { port, fake } = await shieldOver(chain, THIRD);
    expect(await publishListing(writeDeps(chain, port, THIRD), { name: "sample-person", linked: THIRD }, DRAFT, random)).toEqual({ state: "refused", reason: "not_business" });
    expect(fake.calls.execute).toEqual([]);
  });

  it("Shield is not connected, or connected to another account", async () => {
    expect(await refusedWith(() => {}, undefined, null)).toEqual({ state: "refused", reason: "no_wallet" });
    expect(await refusedWith(() => {}, undefined, OTHER)).toEqual({ state: "refused", reason: "other_wallet" });
  });

  it("words core refuses, and words too long for the program's body", async () => {
    expect(await refusedWith(() => {}, undefined, ME, { ...DRAFT, headline: "" })).toEqual({ state: "refused", reason: "bad_text" });
    expect(await refusedWith(() => {}, undefined, ME, NOISE)).toEqual({ state: "refused", reason: "too_long" });
  });

  it("an edit of another account's listing, or of a listing whose name hopped field", async () => {
    const chain = world();
    const { port, fake } = await shieldOver(chain, ME);
    const deps = writeDeps(chain, port, ME);
    const p = await publishListing(deps, { name: NAME, linked: ME }, DRAFT, random);
    if (!p.key) throw new Error("no key");
    const sent = fake.calls.execute.length;
    expect(await updateListing(deps, ME, { poster: OTHER, id: p.key.id }, DRAFT)).toEqual({ state: "refused", reason: "not_yours" });
    chain.hop(NAME, ME, "painting");
    expect(await updateListing(deps, ME, p.key, DRAFT)).toEqual({ state: "refused", reason: "name_not_held" });
    // An old listing can always be withdrawn.
    expect(await withdrawListing(deps, ME, p.key)).toEqual({ state: "done" });
    expect(fake.calls.execute.length).toBe(sent + 1);
  });

  it("publishRoom says how many are listed of the cap", async () => {
    const chain = world();
    chain.open.set(ME, 3);
    const room = await publishRoom(chain.context(), NAME, ME);
    expect(room).toMatchObject({ state: "open", field: "roofing", listed: 3, cap: 5 });
  });
});

describe("a card, round trip", () => {
  it("issues, hides and shows it again, each read back", async () => {
    const chain = world();
    const { port, fake } = await shieldOver(chain, ME);
    const deps = writeDeps(chain, port, ME);
    const me = { name: NAME, linked: ME };
    const now = Date.UTC(2026, 11, 4);

    expect(await readOwnCard(chain.context(), NAME, ME, now)).toEqual({ kind: "ok", value: { state: "none", earlier: false } });
    expect(await issueCard(deps, me, true)).toEqual({ state: "done" });
    const issued = await readOwnCard(chain.context(), NAME, ME, now);
    expect(issued).toMatchObject({ kind: "ok", value: { state: "issued", shown: true, face: { name: NAME, kind: "business", since: "about December 2026" } } });

    const profile = await readProfileCard(chain.context(), NAME, now);
    expect(profile).toMatchObject({ kind: "ok", value: { state: "shown", face: { name: NAME, kind: "business" } } });

    expect(await setCardShown(deps, me, false)).toEqual({ state: "done" });
    expect(await readProfileCard(chain.context(), NAME, now)).toEqual({ kind: "ok", value: { state: "hidden" } });
    expect(await setCardShown(deps, me, true)).toEqual({ state: "done" });
    expect((await readProfileCard(chain.context(), NAME, now)).kind).toBe("ok");
    expect(fake.calls.execute.map((c) => [c.program, c.function, c.inputs])).toEqual([
      [idOf(CARDS_PROGRAM), "issue", ["true"]],
      [idOf(CARDS_PROGRAM), SET_SHOWN, ["false"]],
      [idOf(CARDS_PROGRAM), SET_SHOWN, ["true"]],
    ]);
  });

  it("refuses before signing: no name, already issued, no card, already as asked", async () => {
    const chain = world();
    const { port, fake } = await shieldOver(chain, ME);
    const deps = writeDeps(chain, port, ME);
    expect(await issueCard(deps, { name: null, linked: ME }, true)).toEqual({ state: "refused", reason: "no_name" });
    expect(await setCardShown(deps, { name: NAME, linked: ME }, true)).toEqual({ state: "refused", reason: "no_card" });
    chain.issueCard(NAME, ME, true);
    expect(await issueCard(deps, { name: NAME, linked: ME }, true)).toEqual({ state: "refused", reason: "already_issued" });
    expect(await setCardShown(deps, { name: NAME, linked: ME }, true)).toEqual({ state: "refused", reason: "already_so" });
    chain.hop(NAME, OTHER, "roofing");
    expect(await issueCard(deps, { name: NAME, linked: ME }, true)).toEqual({ state: "refused", reason: "no_name" });
    expect(fake.calls.execute).toEqual([]);
  });

  it("a card an earlier holder left is not drawn, and the new holder can issue over it", async () => {
    const chain = world();
    chain.issueCard(NAME, OTHER, true);
    const now = Date.now();
    expect(await readProfileCard(chain.context(), NAME, now)).toEqual({ kind: "ok", value: { state: "earlier_holder" } });
    expect(await readOwnCard(chain.context(), NAME, ME, now)).toEqual({ kind: "ok", value: { state: "none", earlier: true } });
    const { port } = await shieldOver(chain, ME);
    expect(await issueCard(writeDeps(chain, port, ME), { name: NAME, linked: ME }, true)).toEqual({ state: "done" });
    expect(await readProfileCard(chain.context(), NAME, now)).toMatchObject({ kind: "ok", value: { state: "shown" } });
  });

  it("a person's card says person", async () => {
    const chain = world();
    chain.issueCard("sample-person", THIRD, true);
    const r = await readProfileCard(chain.context(), "sample-person", Date.now());
    expect(r).toMatchObject({ kind: "ok", value: { state: "shown", face: { kind: "person" } } });
    expect(ACCOUNT_KINDS.byKey("person")?.code).toBe(2);
  });

  it("a name nobody holds has no card", async () => {
    const chain = world();
    expect(await readProfileCard(chain.context(), "sample-nobody", Date.now())).toEqual({ kind: "ok", value: { state: "no_name" } });
  });
});
