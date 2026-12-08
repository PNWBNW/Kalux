import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MARKER_TRUSTED } from "@kalux/chain";
import { type MarkRefusal, checkMarkEvidence, markToken } from "@kalux/core";
import { ADDRESS_A } from "../../account/test_support";
import { loadEvidence } from "../../marks/evidence";
import { type MarkerRefusal, type UnmarkRefusal, keepRecord, makeMark, planMarkerMark, readKept } from "../../marks/marker";
import type { AdminRefusal } from "../../marks/marker_admin";
import { ADMIN_ACCOUNT, type MarkerRole, readMarkerRole } from "../../marks/marker_role";
import { DAY, fakeMarks } from "../../marks/test_support";
import { EM_DASH, FISHING, readable, strings } from "../copy_rules";
import { EMPTY_FORM, MarkerPage, PlanSummary, formOf } from "./MarkerPage";
import * as markerCopy from "./marker_copy";
import { MARKER, adminRefusalLine, keptLine, markerRefusalLine, outcomeLine, ruleLine, unmarkRefusalLine } from "./marker_copy";
import { type MarkerModel, MarkerProvider, markLine } from "./marker_model";
import { MARKS_PATHS } from "./paths";
import { untilWords } from "../when/days";

// "Check a business" (business-mark.md, slice M6), drawn over the app's own logic on a fake marks
// program: who sees what, the summary before a mark is signed, every refusal's words, and the
// proof that its sample never reaches the real build.

const BANNED = [/\bverif(y|ied|ies|ication)\b/i, /\btrust(ed|worthy)?\b/i, /\bsafe(ty|ly)?\b/i, /\bofficial(ly)?\b/i];
const MARKER_ACCOUNT = "aleo1dcqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq48vpzh";
const NAME = "cedar-roofing";
const DOMAIN = "cedar-roofing.com";

function world() {
  const f = fakeMarks();
  f.register(NAME, ADDRESS_A, "business");
  f.addMarker(MARKER_ACCOUNT);
  return f;
}

const tokenOf = (name = NAME, account = ADDRESS_A) => {
  const t = markToken("testnet", name, account);
  if (!t.ok) throw new Error("token");
  return t.value;
};

const filled = (over: Partial<typeof EMPTY_FORM> = {}) => ({ ...EMPTY_FORM, token: tokenOf(), domain: DOMAIN, fileText: `${tokenOf()}\n`, contact: "By a hello.", ...over });

function model(over: Partial<MarkerModel> = {}): MarkerModel {
  const no = async () => ({ ok: false, line: "no" });
  const refused = async () => ({ ok: false as const, refusal: { reason: "unreadable" as const } });
  return {
    sample: false,
    network: "testnet",
    marksLive: true,
    wallet: MARKER_ACCOUNT,
    connected: true,
    busy: false,
    role: { kind: "read", account: MARKER_ACCOUNT, entry: { addedAt: 100, voidFrom: MARKER_TRUSTED }, trusted: true, admin: false, height: 6_000_000 } as MarkerRole,
    kept: [],
    planMark: refused,
    makeMark: no,
    keepRecord: no,
    makeKept: no,
    planEnd: refused,
    end: no,
    remove: no,
    planAdd: refused,
    add: no,
    planRetire: refused,
    retire: no,
    planKeep: refused,
    keep: no,
    refresh: async () => undefined,
    ...over,
  };
}

const html = (m: MarkerModel) =>
  renderToStaticMarkup(
    <MarkerProvider value={m}>
      <MarkerPage />
    </MarkerProvider>,
  );
const page = (m: MarkerModel) => readable(html(m));

async function roleOf(change: (f: ReturnType<typeof fakeMarks>) => void, wallet: string): Promise<MarkerRole> {
  const f = world();
  change(f);
  return readMarkerRole(f.chain, wallet);
}

