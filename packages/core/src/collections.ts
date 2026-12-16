// ---------------------------------------------------------------------------
// What an account keeps in the vault: one collection per name, each with its
// own schema (schema.ts).
//
// The vault seals one blob per collection name and seals a collection again
// whenever it changes. So the collections are split by how they grow:
//
//   profile, settings, hidden, resume   small; change when the person edits them
//   setup                               where the account stands in its setup steps
//   keys                                every secret, by purpose; changes when a key is made
//   conversations                       a short line per conversation, for the list screen
//   conversation.<id>                   one conversation: its state and newest messages
//   conversation.<id>.<n>               page n of its older messages, written once
//   postings                            this business's postings
//   applicants.<ref>                    who applied to one posting
//   applications                        this person's applications and applied markers
//   drafts                              unsent work
//   jobs                                job offers made and received (review_vault.ts)
//   reviews                             reviews written and replies sent (review_vault.ts)
//   credentials                         a worker's credentials and the asks for them
//   vouched                             the credentials this business issued
//   opportunities                       this business's opportunities, its responses sent and
//                                       admitted (opportunity_vault.ts)
//
// A new message rewrites its own conversation and the index (one collection
// of short lines, up to MAX_CONVERSATIONS of them, to update the time and the
// unread count), and nothing else: not the other conversations, not the keys.
// The vault also seals its head again on every write. A conversation's
// collection holds at most 400 messages (MAX_CONVERSATION_MESSAGES); then
// the oldest 200 move to a page that is never rewritten (`pageOut` in
// conversation.ts), so every page holds 200.
//
// The vault allows 2,048 collections an account. The fifteen fixed collections,
// at most 1,500 conversations and an applicant list for each of at most 200
// postings come to 1,715, which leaves 333 for pages of older messages, for
// all conversations together (MAX_TOTAL_PAGES). MAX_PAGES caps one
// conversation. Counting pages across conversations, and dropping the oldest
// when the total is reached, is the app's job: this module reads one
// collection at a time and cannot see the others.
//
// Secrets are kept as unpadded base64url text, inside the sealed collection.
// ---------------------------------------------------------------------------

import { KEM_SEED_BYTES, PUBLIC_KEY_BYTES, commitFacts, equalBytes, fromBase64Url, isPublicKey } from "@kalux/crypto";
import { type ApplicantList, parseApplicantList } from "./applicants";
import { type CredentialKind, credentialFactsOf, isCredentialIdText, isCredentialKind, parseCredentialIdText } from "./credential";
import { type CredentialOpening, credentialId, credentialOpening, holderFromLock, parseCredentialOpening, recordsFromText } from "./credential_id";
import { type Conversation, PAGE_MESSAGES, type Party, type StoredMessage, isAddress, parseConversation, parseStoredMessage } from "./conversation";
import { type HelloStatus } from "./hello";
import { type LocalId, type MessageId, type PostingId, isLocalId, isMessageId, isPostingId } from "./ids";
import { type Name, isName } from "./names";
import { type Result, fail, hasOnlyKeys, isRecord, ok } from "./result";
import { MAX_RESUME_FACTS, MAX_RESUME_TEXT_BYTES, type Resume, factTextBytes, parseResumeFact } from "./resume";
import { isPlaces } from "./resume_disclosure";
import { JOBS_VERSION, type Jobs, type Reviews, parseJobs, parseReviews } from "./review_vault";
import { MAX_MY_OPPORTUNITIES, MAX_RESPONSE_KEYS, type Opportunities, parseOpportunities } from "./opportunity_vault";
import { type Read, type Schema, firstVersion, readWith } from "./schema";
import { type TextRule, isClean, textProblems } from "./text";
import { ACCOUNT_KINDS, type AccountKind, FIELDS_OF_WORK, type FieldOfWork } from "./vocabulary";

export const MAX_CONVERSATIONS = 1_500;
export const MAX_MY_POSTINGS = 200;
export const MAX_APPLICATIONS = 1_000;
export const MAX_DRAFTS = 100;
export const MAX_HIDDEN_NAMES = 1_000;
/** The most fact-commitment seeds `keys.factSeeds` holds. */
export const MAX_FACT_SEEDS = 64;
/** The most pages of older messages kept for one conversation. */
export const MAX_PAGES = 50;
/** The most bytes of one value in a draft. */
export const MAX_DRAFT_VALUE_BYTES = 20_000;
/** The vault's limit on collections for one account. */
export const VAULT_COLLECTION_LIMIT = 2_048;

const SECRET_BYTES = 32;
const isB64 = (v: unknown, length: number): v is string => fromBase64Url(v)?.length === length;
const isKeyText = (v: unknown): v is string => {
  const b = fromBase64Url(v);
  return b !== null && b.length === PUBLIC_KEY_BYTES && isPublicKey(b);
};
const isTime = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isText = (v: unknown, rule: TextRule): v is string => typeof v === "string" && isClean(v, rule) && textProblems("x", "x", v, rule).length === 0;
const LINE_120: TextRule = { maxBytes: 120, required: false, multiline: false };

