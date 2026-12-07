// The worker's own credentials (work-history.md, section 4.5, "Worker: holding", slice C5): the
// list on "Your credentials", and what "Show" hands a reader.
//
// `readHeld` reads the vault's `credentials` collection: each kept credential with its status read
// from the chain (`readCredential`: active, replaced or withdrawn, the heights, and whether the
// issuing account still holds its name), each pending ask, and each `credential` message that
// arrived in one of the ask's conversations and is not kept: ready to keep, waiting for the
// business's transaction, or set aside with its reason. Nothing is written. A worker who does not
// keep a credential that arrived sets it aside by leaving it: nothing is kept and nothing is sent,
// and the business keeps its seed (`credential_kept` never goes).
//
// `showHeld` makes a presentation of chosen fields of one kept credential (core's
// `presentCredential`), bound to this account or not, from the opening in the vault. It writes
// nothing and sends nothing either: the page gives the text to copy or save, and runs the reader's
// check on that very text (`reader.ts`).

import { CREDENTIALS_PROGRAM, type ChainContext, isAddress, programTable, readCredential } from "@kalux/chain";
import {
  type CredentialFacts,
  type CredentialKind,
  type CredentialPresentation,
  type LocalId,
  type PresentRefusal,
  parseCredentialIdText,
  parseCredentialOpening,
  presentCredential,
  presentationText,
} from "@kalux/core";
import { loadBook } from "../messages/service";
import { type Arrival, type CredentialsDeps, arrivals, loadStore } from "./service";

/** What the chain says of a kept credential now. */
export type HeldStatus =
  | {
      readonly state: "active" | "replaced" | "withdrawn";
      readonly issuedAt: number;
      /** The height of the replace or withdraw; the issue's while active. */
      readonly changedAt: number;
      /** Whether the issuing account holds the name it issued under, now. */
      readonly name: "held" | "not_held" | "unchecked";
    }
  /** No entry under { issuer, id }: this can only be a credential the chain no longer agrees with. */
  | { readonly state: "missing" }
  /** The read failed. */
  | { readonly state: "unreadable" }
  /** The credentials program is not in this network's table. */
  | { readonly state: "not_live" };

export type HeldRow = {
  readonly ref: LocalId;
  readonly conversationId: LocalId;
  /** The id as decimal text. */
  readonly id: string;
  readonly kind: CredentialKind;
  readonly issuer: string;
  readonly issuerName: string;
  readonly facts: CredentialFacts;
  readonly keptAt: number;
  readonly status: HeldStatus;
};

export type AskRow = { readonly ref: LocalId; readonly conversationId: LocalId; readonly kind: CredentialKind; readonly askedAt: number };

export type ArrivedRow = Arrival & {
  readonly conversationId: LocalId;
  /**
   * The account the conversation is with, when it is an Aleo address: the account that sent it.
   * A page names the sender by the name it gives only for an arrival that checks ("ready" or
   * "waiting"), beside this account; every other arrival is shown by this account alone.
   */
  readonly them: string | null;
};

export type Held = {
  readonly ok: true;
  readonly kept: readonly HeldRow[];
  readonly asks: readonly AskRow[];
  /** Credentials that arrived and are not kept: ready, waiting, or set aside. */
  readonly arrived: readonly ArrivedRow[];
};

const live = (chain: ChainContext): boolean => (chain.table ?? programTable(chain.explorer.network))[CREDENTIALS_PROGRAM].present;

async function statusOf(chain: ChainContext, issuer: string, id: bigint): Promise<HeldStatus> {
  if (!live(chain)) return { state: "not_live" };
  if (!isAddress(issuer)) return { state: "unreadable" };
  const r = await readCredential(chain, issuer, id);
  if (!r.ok) return r.reason === "not_deployed" ? { state: "not_live" } : { state: "unreadable" };
  if (r.value === null) return { state: "missing" };
  return { state: r.value.status, issuedAt: r.value.issuedAt, changedAt: r.value.changedAt, name: r.value.issuerName };
}

