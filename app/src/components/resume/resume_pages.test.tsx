import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { RESUME_PLACES, type ResumeFact, checkResumeDisclosure, rootText } from "@kalux/core";
import { rootOf } from "../../resume/service";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import { CheckBody, checkGiven } from "./CheckPage";
import { ResumeBody } from "./ResumePage";
import { ShowBody, Uncommitted } from "./ShowPage";
import * as copy from "./copy";
import { type ResumeModel, ResumeModelProvider } from "./model";
import { ReaderView, factFields, factWords, monthWords } from "./parts";
import { RESUME_PATHS } from "./paths";
import { sampleDisclosure, sampleModel } from "./sample";

// The resume pages without a browser: every word in copy.ts, "Your resume", "Show facts" with a
// choice made and with none, and the reader's page given good, changed and empty facts, all from
// the sample fixture. Then the source: the sample never reaches the real build.

const R = copy.RESUME;
const href = (path: string) => new RegExp(`href="${path.slice(0, -1)}/?"`);
const render = (node: ReactNode, model: ResumeModel | null) => renderToStaticMarkup(<ResumeModelProvider value={model}>{node}</ResumeModelProvider>);

function copyStrings(value: unknown): string[] {
  if (typeof value === "function") {
    return [(value as (...a: unknown[]) => unknown)(2, 2), (value as (...a: unknown[]) => unknown)("Sample", 1)].filter((s): s is string => typeof s === "string");
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return Object.values(value).flatMap(copyStrings);
  return strings(value);
}

const html: Record<string, string> = {};
const worker = sampleModel("worker");
const PICK = [1, 2, 4, 5];

beforeAll(() => {
  Object.assign(html, {
    mine: render(<ResumeBody />, worker),
    mineEmpty: render(<ResumeBody />, sampleModel("worker", true)),
    mineBusiness: render(<ResumeBody />, sampleModel("business")),
    mineDamaged: render(<ResumeBody />, { ...worker, kept: null, problem: "damaged" }),
    mineLoading: render(<ResumeBody />, { ...worker, kept: null }),
    show: render(<ShowBody initialChosen={PICK} />, worker),
    showNone: render(<ShowBody />, worker),
    showEmpty: render(<ShowBody />, sampleModel("worker", true)),
    showUncommitted: render(<ShowBody />, { ...worker, kept: worker.kept && { ...worker.kept, commitment: null } }),
    checkGood: render(<CheckBody initial={sampleDisclosure("good")} />, worker),
    checkTampered: render(<CheckBody initial={sampleDisclosure("tampered")} />, sampleModel("business")),
    checkEmpty: render(<CheckBody initial={sampleDisclosure("empty")} />, worker),
    checkBlank: render(<CheckBody />, null),
    checkMatched: render(<CheckBody initial={sampleDisclosure("good")} initialRoot={rootText(goodRoot())} />, worker),
    checkOtherRoot: render(<CheckBody initial={sampleDisclosure("good")} initialRoot={rootText(nearRoot())} />, worker),
    checkPrefixRoot: render(<CheckBody initial={sampleDisclosure("good")} initialRoot={rootText(goodRoot()).slice(0, 24)} />, worker),
  });
});

/** The root the sample's good facts carry, and one that differs from it only in its last bit. */
const goodRoot = (): Uint8Array => {
  const c = checkResumeDisclosure(sampleDisclosure("good"));
  if (!c.ok) throw new Error(c.reason);
  return c.value.root;
};
const nearRoot = (): Uint8Array => {
  const r = Uint8Array.from(goodRoot());
  r[31] = (r[31] ?? 0) ^ 1;
  return r;
};

/** The part of a page between two headings' words. */
const between = (page: string, from: string, to: string): string => {
  const t = readable(page);
  const a = t.indexOf(from);
  const b = t.indexOf(to, a + from.length);
  expect(a, from).toBeGreaterThanOrEqual(0);
  expect(b, to).toBeGreaterThan(a);
  return t.slice(a, b);
};

describe("the resume pages' words", () => {
  const words = copyStrings(copy);
  let everything = "";
  beforeAll(() => {
    everything = [...words, ...Object.values(html).flatMap((h) => [readable(h), ...spoken(h)])].join("\n").toLowerCase();
  });

  it("has words to check", () => {
    expect(words.length).toBeGreaterThan(100);
  });

  it("has no em dash and no word from fishing", () => {
    for (const text of words) expect(text.includes(EM_DASH), text).toBe(false);
    for (const [page, h] of Object.entries(html)) expect(h.includes(EM_DASH), page).toBe(false);
    for (const word of FISHING) expect(word.exec(everything)?.[0], String(word)).toBeUndefined();
  });

  it("claims no protection that is not built, and never that a fact is true (rule K-04)", () => {
    for (const bad of ["end-to-end", "anonymous", "untraceable", "guarantee", "100%", "verified", "zero-knowledge", "zero knowledge", "on chain", "on the chain", "our server", "we store", "in the cloud", "cannot be copied", "only you can"]) {
      expect(everything.includes(bad), bad).toBe(false);
    }
    // "true" appears only where a page says what is not proven.
    for (const m of everything.matchAll(/\btrue\b/g)) expect(everything.slice(Math.max(0, m.index - 20), m.index), m[0]).toMatch(/that any fact is $/);
    expect(R.reader.limits[0]).toContain("That any fact is true");
    expect(R.reader.okTitle).toBe("Every fact below belongs to the resume behind this root.");
  });

  it("says the linkability cost plainly, and what a reader cannot learn", () => {
    expect(R.root.same).toContain("two readers who compare roots can tell they were shown parts of the same resume");
    expect(R.reader.hidden).toContain("cannot tell how many more facts it holds");
    expect(R.reader.hidden).toContain(`${RESUME_PLACES} places`);
    expect(R.reader.limits.join(" ")).toContain("anyone can pass them on");
    expect(R.reader.limits.join(" ")).toContain("not on the network and carries no date");
    expect(R.show.give).toContain("Anyone you give them to can pass them on");
  });

  it("has a refusal for every reason a reader or an edit can give", () => {
    for (const reason of ["malformed", "too_long", "empty", "too_many", "repeated_place", "repeated_fact", "not_in_root", "not_a_fact", "other_root"] as const) expect(R.reader.refused[reason]).toBeTruthy();
  });

  it("writes a fact in words", () => {
    expect(monthWords("2019-04")).toBe("April 2019");
    expect(factWords({ kind: "experience", fields: { role: "Roofer", employer: "Cedar", place: "", from: "2020-01", to: "", summary: "" } })).toEqual({ main: "Roofer at Cedar", detail: "from January 2020, still there" });
    expect(factWords({ kind: "contact", fields: { method: "phone", value: "555 0100" } }).main).toBe("Phone: 555 0100");
    expect(factWords({ kind: "availability", fields: { job_kind: "seasonal", from: "" } }).main).toBe("Seasonal");
  });
});

describe("Your resume", () => {
  it("lists every fact by group, each with Edit and Remove named for it, and the add form", () => {
    const t = readable(html.mine!);
    expect(t).toContain(R.sample);
    for (const f of worker.kept!.facts) expect(t, f.kind).toContain(factWords(f).main.slice(0, 20));
    for (const g of ["Summary", "Work history", "Education", "Licences and certificates", "Skills and languages", "Availability", "Contact details"]) expect(t).toContain(g);
    expect(html.mine).toContain(`aria-label="${R.mine.editLabel("Carpenter at Sample Pine Builders, Redmond, Oregon")}"`);
    expect(html.mine).toContain(`aria-label="${R.mine.removeLabel("Finish carpentry")}"`);
    expect(t).toContain(R.form.addHeading);
    expect(t).toContain(R.mine.count(10));
    expect(t).toContain(R.kept);
  });

  it("shows the root and says what it means for who can match what", () => {
    const t = readable(html.mine!);
    expect(t).toContain(rootText(rootOf(worker.kept!) as Uint8Array));
    expect(t).toContain(R.root.same);
    expect(t).toContain(R.root.renew);
    expect(html.mine).toMatch(href(RESUME_PATHS.show));
  });

  it("an empty resume says what to add, and has no root yet", () => {
    const t = readable(html.mineEmpty!);
    expect(t).toContain(R.mine.empty.title);
    expect(t).toContain(R.root.none);
    expect(t).not.toContain(R.root.renew);
  });

  it("a business is told it keeps no resume, and pointed to checking facts", () => {
    const t = readable(html.mineBusiness!);
    expect(t).toContain(R.notWorker.title);
    expect(t).not.toContain(R.form.addHeading);
    expect(html.mineBusiness).toMatch(href(RESUME_PATHS.check));
    expect(html.mineBusiness).not.toMatch(href(RESUME_PATHS.show));
  });

  it("a resume that could not be read offers nothing that writes over it", () => {
    const t = readable(html.mineDamaged!);
    expect(t).toContain(R.damaged);
    expect(t).not.toContain(R.form.add);
    expect(readable(html.mineLoading!)).toContain(R.loading);
  });
});

describe("Show facts", () => {
  const reader = () => between(html.show!, R.show.readerHeading, R.show.learns);
  const hidden = () => between(html.show!, R.show.hiddenHeading, R.show.readerHeading);

  it("shows the reader exactly the facts picked, checked as the reader's page checks them", () => {
    const t = reader();
    expect(t).toContain(R.reader.okTitle);
    for (const i of PICK) for (const { value } of factFields(worker.kept!.facts[i]!)) expect(t).toContain(value);
    expect(t).toContain(R.reader.shownHeading(4));
    expect(t).toContain(R.reader.placesNotShown(RESUME_PLACES - 4));
    expect(t).toContain(rootText(rootOf(worker.kept!) as Uint8Array));
  });

  it("keeps the rest out of what the reader sees, and lists it for the worker only", () => {
    const r = reader();
    const h = hidden();
    for (const [i, f] of worker.kept!.facts.entries()) {
      if (PICK.includes(i)) continue;
      for (const { value } of factFields(f)) if (value.length >= 6) expect(r, f.kind).not.toContain(value);
      expect(h, f.kind).toContain(factWords(f).main);
    }
    expect(h).toContain(R.show.hiddenMine(6));
    expect(h).toContain(R.kept);
  });

  it("the text to give holds the picked facts and none of the others", () => {
    const m = /<textarea[^>]*readOnly=""[^>]*>([^<]*)<\/textarea>/i.exec(html.show!) ?? /<textarea[^>]*readonly=""[^>]*>([^<]*)<\/textarea>/i.exec(html.show!);
    expect(m).not.toBeNull();
    const text = (m![1] ?? "").replaceAll("&quot;", '"');
    const checked = checkResumeDisclosure(text);
    expect(checked.ok && checked.value.shown.map((s) => s.fact)).toEqual(PICK.map((i) => worker.kept!.facts[i]));
    for (const secret of ["sample-ana", "Spanish", "Reading plans"]) expect(text).not.toContain(secret);
  });

  it("with nothing picked, says a disclosure needs a fact, and offers nothing to copy", () => {
    const t = readable(html.showNone!);
    expect(t).toContain(R.show.nothing);
    expect(html.showNone).not.toContain("<textarea");
    expect(html.showNone).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>${R.show.copy}<`));
  });

  it("announces only how many facts the reader will see, not the whole preview on every change", () => {
    const at = html.show!.indexOf(R.show.readerHeading);
    const end = html.show!.indexOf(R.show.learns, at);
    expect(at).toBeGreaterThanOrEqual(0);
    const preview = html.show!.slice(at, end);
    expect(preview).not.toContain("aria-live");
    expect(preview).toContain(`role="status" class="mt-2 text-step--1 text-muted">${R.show.readerCount(4)}<`);
    expect(readable(html.showNone!)).toContain(R.show.readerCount(0));
  });

  it("says facts are attached when applying, and that applying is not live yet", () => {
    const t = readable(html.show!);
    expect(t).toContain(R.show.applyTag);
    expect(t).toContain(R.show.applyNote);
  });

  it("an empty resume has nothing to show; one with no root yet waits for it", () => {
    expect(readable(html.showEmpty!)).toContain(R.show.noFacts.title);
    expect(readable(html.showUncommitted!)).toContain(R.loading);
    expect(html.showUncommitted).not.toContain(R.show.legend);
  });

  it("a root that could not be made says why and offers to try again, instead of reading for good", () => {
    for (const reason of ["damaged", "no_room", "changed_elsewhere", "unexpected"] as const) {
      const t = readable(renderToStaticMarkup(<Uncommitted preparing={false} refused={reason} onRetry={() => {}} />));
      expect(t, reason).toContain(R.show.prepareFailed);
      expect(t, reason).toContain(R.refusal[reason]);
      expect(t, reason).toContain(R.show.tryAgain);
      expect(t, reason).not.toContain(R.loading);
    }
    expect(readable(renderToStaticMarkup(<Uncommitted preparing refused="damaged" onRetry={() => {}} />))).toContain(R.show.preparing);
    expect(readable(renderToStaticMarkup(<Uncommitted preparing={false} refused={null} onRetry={() => {}} />))).toContain(R.loading);
  });
});

describe("Check facts", () => {
  it("good facts: each one proven to belong to the root, the rest hidden, and what it does not prove", () => {
    const t = readable(html.checkGood!);
    expect(t).toContain(R.reader.okTitle);
    expect(t).toContain(R.reader.shownHeading(4));
    expect(t).toContain(R.reader.hidden);
    for (const l of R.reader.limits) expect(t).toContain(l);
    expect(t).toContain("Sample Pine Builders");
    expect(t).not.toContain(R.reader.refusedTitle);
  });

  it("shows the whole root, all 64 characters, never only a prefix", () => {
    const t = readable(html.checkGood!);
    const whole = rootText(goodRoot());
    expect(whole.replace(/ /g, "")).toHaveLength(64);
    expect(t).toContain(whole);
    expect(R.reader.rootHint).toContain("the same full root means the same resume");
  });

  it("holds the facts to a root the reader was given before", () => {
    const good = sampleDisclosure("good");
    expect(checkGiven(good, "")).toMatchObject({ rootProblem: null, matched: false, result: { ok: true } });
    expect(checkGiven(good, rootText(goodRoot()))).toMatchObject({ rootProblem: null, matched: true, result: { ok: true } });
    expect(checkGiven(good, rootText(goodRoot()).replace(/ /g, "").toUpperCase())).toMatchObject({ matched: true });
    expect(checkGiven(good, rootText(nearRoot()))).toEqual({ result: { ok: false, reason: "other_root" }, rootProblem: null, matched: false });
    // A prefix, even a long one, is not a root: nothing is checked against it.
    expect(checkGiven(good, rootText(goodRoot()).slice(0, 24))).toEqual({ result: null, rootProblem: R.check.rootBad, matched: false });
  });

  it("on the page: the root given before matches, another is refused, a prefix is sent back", () => {
    expect(readable(html.checkMatched!)).toContain(R.reader.matched);
    expect(readable(html.checkMatched!)).toContain(R.reader.okTitle);
    const other = readable(html.checkOtherRoot!);
    expect(other).toContain(R.reader.refused.other_root);
    expect(other).not.toContain(R.reader.okTitle);
    expect(other).not.toContain("Sample Pine Builders");
    const prefix = readable(html.checkPrefixRoot!);
    expect(prefix).toContain(R.check.rootBad);
    expect(prefix).not.toContain(R.reader.okTitle);
    expect(html.checkPrefixRoot).toMatch(/aria-invalid="true"/);
    expect(readable(html.checkGood!)).toContain(R.check.rootLabel);
    expect(readable(html.checkGood!)).not.toContain(R.reader.matched);
  });

  it("draws each shown fact field by field, so two different facts never read the same", () => {
    const a: ResumeFact = { kind: "licence", fields: { name: "Electrician, issued by State Board", issuer: "", expires: "" } };
    const b: ResumeFact = { kind: "licence", fields: { name: "Electrician", issuer: "State Board", expires: "" } };
    // The one-line words the worker's own lists use are the same for both: the reader's view must not use them.
    expect(factWords(a).main).toBe(factWords(b).main);
    expect(factFields(a)).toEqual([{ label: "Licence or certificate", value: "Electrician, issued by State Board" }]);
    expect(factFields(b)).toEqual([
      { label: "Licence or certificate", value: "Electrician" },
      { label: "Issued by", value: "State Board" },
    ]);
    const view = (fact: ResumeFact) =>
      renderToStaticMarkup(<ReaderView result={{ ok: true, value: { root: goodRoot(), shown: [{ place: 3, fact }], placesNotShown: RESUME_PLACES - 1 } }} />);
    const va = view(a);
    const vb = view(b);
    expect(va).not.toBe(vb);
    expect(vb).toContain("<dt");
    expect(vb).toMatch(/<dt[^>]*>Issued by<\/dt><dd[^>]*><bdi>State Board<\/bdi><\/dd>/);
    expect(va).not.toContain(">Issued by<");
    const job: ResumeFact = { kind: "experience", fields: { role: "Foreman at Bechtel, Seattle", employer: "Self", place: "", from: "2020-01", to: "", summary: "" } };
    expect(factFields(job)).toEqual([
      { label: "Role", value: "Foreman at Bechtel, Seattle" },
      { label: "Employer", value: "Self" },
      { label: "Started", value: "January 2020" },
    ]);
  });

  it("changed facts are refused whole, and nothing of them is shown", () => {
    const t = readable(html.checkTampered!);
    expect(t).toContain(R.reader.refusedTitle);
    expect(t).toContain(R.reader.refused.not_in_root);
    expect(t).not.toContain("Sample Pine Builders");
    expect(t).not.toContain(R.reader.okTitle);
  });

  it("facts that show nothing are refused", () => {
    expect(readable(html.checkEmpty!)).toContain(R.reader.refused.empty);
  });

  it("with nothing given yet, shows the form and no result; any account sees the Check tab", () => {
    const t = readable(html.checkBlank!);
    expect(t).toContain(R.check.pasteLabel);
    expect(t).not.toContain(R.reader.okTitle);
    expect(html.checkTampered).toMatch(href(RESUME_PATHS.check));
    expect(html.checkTampered).not.toMatch(href(RESUME_PATHS.mine));
  });
});

describe("the sample never ships", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const appRoot = fileURLToPath(new URL("../../..", import.meta.url));
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });

  it("no file of the app imports it but its own test", () => {
    const importers = walk(root)
      .filter((p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(join("resume", "sample.tsx")) && !/\.test\.tsx?$/.test(p))
      .filter((p) => /["'][^"']*resume\/sample["']/.test(readFileSync(p, "utf-8")) || (p.includes(join("components", "resume")) && /["']\.\/sample["']/.test(readFileSync(p, "utf-8"))));
    expect(importers).toEqual([]);
  });

  it("the exported site, when built, holds none of it", () => {
    const out = join(appRoot, "out");
    if (!existsSync(out)) return;
    const exported = readdirSync(out, { recursive: true }).map(String).filter((n) => /\.(html|js|txt|css)$/.test(n)).map((n) => join(out, n));
    expect(exported.length).toBeGreaterThan(10);
    for (const path of exported) {
      const text = readFileSync(path, "utf8");
      for (const mark of ["SAMPLE-FIXTURE-RESUME", "Sample Pine Builders", "sample-ana@example.com", "Sample Safety Council"]) expect(text.includes(mark), `${path}: ${mark}`).toBe(false);
    }
    // The real pages are there.
    for (const page of ["resume/index.html", "resume/show/index.html", "resume/check/index.html"]) expect(existsSync(join(out, page)), page).toBe(true);
  });
});