/** Each element of a list through `parse`; "damaged" if any fails, the list is sparse, or it is longer than `max`. */
function listOf<T>(raw: unknown, max: number, parse: (v: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw) || raw.length > max) return null;
  const out: T[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (!Object.hasOwn(raw, i)) return null;
    const v = parse(raw[i]);
    if (v === null) return null;
    out.push(v);
  }
  return out;
}

/** A plain object's entries, each key passing `key` and each value through `parse`. */
function mapOf<T>(raw: unknown, max: number, key: (k: string) => boolean, parse: (v: unknown) => T | null): Record<string, T> | null {
  if (!isRecord(raw)) return null;
  const keys = Object.keys(raw);
  if (keys.length > max) return null;
  const out: Record<string, T> = Object.create(null) as Record<string, T>;
  for (const k of keys) {
    if (!key(k)) return null;
    const v = parse(raw[k]);
    if (v === null) return null;
    out[k] = v;
  }
  return out;
}

const unique = (values: readonly string[]) => new Set(values).size === values.length;

// ---- profile -------------------------------------------------------------------

export type Profile = {
  readonly v: 1;
  readonly accountKind: AccountKind;
  /** The registered name, once there is one. */
  readonly name: Name | null;
  readonly fieldOfWork: FieldOfWork;
  readonly area: string;
  readonly about: string;
};
export const PROFILE_ABOUT_BYTES = 1_500;

export function parseProfile(raw: unknown): Result<Profile, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "accountKind", "name", "fieldOfWork", "area", "about"]) || raw.v !== 1) return fail("damaged");
  if (!ACCOUNT_KINDS.isKey(raw.accountKind) || !(raw.name === null || isName(raw.name)) || !FIELDS_OF_WORK.isKey(raw.fieldOfWork)) return fail("damaged");
  if (!isText(raw.area, LINE_120) || !isText(raw.about, { maxBytes: PROFILE_ABOUT_BYTES, required: false, multiline: true })) return fail("damaged");
  return ok({ v: 1, accountKind: raw.accountKind, name: raw.name, fieldOfWork: raw.fieldOfWork, area: raw.area, about: raw.about });
}

// ---- keys ------------------------------------------------------------------------

/** A saved P-256 key pair (`exportKeyPair`): the public key and the private scalar, each as base64url. */
export type StoredKeyPair = { readonly publicKey: string; readonly scalar: string };

export type Keys = {
  readonly v: 1;
  /** The secret behind this account's applied markers (`appliedMarker`). */
  readonly markerSecret: string | null;
  /** A hiring key pair per posting of mine, by posting id. */
  readonly hiring: Readonly<Record<string, StoredKeyPair>>;
  /** My key pair for each hello, by conversation id. */
  readonly hello: Readonly<Record<string, StoredKeyPair>>;
  /** Pair keys, by the reference a conversation holds. */
  readonly pairs: Readonly<Record<string, string>>;
  /** Seeds of fact commitments (`commitFacts`), by a local reference. */
  readonly factSeeds: Readonly<Record<string, string>>;
  /**
   * ML-KEM seeds (64 bytes each, `newKemSeed`): the post-quantum half of a hybrid key. `hiring`
   * by posting id, beside the posting's P-256 hiring pair; `hello` by conversation id, beside the
   * hello's P-256 pair, kept until the answer to that hello is in. A keys collection written
   * before these existed has neither, and reads as having none.
   */
  readonly kemHiring: Readonly<Record<string, string>>;
  readonly kemHello: Readonly<Record<string, string>>;
  /**
   * Response keys, by opportunity id (opportunity_vault.ts): every key an opportunity of mine ever
   * had, oldest first, the last the one it carries now. `opportunity` holds the P-256 pairs and
   * `kemOpportunity` the ML-KEM seeds, in the same order, so the n-th of each make one key. Both
   * name the same opportunities with lists of the same length. A keys collection written before
   * these existed has neither, and reads as having none.
   */
  readonly opportunity: Readonly<Record<string, readonly StoredKeyPair[]>>;
  readonly kemOpportunity: Readonly<Record<string, readonly string[]>>;
};

const pair = (v: unknown): StoredKeyPair | null =>
  isRecord(v) && hasOnlyKeys(v, ["publicKey", "scalar"]) && isKeyText(v.publicKey) && isB64(v.scalar, SECRET_BYTES) ? { publicKey: v.publicKey, scalar: v.scalar } : null;
const secret = (v: unknown): string | null => (isB64(v, SECRET_BYTES) ? v : null);
const kemSeed = (v: unknown): string | null => (isB64(v, KEM_SEED_BYTES) ? v : null);

export const emptyKeys = (): Keys => ({ v: 1, markerSecret: null, hiring: {}, hello: {}, pairs: {}, factSeeds: {}, kemHiring: {}, kemHello: {}, opportunity: {}, kemOpportunity: {} });

const KEYS_MEMBERS = ["v", "markerSecret", "hiring", "hello", "pairs", "factSeeds"];

