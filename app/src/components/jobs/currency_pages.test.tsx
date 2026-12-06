import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { type ChainContext, HIRING_ALGS_SEALABLE } from "@kalux/chain";
import { CURRENCIES_OFFERED } from "@kalux/core";
import { HYBRID_ALG } from "@kalux/crypto";
import { EMPTY_FORM, checkForm, formOf } from "../../post/form";
import { EM_DASH, FISHING, readable, strings } from "../copy_rules";
import { APPLY } from "../apply/copy";
import { type ApplyModel, ApplyModelProvider } from "../apply/model";
import { SAMPLE_PICK, loadSample, samplePosting } from "../apply/sample";
import { type PostModel, PostModelProvider } from "../post/model";
import { PostForm } from "../post/PostParts";
import { DEFAULT_QUERY, type SampleBoard, postSample } from "../post/sample";
import { CURRENCY, HIRING_KEY } from "./currency_copy";
import { PostingDetail } from "./PostingPage";
import { SAMPLE_ACCOUNTS, SAMPLE_HEIGHT, SAMPLE_POSTINGS, sampleChain, sampleId } from "./sample_board";

// A posting's currency and its hiring key's algorithm on the pages, without a browser: the form
// offers US dollars only, and only when pay is shown; the posting page names the currency; a
// posting whose hiring key is ML-KEM-1024 is shown and read, says plainly that applying to it is
// not open in this app yet, and its Send stays off. Filled from the sample fixtures, which no
// route imports (their own tests check that the real build holds none of them).

const BOARD: SampleBoard = { accounts: SAMPLE_ACCOUNTS, postings: SAMPLE_POSTINGS, height: SAMPLE_HEIGHT, id: sampleId, chain: () => sampleChain() };
const applyRender = (node: ReactNode, model: ApplyModel | null) => renderToStaticMarkup(<ApplyModelProvider value={model}>{node}</ApplyModelProvider>);
const postRender = (node: ReactNode, model: PostModel) => renderToStaticMarkup(<PostModelProvider value={model}>{node}</PostModelProvider>);

const filled = {
  ...EMPTY_FORM,
  title: "Sample: Roofer, cedar shake",
  location: "Bend, Oregon",
  description: "Sample: cedar shake and metal roofs.",
  fieldOfWork: "roofing",
  jobKind: "full-time",
  placeType: "on-site",
  payType: "hourly",
  payMin: "28",
  payMax: "36.50",
};

const html: Record<string, string> = {};

beforeAll(async () => {
  const worker = await loadSample({ as: "worker", absent: false, stage: "idle", posting: SAMPLE_PICK.form, resume: "sample" });
  const mlKem = samplePosting(SAMPLE_PICK.mlKem1024);
  const hidden = { ...worker.posting, posting: { ...worker.posting.posting, pay: { type: "not-shown" as const, currency: "none" as const, minCents: 0, maxCents: 0 } } };
  const chain: ChainContext = await sampleChain();
  const post = postSample(BOARD, DEFAULT_QUERY, chain);
  const noop = () => {};
  Object.assign(html, {
    shown: applyRender(<PostingDetail posting={worker.posting} signedIn applyOpen />, worker.model),
    hidden: applyRender(<PostingDetail posting={hidden} signedIn />, worker.model),
    mlKem: applyRender(<PostingDetail posting={mlKem} signedIn applyOpen />, worker.model),
    mlKemVisitor: applyRender(<PostingDetail posting={mlKem} signedIn={false} />, null),
    formShown: postRender(<PostForm model={post} mode="post" initial={filled} height={SAMPLE_HEIGHT} onDone={noop} />, post),
    formHidden: postRender(<PostForm model={post} mode="post" initial={EMPTY_FORM} height={SAMPLE_HEIGHT} onDone={noop} />, post),
  });
}, 60_000);