/** Every credential this account kept, with its status on chain; every pending ask; every credential that arrived and is not kept. */
export async function readHeld(deps: CredentialsDeps): Promise<Held | { ok: false; reason: string }> {
  const store = await loadStore(deps);
  if (store === null) return { ok: false, reason: "damaged" };
  const kept: HeldRow[] = [];
  const asks: AskRow[] = [];
  for (const e of store.held.entries) {
    if (e.state === "asked") {
      asks.push({ ref: e.ref, conversationId: e.conversationId, kind: e.kind, askedAt: e.askedAt });
      continue;
    }
    const o = parseCredentialOpening(e.opening);
    const id = parseCredentialIdText(e.id);
    // The vault's own check refuses a kept entry whose opening does not lead to its id; this is that check again.
    if (!o.ok || id === null || o.value.id !== id) return { ok: false, reason: "damaged" };
    kept.push({
      ref: e.ref,
      conversationId: e.conversationId,
      id: e.id,
      kind: o.value.facts.kind,
      issuer: o.value.issuer,
      issuerName: o.value.issuerName,
      facts: o.value.facts,
      keptAt: e.keptAt,
      status: await statusOf(deps.chain, o.value.issuer, id),
    });
  }
  const arrived: ArrivedRow[] = [];
  const book = await loadBook(deps.messages.session);
  for (const conversationId of new Set(store.held.entries.map((e) => e.conversationId))) {
    const r = await arrivals(deps, conversationId);
    // A conversation since deleted from this account holds nothing more to keep.
    if (!r.ok) continue;
    const address = book.ok ? (book.book.conversations.get(conversationId)?.them.address ?? null) : null;
    const them = address !== null && isAddress(address) ? address : null;
    for (const a of r.arrivals) if (a.state !== "kept") arrived.push({ ...a, conversationId, them });
  }
  // Newest first.
  kept.sort((a, b) => b.keptAt - a.keptAt);
  asks.sort((a, b) => b.askedAt - a.askedAt);
  return { ok: true, kept, asks, arrived };
}

export type ShowRefusal = PresentRefusal | "no_credential" | "damaged";

export type Shown = { readonly ok: true; readonly presentation: CredentialPresentation; readonly text: string } | { readonly ok: false; readonly reason: ShowRefusal };

/** The kept credential `ref`, opened, for the Show page's picker. Null when there is none. */
export async function heldCredential(deps: Pick<CredentialsDeps, "session">, ref: string): Promise<{ ok: true; row: Omit<HeldRow, "status"> } | { ok: false; reason: "no_credential" | "damaged" }> {
  const store = await loadStore(deps);
  if (store === null) return { ok: false, reason: "damaged" };
  const e = store.held.entries.find((x) => x.ref === ref);
  if (!e || e.state !== "kept") return { ok: false, reason: "no_credential" };
  const o = parseCredentialOpening(e.opening);
  if (!o.ok) return { ok: false, reason: "damaged" };
  return {
    ok: true,
    row: { ref: e.ref, conversationId: e.conversationId, id: e.id, kind: o.value.facts.kind, issuer: o.value.issuer, issuerName: o.value.issuerName, facts: o.value.facts, keptAt: e.keptAt },
  };
}

/**
 * The presentation of the fields at `chosen` (places 1 to the kind's last; place 0, the kind and
 * the expiry, always goes) of the kept credential `ref`. `bind` names this account in it, with the
 * ask's secret, so a reader can tell whose it is; unbound, it names nobody.
 */
export async function showHeld(deps: Pick<CredentialsDeps, "session">, ref: string, chosen: readonly number[], bind: boolean): Promise<Shown> {
  const store = await loadStore(deps);
  if (store === null) return { ok: false, reason: "damaged" };
  const e = store.held.entries.find((x) => x.ref === ref);
  if (!e || e.state !== "kept") return { ok: false, reason: "no_credential" };
  const o = parseCredentialOpening(e.opening);
  if (!o.ok) return { ok: false, reason: "damaged" };
  try {
    const p = presentCredential(o.value, chosen, bind === true);
    if (!p.ok) return p;
    return { ok: true, presentation: p.value, text: presentationText(p.value) };
  } finally {
    o.value.seed.fill(0);
    o.value.secret.fill(0);
  }
}

/** The names of the accounts this account has conversations with: the reader's check warns of an issuer name near one of them. */
export async function knownNames(deps: Pick<CredentialsDeps, "messages">): Promise<string[]> {
  const book = await loadBook(deps.messages.session);
  if (!book.ok) return [];
  const names = new Set<string>();
  for (const c of book.book.conversations.values()) if (c.them.name) names.add(c.them.name);
  return [...names];
}