describe("who sees what", () => {
  it("while the marks program is not live: being built, and nothing else", () => {
    const text = page(model({ marksLive: false, role: { kind: "not_live" } }));
    expect(text).toContain(MARKER.role.notLiveTitle);
    expect(text).toContain(MARKER.role.notLive);
    expect(text).toContain(MARKER.beingBuilt);
    for (const absent of [MARKER.form.check, MARKER.kept.heading, MARKER.end.heading, MARKER.admin.heading, MARKER.plan.make]) expect(text).not.toContain(absent);
  });

  it("before the read, without Shield, and after a failed read", () => {
    expect(page(model({ role: undefined }))).toContain(MARKER.role.reading);
    expect(page(model({ role: { kind: "no_wallet" } }))).toContain(MARKER.role.noWallet);
    const failed = page(model({ role: { kind: "failed" } }));
    expect(failed).toContain(MARKER.role.failed);
    expect(failed).toContain(MARKER.role.readAgain);
    for (const m of [model({ role: undefined }), model({ role: { kind: "failed" } })]) expect(page(m)).not.toContain(MARKER.form.check);
  });

  it("an account the marks program does not list sees only that, never the form or the admin's part", async () => {
    const role = await roleOf(() => undefined, ADDRESS_A);
    const text = page(model({ role }));
    expect(text).toContain(MARKER.role.notMarkerTitle);
    expect(text).toContain(MARKER.role.notMarker(ADDRESS_A));
    for (const absent of [MARKER.form.check, MARKER.kept.heading, MARKER.end.heading, MARKER.admin.heading]) expect(text).not.toContain(absent);
  });

  it("a retired marker is told from which block, and sees no form", async () => {
    const role = await roleOf((f) => f.addMarker(MARKER_ACCOUNT, f.height - DAY), MARKER_ACCOUNT);
    const text = page(model({ role }));
    expect(text).toContain(MARKER.role.retiredTitle);
    expect(text).toContain(MARKER.role.retired(6_000_000 - DAY));
    expect(text).not.toContain(MARKER.form.check);
  });

  it("a marker sees the form, the records and ending a mark, but not the admin's part", async () => {
    const role = await roleOf(() => undefined, MARKER_ACCOUNT);
    const text = page(model({ role }));
    expect(text).toContain(MARKER.role.youAre(MARKER_ACCOUNT));
    for (const shown of [MARKER.form.token, MARKER.form.domain, MARKER.form.checkFile, MARKER.form.check, MARKER.kept.heading, MARKER.end.heading]) expect(text).toContain(shown);
    for (const absent of [MARKER.admin.heading, MARKER.admin.addHeading, MARKER.admin.keepHeading]) expect(text).not.toContain(absent);
  });

  it("the admin sees the admin's part; the form only if it is a marker too", async () => {
    const admin = page(model({ role: await roleOf(() => undefined, ADMIN_ACCOUNT) }));
    expect(admin).toContain(MARKER.role.youAreAdmin);
    for (const shown of [MARKER.admin.heading, MARKER.admin.addHeading, MARKER.admin.retireHeading, MARKER.admin.keepHeading]) expect(admin).toContain(shown);
    expect(admin).not.toContain(MARKER.form.check);
    const both = page(model({ role: await roleOf((f) => f.addMarker(ADMIN_ACCOUNT), ADMIN_ACCOUNT) }));
    expect(both).toContain(MARKER.role.youAreAdminAndMarker);
    expect(both).toContain(MARKER.form.check);
    expect(both).toContain(MARKER.admin.heading);
  });

  it("lives at its own address", () => {
    expect(MARKS_PATHS.marker).toBe("/mark/check/");
  });
});