export function parseKeys(raw: unknown): Result<Keys, "damaged"> {
  if (!isRecord(raw) || raw.v !== 1) return fail("damaged");
  // The six members of a collection written before the ML-KEM seeds, then each later pair of
  // members both or neither: the ML-KEM seeds, then the response keys.
  const withKem = Object.hasOwn(raw, "kemHiring") || Object.hasOwn(raw, "kemHello");
  const withOpportunity = Object.hasOwn(raw, "opportunity") || Object.hasOwn(raw, "kemOpportunity");
  const members = [...KEYS_MEMBERS, ...(withKem ? ["kemHiring", "kemHello"] : []), ...(withOpportunity ? ["opportunity", "kemOpportunity"] : [])];
  if (!hasOnlyKeys(raw, members) || !members.every((m) => Object.hasOwn(raw, m))) return fail("damaged");
  if (!(raw.markerSecret === null || isB64(raw.markerSecret, SECRET_BYTES))) return fail("damaged");
  const hiring = mapOf(raw.hiring, MAX_MY_POSTINGS, isPostingId, pair);
  const hello = mapOf(raw.hello, MAX_CONVERSATIONS, isLocalId, pair);
  const pairs = mapOf(raw.pairs, MAX_CONVERSATIONS, isLocalId, secret);
  const factSeeds = mapOf(raw.factSeeds, MAX_FACT_SEEDS, isLocalId, secret);
  const kemHiring = withKem ? mapOf(raw.kemHiring, MAX_MY_POSTINGS, isPostingId, kemSeed) : {};
  const kemHello = withKem ? mapOf(raw.kemHello, MAX_CONVERSATIONS, isLocalId, kemSeed) : {};
  if (!hiring || !hello || !pairs || !factSeeds || !kemHiring || !kemHello) return fail("damaged");
  const opportunity = withOpportunity ? mapOf(raw.opportunity, MAX_MY_OPPORTUNITIES, isPostingId, (v) => nonEmptyListOf(v, MAX_RESPONSE_KEYS, pair)) : {};
  const kemOpportunity = withOpportunity ? mapOf(raw.kemOpportunity, MAX_MY_OPPORTUNITIES, isPostingId, (v) => nonEmptyListOf(v, MAX_RESPONSE_KEYS, kemSeed)) : {};
  if (!opportunity || !kemOpportunity || !sameLists(opportunity, kemOpportunity)) return fail("damaged");
  return ok({ v: 1, markerSecret: raw.markerSecret, hiring, hello, pairs, factSeeds, kemHiring, kemHello, opportunity, kemOpportunity });
}

/** A list of 1 to `max` elements through `parse`, or null. */
const nonEmptyListOf = <T>(raw: unknown, max: number, parse: (v: unknown) => T | null): T[] | null => {
  const list = listOf(raw, max, parse);
  return list && list.length > 0 ? list : null;
};

/** Whether two maps name the same ids with lists of the same length. */
function sameLists(a: Record<string, readonly unknown[]>, b: Record<string, readonly unknown[]>): boolean {
  const ids = Object.keys(a);
  return ids.length === Object.keys(b).length && ids.every((id) => Object.hasOwn(b, id) && (b[id] as readonly unknown[]).length === (a[id] as readonly unknown[]).length);
}

// ---- conversations (the index) -------------------------------------------------------

export type ConversationLine = {
  readonly id: LocalId;
  readonly them: Party;
  readonly postingId: PostingId | null;
  readonly hello: HelloStatus;
  readonly lastAt: number;
  readonly unread: number;
};
export type ConversationIndex = { readonly v: 1; readonly entries: readonly ConversationLine[] };

const line = (v: unknown): ConversationLine | null => {
  if (!isRecord(v) || !hasOnlyKeys(v, ["id", "them", "postingId", "hello", "lastAt", "unread"])) return null;
  const them = v.them;
  if (!isLocalId(v.id) || !isRecord(them) || !hasOnlyKeys(them, ["name", "address"])) return null;
  if (!(them.name === null || isName(them.name)) || !(them.address === null || isAddress(them.address))) return null;
  if (!(v.postingId === null || isPostingId(v.postingId))) return null;
  if (!["stranger", "requested", "connected", "blocked"].includes(v.hello as string) || !isTime(v.lastAt) || !isTime(v.unread)) return null;
  return { id: v.id, them: { name: them.name, address: them.address }, postingId: v.postingId, hello: v.hello as HelloStatus, lastAt: v.lastAt, unread: v.unread };
};

export function parseConversationIndex(raw: unknown): Result<ConversationIndex, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "entries"]) || raw.v !== 1) return fail("damaged");
  const entries = listOf(raw.entries, MAX_CONVERSATIONS, line);
  if (!entries || !unique(entries.map((e) => e.id))) return fail("damaged");
  return ok({ v: 1, entries });
}

// ---- a page of older messages ---------------------------------------------------

export type MessagePage = { readonly v: 1; readonly conversationId: LocalId; readonly page: number; readonly messages: readonly StoredMessage[] };

