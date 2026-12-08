import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MARK_CHECKS, type Name } from "@kalux/core";
import { ADDRESS_A } from "../../account/test_support";
import { type OwnMark, readOwnMark } from "../../marks/accept";
import { type AskRefusal, type Asks, askToken } from "../../marks/ask";
import { fakeMarks } from "../../marks/test_support";
import { EM_DASH, FISHING, readable, strings } from "../copy_rules";
import { AskForNameLine } from "./AskForNameLine";
import { AskNamePage, YourMarkPage } from "./AskPages";
import * as askCopy from "./ask_copy";
import { ASK, askRefusalLine } from "./ask_copy";
import { type MarkAsksModel, MarkAsksProvider, acceptLine } from "./ask_model";

// The pages of asking for a name or a mark and of accepting one (business-mark.md, slice M5),
// drawn over the app's own readers on a fake marks program, and the proof that their sample never
// reaches the real build.

const BANNED = [/\bverif(y|ied|ies|ication)\b/i, /\btrust(ed|worthy)?\b/i, /\bsafe(ty|ly)?\b/i, /\bofficial(ly)?\b/i];
const MARKER = "aleo1dcqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq48vpzh";
const NAME = "cedar-roofing" as Name;

const ASKS: Asks = {
  v: 1,
  asks: [
    { kind: "mark", name: NAME, domain: "cedar-roofing.com", account: ADDRESS_A, network: "testnet", official: false, at: Date.UTC(2026, 11, 1) },
    { kind: "name", name: "paypal" as Name, domain: "paypal.com", account: ADDRESS_A, network: "testnet", official: true, at: Date.UTC(2026, 10, 28) },
  ],
};

function model(over: Partial<MarkAsksModel> = {}): MarkAsksModel {
  const no = async () => ({ ok: false, line: "no" });
  return {
    sample: false,
    role: "business",
    name: NAME,
    wallet: ADDRESS_A,
    network: "testnet",
    marksLive: true,
    connected: true,
    busy: false,
    asks: ASKS,
    own: { kind: "none" },
    pending: { kind: "none" },
    keep: async () => ({ ok: false, refusal: { reason: "damaged" } }),
    remove: no,
    accept: no,
    refresh: async () => undefined,
    ...over,
  };
}

const page = (m: MarkAsksModel, which: "mine" | "name" = "mine") =>
  readable(renderToStaticMarkup(<MarkAsksProvider value={m}>{which === "mine" ? <YourMarkPage /> : <AskNamePage initialName="paypal" />}</MarkAsksProvider>));

async function waitingFor(change?: (f: ReturnType<typeof fakeMarks>) => void): Promise<OwnMark> {
  const f = fakeMarks();
  f.register(NAME, ADDRESS_A, "business");
  f.addMarker(MARKER);
  f.mark(NAME, { holder: ADDRESS_A, by: MARKER, checks: MARK_CHECKS.DOMAIN_FILE | MARK_CHECKS.DOMAIN_DNS, domain: "cedar-roofing.com" });
  change?.(f);
  const own = await readOwnMark(f.chain, NAME, ADDRESS_A);
  expect(own.kind).toBe("waiting");
  return own;
}

