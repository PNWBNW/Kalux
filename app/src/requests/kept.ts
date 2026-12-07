// What this app keeps about requests, in a vault collection of its own ("requests"), sealed like
// every other (rule K-07):
//
//   - mine: the customer's requests on the board. Each holds the request's secret (31 bytes; its
//     SHA3-256 is the request's id, and only the secret can close it) and its answer key's private
//     halves (the P-256 scalar and the ML-KEM seed), written before Shield is asked to post it, so
//     a lock, a reload or a second tab never loses them. Also the packed body and the answer key as
//     sent, so a retry sends the same request, never a second one with a second secret.
//   - answered: the business's answers, by request id. The sealed reply is kept only until it is on
//     chain (a retry sends the same bytes); then it is dropped. Nothing that opens a reply is kept:
//     the pair key is wiped when the answer is sealed.
//   - private: the customer's private requests, each with the businesses it went to and how far
//     each got through the messages flow.

import { FIELDS_OF_WORK, type FieldOfWork, type LocalId, type Name, isLocalId, isName } from "@kalux/core";
import { fromBase64Url } from "@kalux/crypto";
import type { OutboxProblem } from "../messages/outbox";

export const REQUESTS_COLLECTION = "requests";
export const MAX_MINE = 100;
export const MAX_ANSWERED = 2_000;
export const MAX_PRIVATE = 100;
export const MAX_PRIVATE_TO = 10;

/** Where a write is: sealed and kept, handed to Shield, failed, or on chain. */
export type WriteState = "waiting" | "asking" | "failed" | "on_chain";

export type MyRequest = {
  /** The request's id, in decimal: SHA3-256 of the secret, as chain's `requestId` makes it. */
  readonly id: string;
  /** base64url of the 31-byte secret. */
  readonly secret: string;
  /** The answer key's halves: its P-256 public key and scalar, and the ML-KEM seed (base64url). */
  readonly keyPublic: string;
  readonly keyScalar: string;
  readonly kemSeed: string;
  /** base64url of the answer key as posted (crypto's hybrid offer). */
  readonly answerKey: string;
  /** base64url of the packed body as posted. */
  readonly body: string;
  readonly fieldOfWork: Exclude<FieldOfWork, "none">;
  readonly title: string;
  readonly area: string;
  readonly description: string;
  readonly days: number;
  readonly post: WriteState;
  readonly postProblem: OutboxProblem | null;
  /** Set once a post may have reached the chain; while set, the request is never forgotten here. */
  readonly mayHaveLanded: boolean;
  /** Closing: null until asked. */
  readonly close: WriteState | null;
  readonly closeProblem: OutboxProblem | null;
  readonly at: number;
};

export type Answered = {
  readonly request: string;
  readonly title: string;
  readonly state: WriteState;
  readonly problem: OutboxProblem | null;
  /** base64url of the sealed reply, until it is on chain. */
  readonly sealed: string | null;
  readonly mayHaveLanded: boolean;
  readonly at: number;
};

/** One business a private request goes to. */
export type PrivateTo = {
  readonly name: Name;
  readonly conversationId: LocalId | null;
  /**
   * "start": the conversation is made, nothing sent; "hello": the hello is on chain, and the request
   * waits for the business to answer it; "sent": the request is on chain in the conversation;
   * "failed": the last send did not land (problem says why); "refused": it could not start (problem).
   */
  readonly state: "start" | "hello" | "sent" | "failed" | "refused";
  readonly problem: string | null;
};

export type PrivateRequest = {
  readonly id: string;
  readonly fieldOfWork: Exclude<FieldOfWork, "none">;
  readonly title: string;
  readonly area: string;
  readonly description: string;
  readonly to: readonly PrivateTo[];
  readonly at: number;
};

export type Kept = { readonly v: 1; readonly mine: readonly MyRequest[]; readonly answered: readonly Answered[]; readonly private: readonly PrivateRequest[] };

export const EMPTY_KEPT: Kept = { v: 1, mine: [], answered: [], private: [] };

const STATES: readonly WriteState[] = ["waiting", "asking", "failed", "on_chain"];
const PROBLEMS: readonly OutboxProblem[] = ["declined", "not_allowed", "refused", "rejected", "wallet_failed", "uncertain"];
const TO_STATES: readonly PrivateTo["state"][] = ["start", "hello", "sent", "failed", "refused"];
/** A request id as kept: the same text canonicalRequestId (service.ts) takes, at most 80 digits. */
const DECIMAL = /^(0|[1-9][0-9]{0,79})$/;
const isRecordOf = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keysAre = (r: Record<string, unknown>, keys: string) => Object.keys(r).sort().join(",") === keys;
const isB64 = (v: unknown, length?: number): v is string => {
  const b = fromBase64Url(v);
  return b !== null && b.length > 0 && (length === undefined || b.length === length);
};
const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && new TextEncoder().encode(v).length <= max;
const isField = (v: unknown): v is Exclude<FieldOfWork, "none"> => FIELDS_OF_WORK.isKey(v) && v !== "none";
const isProblem = (v: unknown) => v === null || PROBLEMS.includes(v as OutboxProblem);
const isState = (v: unknown): v is WriteState => STATES.includes(v as WriteState);