export function parseMessagePage(raw: unknown): Result<MessagePage, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "conversationId", "page", "messages"]) || raw.v !== 1) return fail("damaged");
  if (!isLocalId(raw.conversationId) || !isTime(raw.page) || raw.page >= MAX_PAGES) return fail("damaged");
  const messages = listOf(raw.messages, PAGE_MESSAGES, (m) => {
    const r = parseStoredMessage(m);
    return r.ok ? r.value : null;
  });
  if (!messages || messages.length === 0 || !unique(messages.map((m) => m.message.id))) return fail("damaged");
  return ok({ v: 1, conversationId: raw.conversationId, page: raw.page, messages });
}

// ---- postings of mine --------------------------------------------------------------

export type MyPosting = {
  /** The local reference its applicant list is kept under. */
  readonly ref: LocalId;
  readonly postingId: PostingId;
  readonly title: string;
  readonly createdAt: number;
};
export type MyPostings = { readonly v: 1; readonly entries: readonly MyPosting[] };

export function parseMyPostings(raw: unknown): Result<MyPostings, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "entries"]) || raw.v !== 1) return fail("damaged");
  const entries = listOf(raw.entries, MAX_MY_POSTINGS, (p) =>
    isRecord(p) &&
    hasOnlyKeys(p, ["ref", "postingId", "title", "createdAt"]) &&
    isLocalId(p.ref) &&
    isPostingId(p.postingId) &&
    isText(p.title, { maxBytes: 120, required: true, multiline: false }) &&
    isTime(p.createdAt)
      ? { ref: p.ref, postingId: p.postingId, title: p.title, createdAt: p.createdAt }
      : null,
  );
  if (!entries || !unique(entries.map((e) => e.ref)) || !unique(entries.map((e) => e.postingId))) return fail("damaged");
  return ok({ v: 1, entries });
}

// ---- applications of mine ---------------------------------------------------------

export type MyApplication = { readonly postingId: PostingId; readonly conversationId: LocalId; readonly appliedAt: number };
export type MyApplications = {
  readonly v: 1;
  readonly entries: readonly MyApplication[];
  /** "I have applied" markers (`appliedMarker`), as base64url, one per posting applied to. */
  readonly markers: readonly string[];
};

export function parseMyApplications(raw: unknown): Result<MyApplications, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "entries", "markers"]) || raw.v !== 1) return fail("damaged");
  const entries = listOf(raw.entries, MAX_APPLICATIONS, (a) =>
    isRecord(a) && hasOnlyKeys(a, ["postingId", "conversationId", "appliedAt"]) && isPostingId(a.postingId) && isLocalId(a.conversationId) && isTime(a.appliedAt)
      ? { postingId: a.postingId, conversationId: a.conversationId, appliedAt: a.appliedAt }
      : null,
  );
  const markers = listOf(raw.markers, MAX_APPLICATIONS, (m) => (isB64(m, 32) ? m : null));
  if (!entries || !markers || !unique(entries.map((e) => e.postingId)) || !unique(markers)) return fail("damaged");
  return ok({ v: 1, entries, markers });
}

/** Whether a marker is already kept: the app's check before letting a person apply twice. */
export const hasApplied = (applications: MyApplications, marker: string): boolean => applications.markers.includes(marker);

// ---- drafts -----------------------------------------------------------------------

export const DRAFT_KINDS = ["posting", "listing", "request", "message", "application", "resume"] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];
export type DraftValue = string | number | boolean | null;
/** Unsent work, as the form held it. Not checked as the finished thing would be: a draft may be half done. */
export type Draft = { readonly id: LocalId; readonly kind: DraftKind; readonly updatedAt: number; readonly fields: Readonly<Record<string, DraftValue>> };
export type Drafts = { readonly v: 1; readonly entries: readonly Draft[] };

const FIELD_NAME = /^[a-zA-Z][a-zA-Z0-9_.]{0,63}$/;
const draftValue = (v: unknown): DraftValue | undefined => {
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string") return textProblems("x", "x", v, { maxBytes: MAX_DRAFT_VALUE_BYTES, required: false, multiline: true }).length === 0 ? v : undefined;
  return undefined;
};

export function parseDrafts(raw: unknown): Result<Drafts, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "entries"]) || raw.v !== 1) return fail("damaged");
  const entries = listOf(raw.entries, MAX_DRAFTS, (d) => {
    if (!isRecord(d) || !hasOnlyKeys(d, ["id", "kind", "updatedAt", "fields"]) || !isLocalId(d.id) || !isTime(d.updatedAt)) return null;
    if (!(DRAFT_KINDS as readonly unknown[]).includes(d.kind)) return null;
    const fields = mapOf(d.fields, 64, (k) => FIELD_NAME.test(k), (v) => {
      const value = draftValue(v);
      return value === undefined ? null : { value };
    });
    if (!fields) return null;
    const plain: Record<string, DraftValue> = {};
    for (const [k, { value }] of Object.entries(fields)) plain[k] = value;
    return { id: d.id, kind: d.kind as DraftKind, updatedAt: d.updatedAt, fields: plain };
  });
  if (!entries || !unique(entries.map((e) => e.id))) return fail("damaged");
  return ok({ v: 1, entries });
}