describe("the form and the summary", () => {
  it("the form as typed is the form the logic takes", () => {
    const f = formOf(filled({ dns: true, resolvers: ["1.1.1.1", "", "", ""], answers: ["a", "", "", ""], register: false, registerText: "kept back", days: "30" }));
    expect(f).toMatchObject({ token: tokenOf(), domain: DOMAIN, checks: { file: true, dns: true, official: false, register: false }, days: 30, fileStatus: 200, register: "" });
    expect(f.dns[0]).toEqual({ resolver: "1.1.1.1", text: "a" });
    expect(formOf(filled({ days: "a year" })).days).toBe(0);
  });

  it("what was typed is checked by the marking rule first, with the words for it", async () => {
    const f = world();
    const p = await planMarkerMark(f.chain, formOf(filled({ domain: "cedar-roofing.github.io" })), MARKER_ACCOUNT);
    expect(p.ok).toBe(false);
    if (!p.ok) expect(markerRefusalLine(p.refusal).title).toBe(MARKER.rule.private_suffix);
    const days = await planMarkerMark(f.chain, formOf(filled({ days: "a year" })), MARKER_ACCOUNT);
    if (!days.ok) expect(markerRefusalLine(days.refusal).title).toBe(MARKER.refusal.bad_days(400));
  });

  it("the summary says what goes public, what stays private, what was checked and what a mark does not mean", async () => {
    const f = world();
    const p = await planMarkerMark(f.chain, formOf(filled()), MARKER_ACCOUNT);
    if (!p.ok) throw new Error("plan");
    const m = model({ role: await readMarkerRole(f.chain, MARKER_ACCOUNT) });
    const markup = renderToStaticMarkup(<PlanSummary model={m} plan={p.plan} onMake={() => undefined} />);
    const text = readable(markup);
    for (const shown of [MARKER.plan.heading, NAME, ADDRESS_A, DOMAIN, MARKER.plan.publicTitle, MARKER.plan.privateTitle, ...MARKER.plan.publicLines, ...MARKER.plan.privateLines, MARKER.plan.doesNotMean, MARKER.plan.make])
      expect(text).toContain(shown);
    expect(text).toContain("checked that the website cedar-roofing.com names this account.");
    // Rendered without a chain, the pace is not read: the length is in days of 28,800 blocks and gives the pace measured on testnet.
    expect(text).toContain(MARKER.plan.endsAt(6_000_000 + 365 * DAY, 365, untilWords(365 * DAY, null)));
    expect(text).toContain("365 days of 28,800 blocks from now. On testnet a block came about every 2.18 seconds");
    expect(text).not.toContain(MARKER.plan.connect);
    const off = renderToStaticMarkup(<PlanSummary model={{ ...m, connected: false }} plan={p.plan} onMake={() => undefined} />);
    expect(readable(off)).toContain(MARKER.plan.connect);
    expect(off).toMatch(/<button[^>]*disabled=""[^>]*>Make the mark<\/button>/);
  });

  it("a mark that replaces this marker's own, or one for a name kept and not held, says so", async () => {
    const own = world();
    own.mark(NAME, { holder: ADDRESS_A, by: MARKER_ACCOUNT, checks: 1, domain: DOMAIN });
    const again = await planMarkerMark(own.chain, formOf(filled()), MARKER_ACCOUNT);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(markerRefusalLine(again.refusal).title).toBe(MARKER.refusal.already_made(own.get(NAME)!.expiresAt));
    const p = await planMarkerMark(own.chain, formOf(filled({ renew: true })), MARKER_ACCOUNT);
    if (!p.ok) throw new Error("plan");
    const m = model({ role: await readMarkerRole(own.chain, MARKER_ACCOUNT) });
    expect(readable(renderToStaticMarkup(<PlanSummary model={m} plan={p.plan} onMake={() => undefined} />))).toContain(MARKER.plan.replaces(MARKER_ACCOUNT, true));
    const kept = fakeMarks();
    kept.addMarker(MARKER_ACCOUNT);
    kept.keepFor(NAME, ADDRESS_A);
    const k = await planMarkerMark(kept.chain, formOf(filled()), MARKER_ACCOUNT);
    if (!k.ok) throw new Error("plan");
    expect(readable(renderToStaticMarkup(<PlanSummary model={m} plan={k.plan} onMake={() => undefined} />))).toContain(MARKER.plan.keptNotHeld);
    // A name the admin has not kept for the account yet: the summary offers to keep the record, never to make the mark.
    const waiting = fakeMarks();
    waiting.addMarker(MARKER_ACCOUNT);
    waiting.reserve("paypal");
    const pp = await planMarkerMark(
      waiting.chain,
      formOf(filled({ token: tokenOf("paypal"), domain: "paypal.com", fileText: `${tokenOf("paypal")}\n`, own: true })),
      MARKER_ACCOUNT,
    );
    if (!pp.ok) throw new Error("plan");
    const markup = renderToStaticMarkup(<PlanSummary model={{ ...m, connected: false }} plan={pp.plan} onMake={() => undefined} />);
    expect(readable(markup)).toContain(MARKER.plan.awaitingReserve);
    expect(markup).toMatch(/<button[^>]*>Keep the record<\/button>/);
    expect(markup).not.toContain(MARKER.plan.make);
    expect(markup).not.toContain('disabled=""');
  });

  it("the renewal box is not shown until a check finds this marker's own mark standing", () => {
    expect(page(model())).not.toContain(MARKER.form.renew);
    expect(formOf(filled({ renew: true })).renew).toBe(true);
    expect(formOf(filled()).renew).toBe(false);
  });
});