function isMine(r: unknown): r is MyRequest {
  if (!isRecordOf(r) || !keysAre(r, "answerKey,area,at,body,close,closeProblem,days,description,fieldOfWork,id,kemSeed,keyPublic,keyScalar,mayHaveLanded,post,postProblem,secret,title")) return false;
  return (
    typeof r.id === "string" &&
    DECIMAL.test(r.id) &&
    isB64(r.secret, 31) &&
    isB64(r.keyPublic, 33) &&
    isB64(r.keyScalar, 32) &&
    isB64(r.kemSeed, 64) &&
    isB64(r.answerKey) &&
    isB64(r.body) &&
    isField(r.fieldOfWork) &&
    isText(r.title, 120) &&
    isText(r.area, 120) &&
    isText(r.description, 1_500) &&
    isWhole(r.days) &&
    r.days >= 1 &&
    r.days <= 30 &&
    isState(r.post) &&
    isProblem(r.postProblem) &&
    typeof r.mayHaveLanded === "boolean" &&
    (r.close === null || isState(r.close)) &&
    isProblem(r.closeProblem) &&
    isWhole(r.at)
  );
}

function isAnswered(r: unknown): r is Answered {
  if (!isRecordOf(r) || !keysAre(r, "at,mayHaveLanded,problem,request,sealed,state,title")) return false;
  return typeof r.request === "string" && DECIMAL.test(r.request) && isText(r.title, 120) && isState(r.state) && isProblem(r.problem) && (r.sealed === null || isB64(r.sealed)) && typeof r.mayHaveLanded === "boolean" && isWhole(r.at);
}

function isTo(r: unknown): r is PrivateTo {
  if (!isRecordOf(r) || !keysAre(r, "conversationId,name,problem,state")) return false;
  return isName(r.name) && (r.conversationId === null || isLocalId(r.conversationId)) && TO_STATES.includes(r.state as PrivateTo["state"]) && (r.problem === null || (typeof r.problem === "string" && r.problem.length <= 40));
}

function isPrivate(r: unknown): r is PrivateRequest {
  if (!isRecordOf(r) || !keysAre(r, "area,at,description,fieldOfWork,id,title,to")) return false;
  return isB64(r.id, 16) && isField(r.fieldOfWork) && isText(r.title, 120) && isText(r.area, 120) && isText(r.description, 1_500) && Array.isArray(r.to) && r.to.length >= 1 && r.to.length <= MAX_PRIVATE_TO && r.to.every(isTo) && isWhole(r.at);
}

/** The collection as read from the vault: EMPTY_KEPT when there is none, null when it is damaged. */
export function parseKept(raw: unknown): Kept | null {
  if (raw === undefined) return EMPTY_KEPT;
  if (!isRecordOf(raw) || !keysAre(raw, "answered,mine,private,v") || raw.v !== 1) return null;
  const { mine, answered } = raw;
  const priv = raw.private;
  if (!Array.isArray(mine) || mine.length > MAX_MINE || !mine.every(isMine)) return null;
  if (!Array.isArray(answered) || answered.length > MAX_ANSWERED || !answered.every(isAnswered)) return null;
  if (!Array.isArray(priv) || priv.length > MAX_PRIVATE || !priv.every(isPrivate)) return null;
  if (new Set(mine.map((m) => m.id)).size !== mine.length || new Set(answered.map((a) => a.request)).size !== answered.length) return null;
  return { v: 1, mine, answered, private: priv };
}

export const withMine = (k: Kept, m: MyRequest): Kept => ({ ...k, mine: [...k.mine.filter((x) => x.id !== m.id), m] });
export const withoutMine = (k: Kept, id: string): Kept => ({ ...k, mine: k.mine.filter((x) => x.id !== id) });
export const withAnswered = (k: Kept, a: Answered): Kept => ({ ...k, answered: [...k.answered.filter((x) => x.request !== a.request), a] });
export const withoutAnswered = (k: Kept, request: string): Kept => ({ ...k, answered: k.answered.filter((x) => x.request !== request) });
export const withPrivate = (k: Kept, p: PrivateRequest): Kept => ({ ...k, private: [...k.private.filter((x) => x.id !== p.id), p] });