describe("Your mark", () => {
  it("a mark waiting: its label, what was checked, who made it, the public note and the accept", async () => {
    const text = page(model({ own: await waitingFor() }));
    expect(text).toContain(ASK.mine.waitingHeading);
    expect(text).toContain("Domain checked: cedar-roofing.com");
    expect(text).toContain("checked that the website cedar-roofing.com names this account.");
    expect(text).toContain(MARKER);
    expect(text).toContain(ASK.own.acceptPublic);
    expect(text).toContain(ASK.own.accept);
    expect(text).not.toContain(ASK.own.connect);
  });

  it("while Shield is not connected the accept is disabled and the page says why", async () => {
    const html = renderToStaticMarkup(
      <MarkAsksProvider value={model({ own: await waitingFor(), connected: false })}>
        <YourMarkPage />
      </MarkAsksProvider>,
    );
    expect(readable(html)).toContain(ASK.own.connect);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Accept this mark<\/button>/);
  });

  it("a mark no page would show: why, and no accept button", async () => {
    const text = page(model({ own: await waitingFor((f) => f.addMarker(MARKER, f.height - 5 * 28_800)) }));
    expect(text).toContain(ASK.own.wouldNotShow);
    expect(text).toContain(ASK.own.why.marker_void);
    expect(text).not.toContain(ASK.own.accept);
  });

  it("a mark whose marker the admin never named: the page never calls that account a named marker", async () => {
    const OTHER = "aleo1duqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqnpuhcg";
    const own = await waitingFor((f) => f.set(NAME, { by: OTHER }));
    const text = page(model({ own }));
    expect(text).toContain(ASK.own.why.marker_unknown);
    expect(text).toContain(`Made by the account ${OTHER} at block`);
    // The page's lead says what a mark is in general; the waiting mark's own line never names this account a marker.
    expect(text).not.toContain(`${OTHER}, a marker named by`);
    expect(text).not.toContain(ASK.own.accept);
    // A retired marker is said to be retired; a named one is said to be named.
    expect(page(model({ own: await waitingFor((f) => f.addMarker(MARKER, f.height - 5 * 28_800)) }))).toContain("a marker the admin retired");
    expect(page(model({ own: await waitingFor() }))).toContain("a marker named by the Kalux admin");
  });

  it("a look-alike domain is never drawn in the label's form, under It would read or as a check sentence", async () => {
    const own = await waitingFor((f) => f.mark(NAME, { holder: ADDRESS_A, by: MARKER, checks: 1, domain: "paypa1.com" }));
    expect(own.kind === "waiting" && own.wouldNotShow).toBe("look_alike");
    const text = page(model({ own }));
    expect(text).toContain(ASK.own.why.look_alike);
    expect(text).not.toContain("Domain checked: paypa1.com");
    expect(text).not.toContain("paypa1");
    expect(text).not.toContain(ASK.own.label);
    expect(text).not.toContain("checked that the website paypa1.com");
    expect(text).not.toContain(ASK.own.accept);
  });

  it("an accept that may still land: no Accept, only Read again, until the wait is over; then a warning above it", async () => {
    const own = await waitingFor();
    const held = renderToStaticMarkup(
      <MarkAsksProvider value={model({ own, pending: { kind: "holding", at: 1 } })}>
        <YourMarkPage />
      </MarkAsksProvider>,
    );
    expect(readable(held)).toContain(ASK.own.pendingHolding);
    expect(readable(held)).toContain(ASK.own.readAgain);
    expect(held).not.toContain(ASK.own.accept);
    for (const pending of [{ kind: "may_land", at: 1 }, { kind: "damaged" }] as const) {
      const text = page(model({ own, pending }));
      expect(text).toContain(ASK.own.pendingMayLand);
      expect(text).toContain(ASK.own.accept);
    }
    expect(page(model({ own }))).not.toContain(ASK.own.pendingMayLand);
  });

  it("an accept that reached the chain says the mark shows only when the mark read again is the one shown and shows", () => {
    expect(acceptLine({ ok: true, outcome: { kind: "accepted" } })).toEqual({ ok: true, line: ASK.outcome.accepted });
    for (const kind of ["accepted_other", "accepted_hidden", "unconfirmed"] as const) {
      const said = acceptLine({ ok: true, outcome: { kind } });
      expect(said.ok, kind).toBe(false);
      expect(said.line, kind).not.toContain("now shows");
    }
    expect(acceptLine({ ok: false, reason: "pending", now: null }).line).toBe(ASK.outcome.refusal.pending);
    expect(ASK.own.acceptPublic).toContain("these exact checks, this domain and this evidence");
    expect(ASK.own.acceptPublic).not.toContain("If the mark changes");
  });

  it("while the marks program is not live: being built, and nothing to accept", () => {
    const text = page(model({ marksLive: false, own: { kind: "not_live" } }));
    expect(text).toContain(ASK.own.notLiveTitle);
    expect(text).toContain(ASK.beingBuilt);
    expect(text).not.toContain(ASK.own.accept);
    // Asking still works: the token is built and kept on this device, and nothing is sent.
    expect(text).toContain(ASK.form.build);
  });

  it("each other state of the mark on the name says what it is", () => {
    const cases: [OwnMark, string][] = [
      [{ kind: "none" }, ASK.own.none(NAME)],
      [{ kind: "failed" }, ASK.own.failed],
      [{ kind: "not_held" }, ASK.own.notHeld(NAME)],
      [{ kind: "other_holder" }, ASK.own.otherHolder(NAME)],
      [{ kind: "ended", by: "holder" }, ASK.own.endedHolder],
      [{ kind: "ended", by: "marker" }, ASK.own.endedMarker],
      [{ kind: "expired" }, ASK.own.expired],
      [{ kind: "accepted" }, ASK.own.accepted],
    ];
    for (const [own, line] of cases) expect(page(model({ own })), own.kind).toContain(line);
  });

  it("the requests kept: each token in full, where it goes, and what happens next", () => {
    const text = page(model());
    for (const ask of ASKS.asks) expect(text).toContain(askToken(ask));
    expect(text).toContain("kalux-mark v1 network=testnet name=cedar-roofing account=" + ADDRESS_A);
    expect(text).toContain("https://cedar-roofing.com/.well-known/kalux.txt");
    expect(text).toContain("_kalux.cedar-roofing.com");
    expect(text).toContain(ASK.request.sendMark);
    expect(text).toContain(ASK.request.sendName);
    expect(text).toContain(ASK.request.official);
    expect(text).toContain(ASK.publicNote.understand);
  });

  it("an account without a name is sent to ask for one; a person's account is told marks are for businesses", () => {
    const none = page(model({ name: null, own: { kind: "no_name" } }));
    expect(none).toContain(ASK.mine.askNameLink);
    expect(none).not.toContain(ASK.mine.getHeading);
    const person = page(model({ role: "worker", name: null }));
    expect(person).toContain(ASK.mine.notBusiness);
    expect(person).not.toContain(ASK.form.build);
  });

  it("the sample carries the Sample label on every part", async () => {
    const html = renderToStaticMarkup(
      <MarkAsksProvider value={model({ sample: true, own: await waitingFor() })}>
        <YourMarkPage />
      </MarkAsksProvider>,
    );
    // The heading, the waiting mark, Get a mark, Your requests and each request.
    expect(html.match(/>Sample</g)?.length).toBeGreaterThanOrEqual(4 + ASKS.asks.length);
  });
});