describe("the records", () => {
  it("each record with its mark now, End for a standing mark of this marker's, and Remove only when nothing rests on it", async () => {
    const f = world();
    const done = await makeMark({ chain: f.chain, port: f.writer(MARKER_ACCOUNT), session: f.session }, formOf(filled()), MARKER_ACCOUNT);
    expect(done.ok).toBe(true);
    const entries = (await loadEvidence(f.session))!;
    const role = await readMarkerRole(f.chain, MARKER_ACCOUNT);
    const waiting = page(model({ role, kept: await readKept(f.chain, entries, MARKER_ACCOUNT) }));
    expect(waiting).toContain(MARKER.kept.made(NAME, DOMAIN));
    expect(waiting).toContain(MARKER.kept.state.waiting(6_000_000 + 365 * DAY));
    expect(waiting).toContain(MARKER.kept.end(NAME));
    expect(waiting).toContain(MARKER.kept.keepFor);
    expect(waiting).not.toContain(MARKER.kept.remove(NAME));
    f.set(NAME, { evidence: 5n });
    const until = f.get(NAME)!.markedAt + 365 * DAY + 365 * DAY;
    const replaced = page(model({ role, kept: await readKept(f.chain, entries, MARKER_ACCOUNT, { now: Date.now() + 2 * 86_400_000 }) }));
    expect(replaced).toContain(MARKER.kept.state.replaced(until));
    expect(replaced).toContain(MARKER.kept.keepFor);
    expect(replaced).not.toContain(MARKER.kept.remove(NAME));
    expect(replaced).not.toContain(MARKER.kept.end(NAME));
    f.height = until;
    expect(page(model({ role, kept: await readKept(f.chain, entries, MARKER_ACCOUNT, { now: Date.now() + 2 * 86_400_000 }) }))).toContain(MARKER.kept.remove(NAME));
    expect(page(model({ role, kept: null }))).toContain(MARKER.kept.damaged);
    expect(page(model({ role, kept: [] }))).toContain(MARKER.kept.none);
  });

  it("a record whose mark may still land offers no Remove; a record waiting for the admin offers Make once the name is kept", async () => {
    const f = world();
    f.failNext(MARKER_ACCOUNT, { kind: "maybe", detail: "timeout" });
    await makeMark({ chain: f.chain, port: f.writer(MARKER_ACCOUNT), session: f.session, now: () => 1_000 }, formOf(filled()), MARKER_ACCOUNT);
    const entries = (await loadEvidence(f.session))!;
    const role = await readMarkerRole(f.chain, MARKER_ACCOUNT);
    const soon = page(model({ role, kept: await readKept(f.chain, entries, MARKER_ACCOUNT, { now: 2_000 }) }));
    expect(soon).not.toContain(MARKER.kept.remove(NAME));
    expect(soon).toContain(MARKER.kept.keepFor);
    expect(soon).not.toContain(MARKER.kept.state.noMark);
    const later = page(model({ role, kept: await readKept(f.chain, entries, MARKER_ACCOUNT, { now: 1_000 + 86_400_000 }) }));
    expect(later).toContain(MARKER.kept.state.noMark);
    expect(later).toContain(MARKER.kept.remove(NAME));

    const g = fakeMarks();
    g.addMarker(MARKER_ACCOUNT);
    g.reserve("paypal");
    const pp = formOf(filled({ token: tokenOf("paypal"), domain: "paypal.com", fileText: `${tokenOf("paypal")}\n`, own: true }));
    expect((await keepRecord({ chain: g.chain, session: g.session }, pp, MARKER_ACCOUNT)).ok).toBe(true);
    const waiting = (await loadEvidence(g.session))!;
    const gRole = await readMarkerRole(g.chain, MARKER_ACCOUNT);
    const before = page(model({ role: gRole, kept: await readKept(g.chain, waiting, MARKER_ACCOUNT) }));
    expect(before).toContain(MARKER.kept.state.awaiting);
    expect(before).not.toContain(MARKER.kept.make("paypal"));
    expect(before).toContain(MARKER.kept.remove("paypal"));
    g.keepFor("paypal", ADDRESS_A);
    const after = page(model({ role: gRole, kept: await readKept(g.chain, waiting, MARKER_ACCOUNT) }));
    expect(after).toContain(MARKER.kept.state.awaitingReady);
    expect(after).toContain(MARKER.kept.make("paypal"));
  });

  it("a retired marker sees its records, read only, and no form", async () => {
    const f = world();
    await makeMark({ chain: f.chain, port: f.writer(MARKER_ACCOUNT), session: f.session }, formOf(filled()), MARKER_ACCOUNT);
    f.addMarker(MARKER_ACCOUNT, f.height - 1);
    const role = await readMarkerRole(f.chain, MARKER_ACCOUNT);
    const text = page(model({ role, kept: await readKept(f.chain, (await loadEvidence(f.session))!, MARKER_ACCOUNT, { trusted: false }) }));
    expect(text).toContain(MARKER.role.retiredTitle);
    expect(text).toContain(MARKER.role.retiredRecords);
    expect(text).toContain(MARKER.kept.made(NAME, DOMAIN));
    for (const absent of [MARKER.form.check, MARKER.kept.end(NAME), MARKER.end.heading, MARKER.admin.heading]) expect(text).not.toContain(absent);
  });

  it("every state of a record's mark has its words", () => {
    const m = { expiresAt: 9 } as never;
    const lines = [
      keptLine({ kind: "awaiting_reserve", ready: false }),
      keptLine({ kind: "awaiting_reserve", ready: true }),
      keptLine({ kind: "no_mark", until: 2_000, mayLand: true }),
      keptLine({ kind: "no_mark", until: 2_000, mayLand: false }),
      keptLine({ kind: "replaced", until: 9 }),
      keptLine({ kind: "waiting", mark: m }),
      keptLine({ kind: "accepted", mark: m }),
      keptLine({ kind: "ended", mark: m, by: "holder" }),
      keptLine({ kind: "ended", mark: m, by: "marker" }),
      keptLine({ kind: "expired", mark: m }),
      keptLine({ kind: "failed" }),
      keptLine({ kind: "not_live" }),
    ];
    expect(new Set(lines).size).toBe(lines.length);
  });
});