// ---- settings ----------------------------------------------------------------------

export type Settings = {
  readonly v: 1;
  /** Show what will be signed and ask once more before each wallet prompt. */
  readonly confirmBeforeSigning: boolean;
  /** Warn when a name looks like one this account already talks to. */
  readonly lookAlikeWarnings: boolean;
  /** The area a new posting, listing or request starts with. */
  readonly defaultArea: string;
};

export const DEFAULT_SETTINGS: Settings = { v: 1, confirmBeforeSigning: true, lookAlikeWarnings: true, defaultArea: "" };

export function parseSettings(raw: unknown): Result<Settings, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "confirmBeforeSigning", "lookAlikeWarnings", "defaultArea"]) || raw.v !== 1) return fail("damaged");
  if (typeof raw.confirmBeforeSigning !== "boolean" || typeof raw.lookAlikeWarnings !== "boolean" || !isText(raw.defaultArea, LINE_120)) return fail("damaged");
  return ok({ v: 1, confirmBeforeSigning: raw.confirmBeforeSigning, lookAlikeWarnings: raw.lookAlikeWarnings, defaultArea: raw.defaultArea });
}

// ---- the hide list ---------------------------------------------------------------------

export type Hidden = { readonly v: 1; readonly names: readonly Name[] };

export function parseHidden(raw: unknown): Result<Hidden, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "names"]) || raw.v !== 1) return fail("damaged");
  const names = listOf(raw.names, MAX_HIDDEN_NAMES, (n) => (isName(n) ? n : null));
  if (!names || !unique(names)) return fail("damaged");
  return ok({ v: 1, names });
}

export const isHidden = (hidden: Hidden, name: Name): boolean => hidden.names.includes(name);

// ---- the resume -------------------------------------------------------------------------

/**
 * The resume's commitment (resume_disclosure.ts) as kept: the reference of its
 * seed in `keys.factSeeds`, and the place of each fact. Null until the person
 * first shows facts, and made again whenever the facts change.
 */
export type StoredResumeCommitment = { readonly seed: LocalId; readonly places: readonly number[] };

/** Version 2 adds the commitment. Version 1 was the facts alone. */
export type StoredResume = Resume & { readonly v: 2; readonly commitment: StoredResumeCommitment | null };

export function parseStoredResume(raw: unknown): Result<StoredResume, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "facts", "commitment"]) || raw.v !== 2) return fail("damaged");
  const facts = listOf(raw.facts, MAX_RESUME_FACTS, (f) => {
    const r = parseResumeFact(f);
    return r.ok ? r.value : null;
  });
  // The same total an application checks, so a resume kept here can always be sent.
  if (!facts || factTextBytes(facts) > MAX_RESUME_TEXT_BYTES) return fail("damaged");
  const c = raw.commitment;
  if (c === null) return ok({ v: 2, facts, commitment: null });
  // An empty resume has no commitment: there is nothing to show.
  if (facts.length === 0 || !isRecord(c) || !hasOnlyKeys(c, ["seed", "places"]) || !isLocalId(c.seed) || !isPlaces(c.places, facts.length)) return fail("damaged");
  return ok({ v: 2, facts, commitment: { seed: c.seed, places: [...c.places] } });
}

/** Version 1 to 2: the same facts, no commitment yet (one is made when the person first shows facts). */
const resumeToV2 = (old: Record<string, unknown>) => ({ v: 2, facts: old.facts, commitment: null });

// ---- setup -----------------------------------------------------------------------------

/** The recovery step's answer: a recovery key made and saved, or skipped knowingly. */
export const RECOVERY_CHOICES = ["made", "skipped"] as const;
export type RecoveryChoice = (typeof RECOVERY_CHOICES)[number];

/** Where an account stands in its setup steps, beside its profile. The app moves it on. */
export type SetupRecord = {
  readonly v: 1;
  /** Whether a recovery key was made and saved, or skipped knowingly; null before the step. */
  readonly recovery: RecoveryChoice | null;
  /** The Shield account linked to this account, or null. A public address. */
  readonly wallet: string | null;
  /** The person chose to link Shield later, while the programs are not live. */
  readonly walletLater: boolean;
  /** The person chose to register a name later, while the programs are not live. */
  readonly nameLater: boolean;
};

/** A new account's setup record: nothing chosen, nothing linked. */
export const NEW_SETUP: SetupRecord = Object.freeze({ v: 1, recovery: null, wallet: null, walletLater: false, nameLater: false });

export function parseSetupRecord(raw: unknown): Result<SetupRecord, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "recovery", "wallet", "walletLater", "nameLater"]) || raw.v !== 1) return fail("damaged");
  if (!(raw.recovery === null || (RECOVERY_CHOICES as readonly unknown[]).includes(raw.recovery))) return fail("damaged");
  if (!(raw.wallet === null || isAddress(raw.wallet))) return fail("damaged");
  if (typeof raw.walletLater !== "boolean" || typeof raw.nameLater !== "boolean") return fail("damaged");
  return ok({ v: 1, recovery: raw.recovery as RecoveryChoice | null, wallet: raw.wallet, walletLater: raw.walletLater, nameLater: raw.nameLater });
}

