import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { scriptedExplorer } from "../../account/test_support";
import type { Name } from "@kalux/core";
import type { ArrivedRow, Held } from "../../credentials/held";
import { type ReaderOutcome, readerWords } from "../../credentials/reader";
import { CREDENTIALS } from "./copy";
import { credentialsOpen } from "../../credentials/service";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import { linkProblems } from "../address/test_support";
import { CheckPageView, MinePage, MineView, ReaderReport, ShowPageView } from "./HeldPages";
import * as copy from "./held_copy";
import type { HeldModel } from "./held_model";
import { SAMPLE_PRESENTATION, SAMPLE_SHOW_REF, sampleHeldModel } from "./sample_held";

// The worker's credentials pages without a browser: every word in held_copy.ts, "Your credentials"
// with kept, asked and arrived credentials, Show with fields chosen, and the reader's report for
// each outcome, filled from the sample fixture with the programs present and absent (as on the
// real build today). Then the source: the sample never reaches the real build, and the routes
// exist.

vi.mock("../address/useAddress", async () => ({ useAddress: (await import("../address/test_support")).useGivenAddress }));

const H = copy.HELD;
const { explorer } = scriptedExplorer();
const realChain = { explorer };

/** The model as the real build has it today: no program in the table, nothing sample about it. */
const real = (kind: "person" | "business" = "person"): HeldModel => ({ ...sampleHeldModel(kind, true), sample: false, open: credentialsOpen(realChain) });

