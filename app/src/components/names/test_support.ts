// SAMPLE-FIXTURE-NAMES. Made-up chain state for the chain-name check's tests and screenshots, never
// for the real build: the sample board and the sample directory, each with one entry under a name
// this app keeps back and one under a name the admin kept for the account that holds it. Only tests
// and a screenshot run's throwaway copy of the app import this file (names.test.tsx holds that).
// Every name starts with "sample-", every title with "Sample".

import { type ChainContext, NAMES_PROGRAM, nameMappingKey } from "@kalux/chain";
import { type ScriptOptions, SAMPLE_HEIGHT, SAMPLE_OWNERS, SAMPLE_POSTINGS, SAMPLE_TABLE, type SamplePosting, sampleAnswers, sampleId, scriptedChain } from "../jobs/sample_board";
import { type FakeDirectory, type FakeOptions, SAMPLE_HEIGHT as DIRECTORY_HEIGHT, sampleDirectory, sampleListingId } from "../directory/sample_directory";

/** Posts under a name this app keeps back ("kalux" inside it): left out of lists, marked where opened. */
export const KEPT_BACK_ACCOUNT = "aleo1tgqsqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqspm0mf0";
export const KEPT_BACK_NAME = "sample-kalux-pro";
/** Holds a refused name the admin kept for it with `reserve_for`: shown as a name everywhere. */
export const KEPT_FOR_ACCOUNT = "aleo1tgzqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqslrl684";
export const KEPT_FOR_NAME = "sample-verified-roofing";

const DAY = 28_800;

const must = <T>(r: { ok: true; value: T } | { ok: false; reason: string }): T => {
  if (!r.ok) throw new Error(`sample: ${r.reason}`);
  return r.value;
};

const posting = (n: number, poster: string, business: string, title: string, ago: number): SamplePosting => ({
  poster,
  business,
  id: sampleId(n),
  title: `Sample: ${title}`,
  location: "Bend, Oregon",
  description: `This is a sample posting, made up to show how the board treats the business name on it. ${title}.\n\nNothing here is on the network.`,
  facts: { fieldOfWork: "roofing", jobKind: "full-time", placeType: "on-site", pay: { type: "hourly", currency: "usd", minCents: 2_600, maxCents: 3_200 } },
  postedBlocksAgo: ago,
  days: 30,
});

/** The two postings this fixture adds to the sample board. */
export const NAME_POSTINGS: readonly SamplePosting[] = [
  posting(201, KEPT_BACK_ACCOUNT, KEPT_BACK_NAME, "Roofer under a name kept back", 2 * DAY),
  posting(202, KEPT_FOR_ACCOUNT, KEPT_FOR_NAME, "Roofer under a name kept for its holder", DAY),
];

/** The sample board's answers with the two postings added, and `reserved_for` for the kept name. */
export async function boardAnswersWithNames(postings: readonly SamplePosting[] = [...SAMPLE_POSTINGS, ...NAME_POSTINGS]): Promise<Map<string, unknown>> {
  const answers = await sampleAnswers(postings, SAMPLE_HEIGHT, { owners: SAMPLE_OWNERS });
  const names = SAMPLE_TABLE[NAMES_PROGRAM];
  if (!names.present) throw new Error("sample: no names program");
  answers.set(`program/${names.id}/mapping/reserved_for/${must(nameMappingKey(KEPT_FOR_NAME))}`, KEPT_FOR_ACCOUNT);
  return answers;
}

/** The sample board with the two postings, ready to read. */
export async function sampleBoardWithNames(options: ScriptOptions = {}): Promise<ChainContext> {
  return scriptedChain(await boardAnswersWithNames(), options);
}

/** The sample directory with a listing and a shown card under each of the two names. */
export async function sampleDirectoryWithNames(options: FakeOptions = {}): Promise<FakeDirectory> {
  const d = await sampleDirectory(options);
  d.register(KEPT_BACK_NAME, KEPT_BACK_ACCOUNT, "business", "roofing", DIRECTORY_HEIGHT - 30 * DAY);
  d.register(KEPT_FOR_NAME, KEPT_FOR_ACCOUNT, "business", "roofing", DIRECTORY_HEIGHT - 40 * DAY);
  d.keptFor.set(KEPT_FOR_NAME, KEPT_FOR_ACCOUNT);
  const text = (headline: string) => ({ headline: `Sample: ${headline}`, area: "Bend, Oregon", description: "Sample listing, made up to show how the directory treats its name. Nothing here is on the network." });
  await d.put(KEPT_BACK_ACCOUNT, KEPT_BACK_NAME, sampleListingId(201), text("Roof repairs under a name kept back"), { listedAt: DIRECTORY_HEIGHT - 2 * DAY });
  await d.put(KEPT_FOR_ACCOUNT, KEPT_FOR_NAME, sampleListingId(202), text("Roof repairs under a name kept for its holder"), { listedAt: DIRECTORY_HEIGHT - DAY });
  d.issueCard(KEPT_BACK_NAME, KEPT_BACK_ACCOUNT, true, DIRECTORY_HEIGHT - 29 * DAY);
  d.issueCard(KEPT_FOR_NAME, KEPT_FOR_ACCOUNT, true, DIRECTORY_HEIGHT - 39 * DAY);
  return d;
}