// ---- credentials (the worker's) ------------------------------------------------------------

/** The most credentials and pending asks a worker keeps, together. */
export const MAX_HELD_CREDENTIALS = 40;

/** An ask sent, waiting for the business's credential: the secret behind its lock, never sent, and made for this ask alone. */
export type CredentialAsk = {
  readonly state: "asked";
  readonly ref: LocalId;
  readonly conversationId: LocalId;
  /** The `vouch_request` message's id. */
  readonly request: MessageId;
  readonly kind: CredentialKind;
  /** The business's account: the conversation's other side. */
  readonly issuer: string;
  /** This account's address when it asked. */
  readonly subject: string;
  /** base64url of the 32-byte secret. */
  readonly secret: string;
  readonly askedAt: number;
};

/** A credential the worker kept: its opening, and its id as decimal text. */
export type KeptCredential = {
  readonly state: "kept";
  readonly ref: LocalId;
  readonly conversationId: LocalId;
  readonly request: MessageId;
  readonly opening: CredentialOpening;
  readonly id: string;
  readonly keptAt: number;
};

export type HeldCredential = CredentialAsk | KeptCredential;
export type HeldCredentials = { readonly v: 1; readonly entries: readonly HeldCredential[] };

const heldCredential = (e: unknown): HeldCredential | null => {
  if (!isRecord(e)) return null;
  if (e.state === "asked") {
    if (!hasOnlyKeys(e, ["state", "ref", "conversationId", "request", "kind", "issuer", "subject", "secret", "askedAt"])) return null;
    if (!isLocalId(e.ref) || !isLocalId(e.conversationId) || !isMessageId(e.request) || !isCredentialKind(e.kind)) return null;
    if (!isAddress(e.issuer) || !isAddress(e.subject) || e.issuer === e.subject || !isB64(e.secret, SECRET_BYTES) || !isTime(e.askedAt)) return null;
    return { state: "asked", ref: e.ref, conversationId: e.conversationId, request: e.request, kind: e.kind, issuer: e.issuer, subject: e.subject, secret: e.secret, askedAt: e.askedAt };
  }
  if (e.state === "kept") {
    if (!hasOnlyKeys(e, ["state", "ref", "conversationId", "request", "opening", "id", "keptAt"])) return null;
    if (!isLocalId(e.ref) || !isLocalId(e.conversationId) || !isMessageId(e.request) || !isCredentialIdText(e.id) || !isTime(e.keptAt)) return null;
    const opened = parseCredentialOpening(e.opening);
    // The id kept must be the one the opening leads to.
    if (!opened.ok || opened.value.id !== parseCredentialIdText(e.id)) return null;
    return { state: "kept", ref: e.ref, conversationId: e.conversationId, request: e.request, opening: credentialOpening(opened.value), id: e.id, keptAt: e.keptAt };
  }
  return null;
};

export function parseHeldCredentials(raw: unknown): Result<HeldCredentials, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "entries"]) || raw.v !== 1) return fail("damaged");
  const entries = listOf(raw.entries, MAX_HELD_CREDENTIALS, heldCredential);
  if (!entries || !unique(entries.map((e) => e.ref))) return fail("damaged");
  const kept = entries.flatMap((e) => (e.state === "kept" ? [e] : []));
  if (!unique(kept.map((e) => `${e.opening.issuer}:${e.id}`))) return fail("damaged");
  // An ask is one message, answered by one credential at most, and it leaves the list when that
  // credential is kept: no two entries share a request. Its secret is made for it alone.
  if (!unique(entries.map((e) => e.request))) return fail("damaged");
  if (!unique(entries.flatMap((e) => (e.state === "asked" ? [e.secret] : [])))) return fail("damaged");
  return ok({ v: 1, entries });
}

/** Whether a worker may ask for one more credential: asks and kept credentials count together. */
export const canAskForCredential = (held: HeldCredentials): boolean => held.entries.length < MAX_HELD_CREDENTIALS;

// ---- vouched (the business's) ---------------------------------------------------------------

/** The most credentials a business keeps in its list. Past it the app refuses a new vouch until old entries are cleared (clearing touches nothing on chain). */
export const MAX_VOUCHED = 500;

/**
 * Where a vouch stands: written to the vault before Shield is asked ("saved"), seen on chain
 * ("issued"), the opening sent to the worker ("delivered"), and the worker's `credential_kept`
 * received ("kept"), when the seed is deleted from the entry. The app writes "delivered" before
 * it sends the opening, as it writes "saved" before Shield, so a `credential_kept` that arrives
 * always finds the entry delivered.
 */
export const VOUCH_STAGES = ["saved", "issued", "delivered", "kept"] as const;
export type VouchStage = (typeof VOUCH_STAGES)[number];