describe("Ask for your name", () => {
  it("takes the name from the address and asks for the domain, after the public note", () => {
    const html = renderToStaticMarkup(
      <MarkAsksProvider value={model({ name: null })}>
        <AskNamePage initialName="paypal" />
      </MarkAsksProvider>,
    );
    expect(html).toContain('value="paypal"');
    expect(readable(html)).toContain(ASK.form.domain);
    expect(readable(html)).toContain(ASK.publicNote.title);
  });

  it("an account that holds a name already is told it can hold one", () => {
    const text = page(model(), "name");
    expect(text).toContain(ASK.askName.nameFirst);
    expect(text).not.toContain(ASK.form.build);
  });

  it("the name step's link shows only for a business's own name, never for an impostor form", () => {
    expect(readable(renderToStaticMarkup(<AskForNameLine name="paypal" />))).toContain(ASK.nameStep.link);
    expect(renderToStaticMarkup(<AskForNameLine name="paypal" />)).toContain('href="/mark/name#name=paypal"');
    expect(renderToStaticMarkup(<AskForNameLine name="paypal-help" />)).toBe("");
  });
});

describe("the words", () => {
  const lines = (): string[] => {
    const R = ASK.refusal;
    const O = ASK.own;
    const Q = ASK.request;
    return [
      ...strings(askCopy),
      ASK.nameStep.kept("paypal"),
      R.app_word("support"),
      R.look_alike("paypal"),
      R.has_name("cedar"),
      R.domain_app_word("support"),
      R.domain_look_alike("paypal"),
      Q.kindName("paypal"),
      Q.kindMark("cedar"),
      Q.keptAt("today"),
      Q.remove("example.com"),
      Q.nextName("paypal"),
      ASK.askName.lead("this app"),
      ASK.mine.lead("this app"),
      O.none("cedar"),
      O.notHeld("cedar"),
      O.otherHolder("cedar"),
      O.marked(MARKER, 1, 2, "named"),
      O.marked(MARKER, 1, 2, "retired"),
      O.marked(MARKER, 1, 2, "unknown"),
      O.pendingHoldingLine(15),
    ];
  };

  it("never say verified, trusted, safe or official, here or on a drawn page", async () => {
    const drawn = [page(model({ own: await waitingFor() })), page(model({ name: null }), "name")];
    for (const w of [...lines(), ...drawn]) for (const banned of BANNED) expect(banned.test(w), `${banned} in ${w.slice(0, 80)}`).toBe(false);
  });

  it("follow the voice: no em dash, no word from fishing", () => {
    for (const w of lines()) {
      expect(w.includes(EM_DASH), w).toBe(false);
      for (const f of FISHING) expect(f.test(w.toLowerCase()), `${f} in ${w.slice(0, 60)}`).toBe(false);
    }
  });

  it("every refusal of a request has its own words", () => {
    const refusals: AskRefusal[] = [
      { reason: "not_business" }, { reason: "no_wallet" }, { reason: "bad_name" }, { reason: "app_word", word: "support" }, { reason: "not_kept" },
      { reason: "look_alike", entry: "paypal" }, { reason: "not_own_name" }, { reason: "has_name", name: NAME }, { reason: "no_name" }, { reason: "name_refused" },
      { reason: "bad_domain", failure: "empty" }, { reason: "unlisted_suffix" }, { reason: "private_suffix" }, { reason: "is_suffix" }, { reason: "subdomain" },
      { reason: "domain_app_word", word: "support" }, { reason: "domain_look_alike", entry: "paypal" }, { reason: "domain_not_listed" }, { reason: "name_not_held" },
      { reason: "unreadable" }, { reason: "too_many" }, { reason: "damaged" },
    ] as AskRefusal[];
    const said = refusals.map(askRefusalLine);
    for (const s of said) expect(s.length).toBeGreaterThan(20);
    expect(new Set(said).size).toBe(said.length);
  });
});