// ---- The words -----------------------------------------------------------------------------------

const MARKER_REFUSALS: MarkerRefusal[] = [
  { reason: "not_live" }, { reason: "no_wallet" }, { reason: "not_marker" }, { reason: "retired", voidFrom: 5 },
  { reason: "bad_token", failure: "empty" }, { reason: "bad_token", failure: "not_a_token" }, { reason: "bad_token", failure: "bad_network" },
  { reason: "bad_token", failure: "bad_name" }, { reason: "bad_token", failure: "bad_account" }, { reason: "other_network", network: "mainnet" },
  { reason: "app_name" }, { reason: "bad_days" }, { reason: "marker_holds" }, { reason: "held_by_other" }, { reason: "held_as_person" },
  { reason: "not_kept_for_account" }, { reason: "account_is_person" }, { reason: "standing_other", by: MARKER_ACCOUNT }, { reason: "unreadable" },
  { reason: "already_made", expiresAt: 9 }, { reason: "may_still_land", sentAt: 1, until: 2 }, { reason: "not_needed" }, { reason: "record_waiting" }, { reason: "not_found" },
  { reason: "not_kept" }, { reason: "too_many" }, { reason: "damaged" }, { reason: "not_buildable" },
];
const RULE_REFUSALS: MarkRefusal[] = [
  { reason: "bad_name" }, { reason: "bad_account" }, { reason: "bad_marker" }, { reason: "own_account" }, { reason: "unknown_check" }, { reason: "domain_bit_required" },
  { reason: "bad_checks", failure: "not_u8" }, { reason: "bad_checks", failure: "no_checks" }, { reason: "bad_checks", failure: "official_without_domain_bit" },
  { reason: "bad_checks", failure: "domain_bit_without_domain" }, { reason: "bad_checks", failure: "domain_without_domain_bit" }, { reason: "bad_domain", failure: "uppercase" },
  { reason: "unlisted_suffix" }, { reason: "private_suffix" }, { reason: "is_suffix" }, { reason: "subdomain" },
  { reason: "app_word", on: "name", word: "support" }, { reason: "app_word", on: "domain", word: "support" },
  { reason: "look_alike", on: "name", entry: "paypal", allowedWithOfficial: false }, { reason: "look_alike", on: "domain", entry: "paypal", allowedWithOfficial: false },
  { reason: "look_alike", on: "name", entry: "paypal", allowedWithOfficial: true },
];
const UNMARK_REFUSALS: UnmarkRefusal[] = [
  { reason: "not_live" }, { reason: "no_wallet" }, { reason: "not_marker" }, { reason: "bad_name" }, { reason: "no_mark" }, { reason: "unreadable" },
  { reason: "not_buildable" }, { reason: "retired", voidFrom: 5 }, { reason: "already_ended", by: "holder" }, { reason: "already_ended", by: "marker" },
  { reason: "other_marker", by: MARKER_ACCOUNT },
];
const ADMIN_REFUSALS: AdminRefusal[] = [
  { reason: "not_live" }, { reason: "not_admin" }, { reason: "bad_address" }, { reason: "zero_address" }, { reason: "unreadable" }, { reason: "not_buildable" },
  { reason: "already_added", voidFrom: MARKER_TRUSTED }, { reason: "already_added", voidFrom: 5 }, { reason: "never_added" }, { reason: "bad_height" },
  { reason: "above_height", height: 9 }, { reason: "not_earlier", stored: 9 }, { reason: "bad_token", failure: "not_a_token" }, { reason: "other_network", network: "mainnet" },
  { reason: "not_listed" }, { reason: "not_reserved" }, { reason: "already_kept" }, { reason: "held" }, { reason: "in_hold", endsAt: 9 }, { reason: "account_is_person" },
  { reason: "account_is_admin" },
  { reason: "no_record" },
];

