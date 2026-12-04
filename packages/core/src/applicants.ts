// ---------------------------------------------------------------------------
// A business's list of who applied to one of its postings, and the rule that
// keeps one application from becoming two conversations.
//
// Every application carries the applicant's one-time public key (the
// application exchange in @kalux/crypto). A record on chain can be read and
// handed in again, so the same application can arrive twice. The rule: an
// application whose one-time key is already on the list is a duplicate of
// the conversation it started, never a new one.
//
// A second application from the same name with a new one-time key is a
// different case: the same person applying again. It is reported as a
// repeat, with the earlier conversation, for the app to show beside it. The
// name in an application is what the applicant wrote; whether the account
// that sent it holds that name is for the chain package to check.
//
// `admitAndStart` is the one call the app makes for an application it has
// just opened: it asks the list, makes the conversation and adds the
// applicant together, so the rule cannot be skipped.
// ---------------------------------------------------------------------------

import { PUBLIC_KEY_BYTES, fromBase64Url, isPublicKey, toBase64Url } from "@kalux/crypto";
import { type ApplicationStart, type Conversation, type StartFromApplicationRefusal, startFromApplication } from "./conversation";
import { type LocalId, type PostingId, isLocalId, isPostingId } from "./ids";
import { type Name, isName } from "./names";
import { type Result, fail, hasOnlyKeys, isRecord, ok } from "./result";

/** The most applicants kept for one posting. */
export const MAX_APPLICANTS = 1_000;

export type Applicant = {
  /** The application's one-time public key, unpadded base64url of its 33 bytes. */
  readonly oneTimeKey: string;
  readonly conversationId: LocalId;
  readonly name: Name;
};

export type ApplicantList = { readonly v: 1; readonly postingId: PostingId; readonly applicants: readonly Applicant[] };

export type Admission =
  | { readonly kind: "new" }
  | { readonly kind: "duplicate"; readonly conversationId: LocalId }
  | { readonly kind: "repeat"; readonly conversationId: LocalId }
  | { readonly kind: "full" }
  | { readonly kind: "bad_key" };

export const emptyApplicantList = (postingId: PostingId): ApplicantList => ({ v: 1, postingId, applicants: [] });

/** The text form of a one-time key, or null when the bytes are not a public key. */
export function oneTimeKeyText(key: Uint8Array): string | null {
  return isPublicKey(key) ? toBase64Url(key) : null;
}

const isKeyText = (v: unknown): v is string => {
  const bytes = fromBase64Url(v);
  return bytes !== null && bytes.length === PUBLIC_KEY_BYTES && isPublicKey(bytes);
};

/** What to do with an application `openApplication` just opened. Asks; changes nothing. */
export function admitApplication(list: ApplicantList, oneTimeKey: Uint8Array, name: Name): Admission {
  const key = oneTimeKeyText(oneTimeKey);
  if (key === null) return { kind: "bad_key" };
  const same = list.applicants.find((a) => a.oneTimeKey === key);
  if (same) return { kind: "duplicate", conversationId: same.conversationId };
  const earlier = list.applicants.find((a) => a.name === name);
  if (earlier) return { kind: "repeat", conversationId: earlier.conversationId };
  if (list.applicants.length >= MAX_APPLICANTS) return { kind: "full" };
  return { kind: "new" };
}

/** Adds an applicant, once `admitApplication` said "new" or "repeat" and the conversation was made. */
export function addApplicant(list: ApplicantList, applicant: Applicant): Result<ApplicantList, "duplicate" | "full" | "bad_value"> {
  if (!isKeyText(applicant.oneTimeKey) || !isLocalId(applicant.conversationId) || !isName(applicant.name)) return fail("bad_value");
  if (list.applicants.some((a) => a.oneTimeKey === applicant.oneTimeKey || a.conversationId === applicant.conversationId)) return fail("duplicate");
  if (list.applicants.length >= MAX_APPLICANTS) return fail("full");
  return ok({ ...list, applicants: [...list.applicants, { ...applicant }] });
}

/** An applicant list read back from the vault. */
export function parseApplicantList(raw: unknown): Result<ApplicantList, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "postingId", "applicants"]) || raw.v !== 1 || !isPostingId(raw.postingId)) return fail("damaged");
  if (!Array.isArray(raw.applicants) || raw.applicants.length > MAX_APPLICANTS) return fail("damaged");
  let list = emptyApplicantList(raw.postingId);
  for (let i = 0; i < raw.applicants.length; i++) {
    const a: unknown = raw.applicants[i];
    if (!isRecord(a) || !hasOnlyKeys(a, ["oneTimeKey", "conversationId", "name"])) return fail("damaged");
    const added = addApplicant(list, a as unknown as Applicant);
    if (!added.ok) return fail("damaged");
    list = added.value;
  }
  return ok(list);
}

export type AdmitRefusal =
  | { readonly kind: "duplicate"; readonly conversationId: LocalId }
  | { readonly kind: "full" }
  | { readonly kind: "bad_key" }
  /** The list is for another posting than the one the application was opened under. */
  | { readonly kind: "wrong_list" }
  /** The application itself was refused (`startFromApplication` says why). */
  | { readonly kind: "refused"; readonly reason: StartFromApplicationRefusal };

export type Admitted = {
  readonly list: ApplicantList;
  readonly conversation: Conversation;
  /** The earlier conversation with the same name, when this is the same person applying again. */
  readonly repeatOf: LocalId | null;
};

/**
 * The business's side, for an application `openApplication` just opened
 * under the posting `start.openedFor`: refuses one already on the list
 * (answering with its conversation), makes the conversation, and gives back
 * the list with the applicant added. Changes nothing it is given.
 */
export function admitAndStart(
  list: ApplicantList,
  opened: { readonly application: unknown; readonly oneTimePublicKey: Uint8Array },
  start: Omit<ApplicationStart, "application">,
): Result<Admitted, AdmitRefusal> {
  if (list.postingId !== start.openedFor) return fail({ kind: "wrong_list" });
  const started = startFromApplication({ ...start, application: opened.application });
  if (!started.ok) return fail({ kind: "refused", reason: started.reason });
  const conversation = started.value;
  const name = conversation.them.name as Name;
  const admission = admitApplication(list, opened.oneTimePublicKey, name);
  if (admission.kind === "duplicate" || admission.kind === "full" || admission.kind === "bad_key") return fail(admission);
  const added = addApplicant(list, { oneTimeKey: oneTimeKeyText(opened.oneTimePublicKey) as string, conversationId: conversation.id, name });
  // The admission above found no such key and room on the list, so only a conversation id already in use fails here.
  if (!added.ok) return fail(added.reason === "full" ? { kind: "full" } : { kind: "refused", reason: "bad_value" });
  return ok({ list: added.value, conversation, repeatOf: admission.kind === "repeat" ? admission.conversationId : null });
}