// ---- The sample never ships --------------------------------------------------------------------

const src = fileURLToPath(new URL("../..", import.meta.url));
const appRoot = fileURLToPath(new URL("../../..", import.meta.url));
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("the sample", () => {
  it("is imported by no file of the app, and test support by nothing shipped", () => {
    const shipped = files(src).filter((p) => !/\.test\.tsx?$/.test(p) && !p.endsWith("test_support.ts"));
    for (const path of shipped) {
      const text = readFileSync(path, "utf8");
      const file = relative(src, path);
      expect(/["']\.\/sample["']|marks\/sample["']/.test(text) && file !== "components/marks/sample.tsx", file).toBe(false);
      expect(/marks\/test_support["']/.test(text), file).toBe(false);
    }
  });

  const out = join(appRoot, "out");
  it.skipIf(!existsSync(out))("the exported site, when built, holds none of it", () => {
    const exported = readdirSync(out, { recursive: true }).map(String).filter((n) => /\.(html|js|txt|css)$/.test(n)).map((n) => join(out, n));
    expect(exported.length).toBeGreaterThan(10);
    for (const path of exported) {
      const text = readFileSync(path, "utf8");
      for (const marker of ["SAMPLE-FIXTURE-MARK-ASKS", "sample-pine-bakery", "sample-pine.com", "Sample: nothing was signed or sent."]) expect(text.includes(marker), `${path}: ${marker}`).toBe(false);
    }
  });
});