describe("the words", () => {
  const words = [
    ...strings(CURRENCY),
    ...strings(HIRING_KEY),
    ...CURRENCIES_OFFERED.flatMap((c) => [CURRENCY.form.option(c), CURRENCY.name(c), CURRENCY.withCurrency("$25 to $35 an hour", c)]),
  ];

  it("has no em dash and no word from fishing", () => {
    expect(words.length).toBeGreaterThan(6);
    for (const w of words) {
      expect(w.includes(EM_DASH), w).toBe(false);
      for (const re of FISHING) expect(re.test(w.toLowerCase()), `${w} ${re}`).toBe(false);
    }
  });

  it("names the program and the product nowhere: both come from chain's table and core", () => {
    for (const w of words) {
      expect(/kalux_[a-z]+_v\d/.test(w), w).toBe(false);
      expect(/\bKalux\b/.test(w), w).toBe(false);
    }
  });
});

describe("the form", () => {
  it("offers US dollars only, and only once pay is shown", () => {
    expect(CURRENCIES_OFFERED).toEqual(["usd"]);
    expect(html.formShown).toContain(`>${CURRENCY.form.label}</label>`);
    expect(readable(html.formShown!)).toContain(CURRENCY.form.hint);
    const options = [...(html.formShown!.match(/<select[^>]*id="[^"]*-currency"[^>]*>([\s\S]*?)<\/select>/)?.[1] ?? "").matchAll(/<option[^>]*value="([^"]*)"/g)].map((m) => m[1]);
    expect(options).toEqual(["usd"]);
    expect(html.formHidden).not.toContain(`>${CURRENCY.form.label}</label>`);
  });

  it("sends the currency only with shown pay, and puts it back when editing", () => {
    const shown = checkForm(filled);
    expect(shown.ok && shown.posting.pay.currency).toBe("usd");
    // A hidden currency field keeps its value; with pay not shown it is not sent.
    const hidden = checkForm({ ...filled, payType: "not-shown", payMin: "", payMax: "" });
    expect(hidden.ok && hidden.posting.pay.currency).toBe("none");
    // A currency the form does not offer is refused at its field, in plain words.
    const other = checkForm({ ...filled, currency: "usdcx" });
    expect(!other.ok && other.problems.currency).toBe("Pay can be shown in US dollars only, for now.");
    const none = checkForm({ ...filled, currency: "" });
    expect(!none.ok && none.problems.currency).toBeTruthy();
    if (!shown.ok || !hidden.ok) throw new Error("form");
    expect(formOf(shown.posting, 5).currency).toBe("usd");
    expect(formOf(hidden.posting, 5).currency).toBe("usd");
  });
});

describe("the posting page", () => {
  it("names the currency of the pay, and says when there is none", () => {
    const shown = readable(html.shown!);
    expect(shown).toContain(", in US dollars");
    expect(shown).toMatch(new RegExp(`${CURRENCY.term}\\s*US dollars`));
    expect(readable(html.hidden!)).toMatch(new RegExp(`${CURRENCY.term}\\s*${CURRENCY.none}`));
    // A posting this app can seal to has no notice about its key.
    expect(shown).not.toContain(HIRING_KEY.notYet.title);
  });

  it("shows an ML-KEM-1024 posting, says applying to it is not open here yet, and offers no live Send", () => {
    expect(HIRING_ALGS_SEALABLE).toEqual([HYBRID_ALG.P256_ML_KEM_768]);
    expect(samplePosting(SAMPLE_PICK.mlKem1024).hiringAlg).toBe(HYBRID_ALG.P256_ML_KEM_1024);
    for (const page of ["mlKem", "mlKemVisitor"]) {
      const t = readable(html[page]!);
      expect(t, page).toContain(HIRING_KEY.notYet.title);
      expect(t, page).toContain(HIRING_KEY.notYet.text);
      expect(t, page).toContain("Sample: Records clerk");
    }
    expect(readable(html.mlKem!)).toContain(APPLY.panel.refusal.hiring_key_not_supported);
    expect(html.mlKem).toMatch(new RegExp(`<button[^>]*aria-disabled="true"[^>]*>${APPLY.panel.send}</button>`));
    expect(html.mlKem).not.toMatch(new RegExp(`<button(?![^>]*aria-disabled)[^>]*>${APPLY.panel.send}</button>`));
  });
});