/** One credential this business issued, or is issuing. It never holds the worker's secret. */
export type VouchedEntry = {
  readonly ref: LocalId;
  readonly conversationId: LocalId;
  /** The `vouch_request` it answers. */
  readonly request: MessageId;
  readonly issuer: string;
  readonly issuerName: Name;
  /** The conversation's other account. */
  readonly subject: string;
  /** The lock the ask carried, base64url. */
  readonly lock: string;
  /** The holder commitment `subject` and `lock` make, base64url. */
  readonly holder: string;
  /** The facts' root, base64url. */
  readonly root: string;
  /** The id as decimal text. */
  readonly id: string;
  /** The 8 records, base64url: what the business said, kept to show it and to replace it. */
  readonly facts: readonly string[];
  /** base64url of the seed, until the worker says it kept the opening; then null. */
  readonly seed: string | null;
  readonly stage: VouchStage;
  readonly createdAt: number;
};
export type Vouched = { readonly v: 1; readonly entries: readonly VouchedEntry[] };

const vouchedEntry = (e: unknown): VouchedEntry | null => {
  if (!isRecord(e)) return null;
  const members = ["ref", "conversationId", "request", "issuer", "issuerName", "subject", "lock", "holder", "root", "id", "facts", "seed", "stage", "createdAt"];
  if (!hasOnlyKeys(e, members)) return null;
  if (!isLocalId(e.ref) || !isLocalId(e.conversationId) || !isMessageId(e.request) || !isTime(e.createdAt)) return null;
  if (!isAddress(e.issuer) || !isAddress(e.subject) || e.issuer === e.subject || !isName(e.issuerName)) return null;
  if (!isB64(e.lock, SECRET_BYTES) || !isB64(e.holder, SECRET_BYTES) || !isB64(e.root, SECRET_BYTES) || !isCredentialIdText(e.id)) return null;
  if (!(VOUCH_STAGES as readonly unknown[]).includes(e.stage)) return null;
  // The seed is deleted when, and only when, the worker kept the opening.
  if (e.stage === "kept" ? e.seed !== null : !isB64(e.seed, SECRET_BYTES)) return null;
  const records = recordsFromText(e.facts);
  if (records === null) return null;
  const holder = fromBase64Url(e.holder) as Uint8Array;
  const root = fromBase64Url(e.root) as Uint8Array;
  // The holder commitment kept is the one this entry's subject and lock make: it names that account.
  const made = holderFromLock(e.subject, fromBase64Url(e.lock) as Uint8Array);
  if (!made.ok || !equalBytes(made.value, holder)) return null;
  // The id kept is the one the issuer, the holder commitment and the root lead to.
  const id = credentialId(e.issuer, holder, root);
  if (!id.ok || id.value !== parseCredentialIdText(e.id)) return null;
  // The records must be a credential's and, while the seed is kept, lead to the root.
  if (!credentialFactsOf(records.decoded).ok) return null;
  if (e.seed !== null && !equalBytes(commitFacts(records.decoded, fromBase64Url(e.seed) as Uint8Array).root, root)) return null;
  return {
    ref: e.ref,
    conversationId: e.conversationId,
    request: e.request,
    issuer: e.issuer,
    issuerName: e.issuerName,
    subject: e.subject,
    lock: e.lock,
    holder: e.holder,
    root: e.root,
    id: e.id,
    facts: [...(e.facts as string[])],
    seed: e.seed as string | null,
    stage: e.stage as VouchStage,
    createdAt: e.createdAt,
  };
};

export function parseVouched(raw: unknown): Result<Vouched, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "entries"]) || raw.v !== 1) return fail("damaged");
  const entries = listOf(raw.entries, MAX_VOUCHED, vouchedEntry);
  if (!entries || !unique(entries.map((e) => e.ref)) || !unique(entries.map((e) => `${e.issuer}:${e.id}`))) return fail("damaged");
  return ok({ v: 1, entries });
}

/** Whether the business may vouch once more. */
export const canVouch = (vouched: Vouched): boolean => vouched.entries.length < MAX_VOUCHED;

/**
 * The list after the worker's `credential_kept` for `id` arrives from `subject`: that entry, and
 * only that one, loses its seed and is marked kept. It must be on chain, "issued" or "delivered".
 * "Issued" counts because a device restored from a saved-account file made before the delivery
 * holds the entry at that stage while another device delivered it: the worker's word is what tells
 * this device the opening arrived. The id is public from the moment the issue lands, so a worker
 * could send the message before any opening was sent; that worker then never gets one, which only
 * the worker's own app could cause and only the worker loses. An entry still "saved" (not seen on
 * chain), an id this list does not hold for that subject, or one already kept, changes nothing.
 * This removes the seed from `vouched` only; the sent `credential` message never held it in the
 * conversation when it was recorded with `recordCredentialSent`.
 */
export function vouchedAfterKept(vouched: Vouched, subject: string, id: string): Vouched {
  return {
    v: 1,
    entries: vouched.entries.map((e) => (e.id === id && e.subject === subject && (e.stage === "issued" || e.stage === "delivered") ? { ...e, seed: null, stage: "kept" as const } : e)),
  };
}

// ---- names and routing ---------------------------------------------------------------------