/** Core's words for what does not hold together in a record, as the page shows them. */
function evidenceMessages(): string[] {
  const c = checkMarkEvidence({ v: 1, network: "x", name: "A", account: "b", marker: "b", checks: 99, domain: "x", height: 0, file: 1, dns: 1, register: 1, contact: 1, notes: 1 });
  return c.ok ? [] : c.problems.map((p) => p.message);
}

function allLines(): string[] {
  const outcomes = (["mark", "end", "add", "retire", "keep"] as const).flatMap((a) =>
    [{ kind: "done" }, { kind: "unconfirmed" }, { kind: "maybe", detail: "x" }, { kind: "not_sent", problem: "declined", detail: "declined" }, { kind: "not_sent", problem: "rejected", detail: "x" }, { kind: "not_sent", problem: "refused", detail: "not_connected" }, { kind: "not_sent", problem: "wallet_failed", detail: "x" }].map(
      (o) => outcomeLine(a, o as never).line,
    ),
  );
  const M = MARKER;
  return [
    ...strings(markerCopy),
    ...MARKER_REFUSALS.map((r) => markerRefusalLine(r).title),
    ...RULE_REFUSALS.map(ruleLine),
    ...UNMARK_REFUSALS.map(unmarkRefusalLine),
    ...ADMIN_REFUSALS.map((r) => adminRefusalLine(r)),
    ...outcomes,
    ...evidenceMessages(),
    M.lead("this app"),
    M.role.notMarker(ADDRESS_A),
    M.role.retired(5),
    M.role.youAre(ADDRESS_A),
    M.form.fileStatusRedirect(301),
    M.form.resolver(1),
    M.form.resolverText(1),
    M.form.daysHint(400),
    M.plan.endsAt(9, 9, untilWords(9 * DAY, null)),
    M.plan.endsAt(9, 9, untilWords(9 * DAY, 2.18)),
    M.plan.replaces(ADDRESS_A, true),
    M.plan.replaces(ADDRESS_A, false),
    M.kept.made(NAME, DOMAIN),
    M.kept.keptAt("today"),
    M.kept.end(NAME),
    M.kept.remove(NAME),
    M.end.summary(NAME, ADDRESS_A, true),
    M.end.summary(NAME, ADDRESS_A, false),
    M.end.confirm(NAME),
    M.admin.addSummary(ADDRESS_A, true),
    M.admin.addSummary(ADDRESS_A, false),
    M.admin.retireSummary(ADDRESS_A, 1, 2),
    M.admin.keepSummary(NAME, ADDRESS_A),
    M.admin.keepMoves(ADDRESS_A),
  ];
}