function copyStrings(value: unknown): string[] {
  if (typeof value === "function") {
    const out = (value as (...a: unknown[]) => unknown)(2, 2);
    const named = (value as (...a: unknown[]) => unknown)("Sample", "Sample");
    return [out, named].filter((s): s is string => typeof s === "string");
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return Object.values(value).flatMap(copyStrings);
  return strings(value);
}

const html: Record<string, string> = {};
let held: Held;
let checked: ReaderOutcome;

beforeAll(async () => {
  const person = sampleHeldModel();
  const read = await person.read();
  if (!read.ok) throw new Error("sample");
  held = read;
  checked = await person.check(SAMPLE_PRESENTATION);
  const row = await person.credential(SAMPLE_SHOW_REF);
  if (!row.ok) throw new Error("sample");
  const shown = await person.show(SAMPLE_SHOW_REF, [1, 2, 3, 4], false);
  const outcome = shown.ok ? await person.check(shown.text) : null;
  const absentModel = real();
  const absentOutcome = shown.ok ? await absentModel.check(shown.text) : null;
  const empty: Held = { ok: true, kept: [], asks: [], arrived: [] };
  Object.assign(html, {
    mine: renderToStaticMarkup(<MinePage model={person} preset={held} />),
    mineEmpty: renderToStaticMarkup(<MineView model={person} held={empty} failure={null} />),
    mineAbsent: renderToStaticMarkup(<MineView model={absentModel} held={empty} failure={null} />),
    mineReading: renderToStaticMarkup(<MineView model={person} held={null} failure={null} />),
    mineDamaged: renderToStaticMarkup(<MineView model={person} held={null} failure="damaged" />),
    mineBusiness: renderToStaticMarkup(<MineView model={sampleHeldModel("business")} held={null} failure={null} />),
    show: renderToStaticMarkup(<ShowPageView model={person} credentialRef={SAMPLE_SHOW_REF} initial={[1, 2, 3, 4]} preset={{ row: row.row, shown, outcome }} />),
    showNothing: renderToStaticMarkup(<ShowPageView model={person} credentialRef={SAMPLE_SHOW_REF} preset={{ row: row.row, shown: null, outcome: null }} />),
    showAbsent: renderToStaticMarkup(<ShowPageView model={absentModel} credentialRef={SAMPLE_SHOW_REF} initial={[1]} preset={{ row: row.row, shown, outcome: absentOutcome }} />),
    showNone: renderToStaticMarkup(<ShowPageView model={person} credentialRef={null} preset={{ row: "none", shown: null, outcome: null }} />),
    check: renderToStaticMarkup(<CheckPageView model={person} initial={SAMPLE_PRESENTATION} preset={checked} />),
    checkEmpty: renderToStaticMarkup(<CheckPageView model={real()} />),
  });
}, 60_000);

describe("the worker's credentials pages' words", () => {
  const words = copyStrings(copy);
  let everything = "";
  beforeAll(() => {
    everything = [...words, ...Object.values(html).flatMap((h) => [readable(h), ...spoken(h)])].join("\n").toLowerCase();
  });

  it("has words to check", () => {
    expect(words.length).toBeGreaterThan(80);
  });

  it("has no em dash and no word from fishing", () => {
    for (const text of words) expect(text.includes(EM_DASH), text).toBe(false);
    for (const [page, h] of Object.entries(html)) expect(h.includes(EM_DASH), page).toBe(false);
    for (const word of FISHING) expect(word.exec(everything)?.[0], String(word)).toBeUndefined();
  });

  it("claims no protection that is not built (rule K-04)", () => {
    for (const bad of ["end-to-end", "anonymous", "untraceable", "guarantee", "100%", "verified", "live now", "now live", "launched", "our server", "we store", "in the cloud", "only you", "nobody can", "nobody else"]) {
      expect(everything.includes(bad), bad).toBe(false);
    }
    for (const m of everything.matchAll(/\b(is|are) live\b/g)) expect(everything.slice(Math.max(0, m.index - 60), m.index), m[0]).toMatch(/\bwhen\b/);
  });

  it("labels every sample page Sample, and the real build's pages never", () => {
    for (const page of ["mine", "show", "check"]) expect(readable(html[page]!), page).toContain(H.sample);
    for (const page of ["mineAbsent", "showAbsent", "checkEmpty"]) expect(readable(html[page]!), page).not.toContain(H.sampleNote);
  });

  it("every link is a page of the app with its identifiers after #", () => {
    for (const [page, h] of Object.entries(html)) expect(linkProblems(h), page).toEqual([]);
  });
});

describe("Your credentials", () => {
  it("lists each kept credential with its status and a way to show it", () => {
    const t = readable(html.mine!);
    expect(t).toContain(H.mine.keptHeading(3));
    for (const s of ["active", "replaced", "withdrawn"] as const) expect(t).toContain(H.mine.status[s]);
    // Next's Link drops the closing slash before "#" when rendered without a router.
    for (const row of held.kept) expect(html.mine).toContain(`href="${copy.showHref(row.ref).replace("/#", "#")}"`);
    expect(t).toContain(H.mine.statusLine(held.kept[1]!.status));
    expect(t).toContain(H.mine.nameNow.held);
    expect(t).toContain("cedar-roofing");
  });

  it("lists what arrived to keep and the asks waiting, each with its conversation", () => {
    const t = readable(html.mine!);
    expect(t).toContain(H.mine.arrivedHeading);
    expect(t).toContain(H.mine.arrivedLine);
    expect(t).toContain(H.mine.arrivedState.ready);
    expect(t).toContain(H.mine.asksHeading(1));
    expect(html.mine).toContain("/messages/thread#id=");
  });

  it("says plainly what opens when the program is live, and reads and fails in words", () => {
    expect(readable(html.mineAbsent!)).toContain(H.notLive.title);
    expect(readable(html.mineAbsent!)).toContain(H.beingBuilt);
    expect(readable(html.mineEmpty!)).toContain(H.mine.empty);
    expect(readable(html.mineEmpty!)).not.toContain(H.notLive.title);
    expect(readable(html.mineReading!)).toContain(H.reading);
    expect(readable(html.mineDamaged!)).toContain(H.damaged);
  });

  it("sends a business to the list of what it vouched", () => {
    expect(readable(html.mineBusiness!)).toContain(H.mine.business.title);
    expect(html.mineBusiness).toContain('href="/credentials/vouched"');
  });
});

describe("Show a credential", () => {
  it("offers each field, the switch that names the account (off), and runs the reader's check on the very text", () => {
    const t = readable(html.show!);
    expect(t).toContain(H.show.legend);
    for (const label of ["Role", "From", "To", "Place", "Hours", "Summary"]) expect(t).toContain(label);
    expect(t).toContain(H.show.bind);
    expect(html.show).toMatch(/<input id="[^"]*-bind" type="checkbox"[^>]*>/);
    expect(html.show).not.toMatch(/<input id="[^"]*-bind" type="checkbox"[^>]*checked/);
    expect(t).toContain("cedar-roofing says:");
    expect(t).toContain("Still employed when issued, at block 6412880");
    expect(t).toContain("Issued to someone; this page cannot tell who.");
    expect(t).toContain(H.show.copy);
    expect(t).toContain(H.show.save);
    expect(t).toContain(H.show.sendNote);
    expect(t).toContain(H.show.applyNote);
    // Only the part not built carries the "Being built" tag: the Apply panel line sits outside its box.
    const box = readable(html.show!.slice(html.show!.lastIndexOf("border-dashed border-line-strong")));
    expect(box).toContain(H.show.sendTag);
    expect(box).toContain(H.show.sendNote);
    expect(box).not.toContain(H.show.applyNote);
  });

  it("asks for a field first, says what is not live, and what is not kept", () => {
    expect(readable(html.showNothing!)).toContain(H.show.nothing);
    expect(readable(html.showAbsent!)).toContain(H.check.unknown.not_live);
    expect(readable(html.showNone!)).toContain(H.show.none.title);
  });
});

describe("Check a credential", () => {
  it("shows the report in its issuer's words, with the account it names", () => {
    const t = readable(html.check!);
    expect(t).toContain(H.check.okTitle);
    expect(t).toContain("cedar-roofing says:");
    expect(t).toContain("Issued to account aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px; this page cannot tell who gave it to you, or whether that account asked for it.");
    expect(t).toContain(H.check.limitsHeading);
    expect(readable(html.checkEmpty!)).toContain(H.check.pasteLabel);
  });

  it("refuses in words, for every reason, and shows nothing of what it refused", () => {
    for (const reason of Object.keys(H.check.refused) as (keyof typeof H.check.refused)[]) {
      const t = readable(renderToStaticMarkup(<ReaderReport outcome={{ state: "refused", reason }} />));
      expect(t).toContain(H.check.refused[reason]);
      expect(t).toContain(H.check.refusedAll);
      expect(t).not.toContain("says:");
    }
  });

  it("says nothing either way when the network is not live or not read", () => {
    for (const reason of ["not_live", "unreadable"] as const) {
      const t = readable(renderToStaticMarkup(<ReaderReport outcome={{ state: "unknown", reason }} />));
      expect(t).toContain(H.check.unknown[reason]);
      expect(t).not.toContain("says:");
    }
  });

  it("puts warnings before the words, and sets apart what is not tied to its sender", () => {
    if (checked.state !== "checked") throw new Error("sample");
    const words = { ...checked.words, setApart: true, warnings: ["Not tied to this sender.", '"cedar-r0ofing" looks like "cedar-roofing".'] };
    const t = readable(renderToStaticMarkup(<ReaderReport outcome={{ ...checked, words }} />));
    expect(t).toContain(H.check.setApartTitle);
    expect(t).not.toContain(H.check.okTitle);
    expect(t.indexOf("looks like")).toBeLessThan(t.indexOf("says:"));
  });
});

describe("the reader's report: standing and the issuer's name", () => {
  const BUSINESS = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
  const report = () => {
    if (checked.state !== "checked") throw new Error("sample");
    return checked.report;
  };
  const render = (r: ReturnType<typeof report>) => readable(renderToStaticMarkup(<ReaderReport outcome={{ state: "checked", report: r, words: readerWords(r) }} />));

  it("says Checked only for an active credential within its expiry", () => {
    expect(render(report())).toContain(H.check.okTitle);
  });

  it("never says Checked for a replaced or withdrawn credential, and warns before the facts", () => {
    for (const state of ["replaced", "withdrawn"] as const) {
      const t = render({ ...report(), status: { state, at: 6_412_990 } });
      expect(t, state).not.toContain(H.check.okTitle);
      expect(t, state).not.toContain(H.check.okText);
      expect(t, state).toContain(H.check.revokedTitle[state]);
      const warning = state === "replaced" ? "Replaced by its issuer at block 6412990: ask for the newer one." : "Withdrawn by its issuer at block 6412990.";
      expect(t.indexOf(warning), state).toBeGreaterThan(-1);
      expect(t.indexOf(warning), state).toBeLessThan(t.indexOf("says:"));
      expect(t.indexOf(H.check.revokedTitle[state]), state).toBeLessThan(t.indexOf(warning));
    }
  });

  it("never says Checked past the expiry its issuer wrote, even withdrawn as well", () => {
    const expired = render({ ...report(), expiry: { month: "2025-01", passed: true } });
    expect(expired).not.toContain(H.check.okTitle);
    expect(expired).toContain(H.check.expiredTitle);
    expect(expired.indexOf("Past the expiry its issuer wrote, 2025-01.")).toBeLessThan(expired.indexOf("says:"));
    const both = render({ ...report(), status: { state: "withdrawn", at: 6_000_100 }, expiry: { month: "2025-01", passed: true } });
    expect(both).not.toContain(H.check.okTitle);
    expect(both).toContain(H.check.revokedTitle.withdrawn);
    expect(both).toContain("Past the expiry its issuer wrote, 2025-01.");
  });

  it("shows the issuing account in every report", () => {
    expect(render(report())).toContain(`Issued by account ${BUSINESS}.`);
  });

  it("never heads a report with a name this app keeps back: the account and the plain line stand in its place", () => {
    const r = report();
    const html = renderToStaticMarkup(<ReaderReport outcome={{ state: "checked", report: { ...r, checked: { ...r.checked, issuerName: "supp0rt" as Name }, looksLike: "support" }, words: readerWords({ ...r, checked: { ...r.checked, issuerName: "supp0rt" as Name }, looksLike: "support" }) }} />);
    const t = readable(html);
    expect(t).not.toContain("supp0rt says:");
    expect(t).toContain(`${BUSINESS} says:`);
    expect(html).toContain('data-chain-name="refused"');
    expect(t).toContain('"supp0rt" looks like "support".');
    // Quoted in the look-alike warning, and nowhere else.
    expect(t.split("supp0rt").length - 1).toBe(1);
  });
});

describe("Arrived in your conversations", () => {
  const THEM = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
  const arrival = (state: ArrivedRow["state"]): ArrivedRow => ({ ...held.arrived[0]!, state, issuerName: "claimed-name", them: THEM, messageId: `${state}`.padStart(32, "0") as ArrivedRow["messageId"] });
  const mine = (rows: ArrivedRow[]) => renderToStaticMarkup(<MineView model={sampleHeldModel()} held={{ ...held, arrived: rows }} failure={null} />);

  it("names the sender by the name it gives only for one that checks, beside its account", () => {
    for (const state of ["ready", "waiting"] as const) {
      const html = mine([arrival(state)]);
      expect(readable(html), state).toContain("claimed-name");
    }
  });

  it("shows every other arrival by its account alone, with the reason it was set aside", () => {
    for (const state of ["other_name", "replaced", "withdrawn", "kept_other", "malformed", "other_issuer", "unreadable"] as const) {
      const t = readable(mine([arrival(state)]));
      expect(t, state).not.toContain("claimed-name");
      expect(t, state).toContain(`${H.mine.fromAccount} ${THEM}`);
      expect(t, state).toContain(CREDENTIALS.panel.person.states[state]!);
    }
  });
});

describe("the routes, and the sample never ships", () => {
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));

  it("has the three pages, each on the live model", () => {
    for (const [path, route] of [
      ["app/(app)/credentials/page.tsx", "HeldRoute"],
      ["app/(app)/credentials/show/page.tsx", "ShowCredentialRoute"],
      ["app/(app)/credentials/check/page.tsx", "CheckCredentialRoute"],
    ] as const) {
      const text = readFileSync(join(src, path), "utf-8");
      expect(text, path).toContain(`<${route} />`);
      expect(text, path).toContain('from "@/components/credentials/HeldRoute"');
    }
    expect(readFileSync(join(src, "components/credentials/HeldRoute.tsx"), "utf-8")).toContain("<LiveHeld>");
  });

  it("no file of the app imports the sample fixture", () => {
    const importers = walk(src)
      .filter((p) => /\.(ts|tsx)$/.test(p) && !p.endsWith("sample_held.tsx") && !/\.test\.tsx?$/.test(p))
      .filter((p) => /["'][^"']*sample_held["']/.test(readFileSync(p, "utf-8")));
    expect(importers).toEqual([]);
  });

  const out = fileURLToPath(new URL("../../../out/", import.meta.url));
  // Skipped, and reported as skipped, when the app has not been built in this run.
  it.skipIf(!existsSync(out))("no page of the real build holds the sample's marks", () => {
    const files = walk(out).filter((p) => /\.(html|js|txt)$/.test(p));
    expect(files.some((p) => p.endsWith(join("credentials", "check", "index.html")))).toBe(true);
    for (const path of files) {
      const text = readFileSync(path, "utf-8");
      for (const mark of ["SAMPLE-FIXTURE-HELD", "Led a crew of four on tear-offs", "Gutter replacement on a warehouse", "Flashing and valleys"]) expect(text.includes(mark), `${path}: ${mark}`).toBe(false);
    }
  });
});