export const conversationCollection = (id: LocalId): string => `conversation.${id}`;
export const conversationPageCollection = (id: LocalId, page: number): string => `conversation.${id}.${page}`;
export const applicantsCollection = (postingRef: LocalId): string => `applicants.${postingRef}`;

export type CollectionValue =
  | { readonly kind: "profile"; readonly value: Profile }
  | { readonly kind: "keys"; readonly value: Keys }
  | { readonly kind: "conversations"; readonly value: ConversationIndex }
  | { readonly kind: "conversation"; readonly value: Conversation }
  | { readonly kind: "conversation_page"; readonly value: MessagePage }
  | { readonly kind: "postings"; readonly value: MyPostings }
  | { readonly kind: "applicants"; readonly value: ApplicantList }
  | { readonly kind: "applications"; readonly value: MyApplications }
  | { readonly kind: "drafts"; readonly value: Drafts }
  | { readonly kind: "settings"; readonly value: Settings }
  | { readonly kind: "hidden"; readonly value: Hidden }
  | { readonly kind: "resume"; readonly value: StoredResume }
  | { readonly kind: "setup"; readonly value: SetupRecord }
  | { readonly kind: "jobs"; readonly value: Jobs }
  | { readonly kind: "reviews"; readonly value: Reviews }
  | { readonly kind: "credentials"; readonly value: HeldCredentials }
  | { readonly kind: "vouched"; readonly value: Vouched }
  | { readonly kind: "opportunities"; readonly value: Opportunities };

/** The schema of every collection, at its current version. */
export const SCHEMAS = {
  profile: firstVersion(parseProfile),
  keys: firstVersion(parseKeys),
  conversations: firstVersion(parseConversationIndex),
  conversation: firstVersion(parseConversation),
  conversation_page: firstVersion(parseMessagePage),
  postings: firstVersion(parseMyPostings),
  applicants: firstVersion(parseApplicantList),
  applications: firstVersion(parseMyApplications),
  drafts: firstVersion(parseDrafts),
  settings: firstVersion(parseSettings),
  hidden: firstVersion(parseHidden),
  resume: { version: 2, parse: parseStoredResume, migrations: { 1: resumeToV2 } } as Schema<StoredResume>,
  setup: firstVersion(parseSetupRecord),
  // Version 2 is the hand-off's; version 1 was never written on a real build and is not migrated (review_vault.ts).
  jobs: { version: JOBS_VERSION, parse: parseJobs, migrations: {} } as Schema<Jobs>,
  reviews: firstVersion(parseReviews),
  credentials: firstVersion(parseHeldCredentials),
  vouched: firstVersion(parseVouched),
  opportunities: firstVersion(parseOpportunities),
} as const satisfies Record<CollectionValue["kind"], Schema<unknown>>;

/** The collections every account may have one of, by these names. */
export const FIXED_COLLECTIONS = ["profile", "keys", "conversations", "postings", "applications", "drafts", "settings", "hidden", "resume", "setup", "jobs", "reviews", "credentials", "vouched", "opportunities"] as const;
const FIXED = FIXED_COLLECTIONS;

/** The pages of older messages the vault has room for, across every conversation. */
export const MAX_TOTAL_PAGES = VAULT_COLLECTION_LIMIT - FIXED.length - MAX_CONVERSATIONS - MAX_MY_POSTINGS;
const CONVERSATION = /^conversation\.([0-9a-f]{32})$/;
const PAGE = /^conversation\.([0-9a-f]{32})\.(0|[1-9][0-9]?)$/;
const APPLICANTS = /^applicants\.([0-9a-f]{32})$/;

/** Which collection a name is, or null for a name this app does not use. */
export function collectionKind(name: string): CollectionValue["kind"] | null {
  if ((FIXED as readonly string[]).includes(name)) return name as CollectionValue["kind"];
  if (CONVERSATION.test(name)) return "conversation";
  const page = PAGE.exec(name);
  if (page && Number(page[2]) < MAX_PAGES) return "conversation_page";
  if (APPLICANTS.test(name)) return "applicants";
  return null;
}

/**
 * A collection read back from the vault under its name. Besides the schema's
 * own check, the value must belong under that name: a conversation under its
 * own id, a page under its conversation and number, an applicant list under
 * no other name. Never throws.
 */
export function readCollection(name: string, raw: unknown): Read<CollectionValue> {
  const kind = typeof name === "string" ? collectionKind(name) : null;
  if (!kind) return { ok: false, reason: "unknown_name" };
  const read = readWith(SCHEMAS[kind] as Schema<CollectionValue["value"]>, raw);
  if (!read.ok) return read;
  const value = read.value;
  if (kind === "conversation" && name !== conversationCollection((value as Conversation).id)) return { ok: false, reason: "damaged" };
  if (kind === "conversation_page") {
    const p = value as MessagePage;
    if (name !== conversationPageCollection(p.conversationId, p.page)) return { ok: false, reason: "damaged" };
  }
  return { ok: true, value: { kind, value } as CollectionValue, migrated: read.migrated };
}