describe("the words", () => {
  it("never say verified, trusted, safe or official, here or on a drawn page", async () => {
    const both = await roleOf((f) => f.addMarker(ADMIN_ACCOUNT), ADMIN_ACCOUNT);
    const drawn = [page(model({ role: both })), page(model({ marksLive: false, role: { kind: "not_live" } })), page(model({ role: await roleOf(() => undefined, ADDRESS_A) }))];
    for (const w of [...allLines(), ...drawn]) for (const banned of BANNED) expect(banned.test(w), `${banned} in ${w.slice(0, 80)}`).toBe(false);
  });

  it("follow the voice: no em dash, no word from fishing", () => {
    for (const w of allLines()) {
      expect(w.includes(EM_DASH), w).toBe(false);
      for (const f of FISHING) expect(f.test(w.toLowerCase()), `${f} in ${w.slice(0, 60)}`).toBe(false);
    }
  });

  it("every refusal has its own words", () => {
    for (const [list, line] of [
      [MARKER_REFUSALS, (r: never) => markerRefusalLine(r).title],
      [RULE_REFUSALS, ruleLine],
      [UNMARK_REFUSALS, unmarkRefusalLine],
      [ADMIN_REFUSALS, (r: never) => adminRefusalLine(r)],
    ] as const) {
      const said = (list as unknown as readonly never[]).map(line as (r: never) => string);
      for (const s of said) expect(s.length).toBeGreaterThan(15);
      expect(new Set(said).size, said.join(" | ")).toBe(said.length);
    }
  });

  it("only a write read back as made says it is made; a record's fate is said after a write that did not land", () => {
    for (const a of ["mark", "end", "add", "retire", "keep"] as const) {
      expect(outcomeLine(a, { kind: "done" })).toEqual({ ok: true, line: MARKER.outcome.done[a] });
      for (const o of [{ kind: "unconfirmed" }, { kind: "maybe", detail: "x" }, { kind: "not_sent", problem: "declined", detail: "declined" }] as const) expect(outcomeLine(a, o).ok).toBe(false);
    }
    const plan = {} as never;
    expect(markLine({ ok: true, outcome: { kind: "not_sent", problem: "declined", detail: "declined" }, plan, commitment: 1n }).lines).toEqual([MARKER.outcome.recordGone]);
    expect(markLine({ ok: true, outcome: { kind: "maybe", detail: "timeout" }, plan, commitment: 1n }).lines).toEqual([MARKER.outcome.recordKept]);
    expect(markLine({ ok: false, refusal: { reason: "evidence", problems: [{ field: "file", code: "bad_format", message: "The file is not token lines holding this token." }] } })).toEqual({
      ok: false,
      line: MARKER.refusal.evidence,
      lines: ["The file is not token lines holding this token."],
    });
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
  it("carries the Sample label on every part", async () => {
    const f = world();
    await makeMark({ chain: f.chain, port: f.writer(MARKER_ACCOUNT), session: f.session }, formOf(filled()), MARKER_ACCOUNT);
    const kept = await readKept(f.chain, (await loadEvidence(f.session))!, MARKER_ACCOUNT);
    const markup = html(model({ sample: true, kept, role: await roleOf((x) => x.addMarker(ADMIN_ACCOUNT), ADMIN_ACCOUNT) }));
    // The heading, Check a business, Your records and its record, End a mark, the admin's part and its three steps.
    expect(markup.match(/>Sample</g)?.length).toBeGreaterThanOrEqual(9);
  });

  it("is imported by no file of the app, and test support by nothing shipped", () => {
    const shipped = files(src).filter((p) => !/\.test\.tsx?$/.test(p) && !p.endsWith("test_support.ts"));
    for (const path of shipped) {
      const text = readFileSync(path, "utf8");
      const file = relative(src, path);
      expect(/marker_sample["']/.test(text) && file !== "components/marks/marker_sample.tsx", file).toBe(false);
      expect(/marks\/test_support["']/.test(text), file).toBe(false);
    }
  });

  const out = join(appRoot, "out");
  it.skipIf(!existsSync(out))("the exported site, when built, holds none of it, and holds the page", () => {
    const exported = readdirSync(out, { recursive: true }).map(String).filter((n) => /\.(html|js|txt|css)$/.test(n)).map((n) => join(out, n));
    expect(exported.length).toBeGreaterThan(10);
    for (const path of exported) {
      const text = readFileSync(path, "utf8");
      for (const marker of ["SAMPLE-FIXTURE-MARKER", "sample-birch-tiles", "sample-alder-signs", "sample-cedar-roofing", "Sample: nothing was signed or sent.", "Sample: the owner wrote in Messages."])
        expect(text.includes(marker), `${path}: ${marker}`).toBe(false);
    }
    expect(existsSync(join(out, "mark", "check", "index.html")) || existsSync(join(out, "mark", "check.html"))).toBe(true);
  });
});
