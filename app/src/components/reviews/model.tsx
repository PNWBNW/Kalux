"use client";

// What the job offer pages read and do, as one value in React context. The live provider builds it
// from the open account, the explorer and Shield; the sample fixture (sample.tsx, imported only by
// pages added for screenshots, never by a route of the app) builds it from fixed data. The pages
// never know which.

import { LETTERS_PROGRAM, REVIEWS_PROGRAM, readAccountKind } from "@kalux/chain";
import { type AccountKind, type Conversation, type LocalId, type Name, type TermsKind, theirHello } from "@kalux/core";
import { type UseWriteStage, useShield, useWrite } from "@kalux/wallet";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { holdLock } from "../../locks/hold";
import type { Me, Remembered } from "../../messages/incoming";
import { chainLookup } from "../../messages/names_lookup";
import { type Deps as MessagesDeps, loadBook } from "../../messages/service";
import { lettersPort } from "../../messages/wallet_port";
import { type ExportDone, type ExportTarget, type HeldHandoff, type MadeExport, exportHandoff } from "../../reviews/export";
import { type ExtendDone, extendOffer, giveUpExtend, retryExtend } from "../../reviews/extend";
import { reviewsPort } from "../../reviews/port";
import {
  type AcceptDone,
  type FoundOffer,
  type ListedPartner,
  type LooseWords,
  type OfferDone,
  type OffersMe,
  type SendDeps,
  type Store,
  acceptOffer,
  checkOffersSent,
  findOffers,
  giveUpAccept,
  giveUpOffer,
  loadStore,
  offersOpen,
  readOfferPartners,
  retryOffer,
  sendOffer,
} from "../../reviews/service";
import { type TermsDraft, termsBytesOf } from "../../reviews/terms_form";
import { useAccount } from "../app/session";
import { walletFor } from "../messages/model";
import { OFFERS, outcomeLine } from "./copy";

/** How an action ended, with the words the page shows for it. */
export type ActResult = { readonly ok: boolean; readonly line: string };

export type FoundState = {
  readonly busy: boolean;
  readonly offers: readonly FoundOffer[] | null;
  readonly ignored: number;
  readonly line: string | null;
  /** Words of offers whose offer has not arrived (HANDOFF.md, part 5). */
  readonly words?: readonly LooseWords[];
};

/**
 * What the offer form reads when it opens (HANDOFF.md, parts 2 and 9): the partner list, read on
 * chain for every id in core's table whatever is picked, and the other side's kind of account (the
 * one their hello carried, or read on chain when the conversation holds none). `partners` is null
 * until read, or when it could not be; `line` then says why.
 */
export type OfferFormState = {
  readonly reading: boolean;
  readonly partners: readonly ListedPartner[] | null;
  readonly theirKind: AccountKind | null;
  readonly line: string | null;
};

export const EMPTY_FORM_STATE: OfferFormState = { reading: false, partners: null, theirKind: null, line: null };

/** What the form gives to send: the kind, the terms without their salt (drawn when sent), the days and the partner id. */
export type OfferRequest = { readonly kind: TermsKind; readonly draft: TermsDraft; readonly days: number; readonly partner: number };

/**
 * How an export ended, as the page draws it (HANDOFF.md, part 7): the file and the code, to show
 * once and keep only in the open panel; the hand-offs to choose from when the offer was accepted
 * twice; or the words for why nothing was made.
 */
export type ExportShown =
  | MadeExport
  | { readonly ok: false; readonly choices: readonly HeldHandoff[]; readonly line: null }
  | { readonly ok: false; readonly choices: null; readonly line: string };

/** The words for an export's end. */
export function exportShown(done: ExportDone): ExportShown {
  if (done.ok) return done;
  if (done.reason === "accepted_twice") return { ok: false, choices: done.choices, line: null };
  return { ok: false, choices: null, line: OFFERS.export.refusal[done.reason] };
}

/** A conversation of this account, as the job offers page lists it: its id, the name it is with (shown through the chain-name check) and the account. */
export type Party = { readonly name: Name | null; readonly account: string | null; readonly id: LocalId };

export type OffersModel = {
  /** True only in the sample fixture: every part then carries the Sample label. */
  readonly sample: boolean;
  /** The reviews and names programs are in this network's table. */
  readonly live: boolean;
  readonly kind: AccountKind | null;
  /** This account's Aleo address (the linked wallet's), or null before it is read. */
  readonly address: string | null;
  /** Shield is connected, to the account linked to this one. */
  readonly connected: boolean;
  readonly otherWallet: boolean;
  readonly stage: UseWriteStage;
  readonly store: Store | null;
  readonly problem: string | null;
  /** The height last read, for the days left; null before it is read. */
  readonly height: number | null;
  readonly found: FoundState;
  readonly checking: boolean;
  /** The offers the last check found on chain twice (two unspent copies). */
  readonly twice: readonly LocalId[];
  readonly parties: readonly Party[];
  readonly form: OfferFormState;
  /** Reads what the offer form needs, each time it opens. */
  prepare(conversation: Conversation): Promise<void>;
  /** The message then the offer: two approvals in Shield (more for a long letter's pages). */
  send(conversationId: LocalId, request: OfferRequest): Promise<ActResult>;
  retry(ref: LocalId): Promise<ActResult>;
  giveUp(ref: LocalId): Promise<ActResult>;
  checkSent(): Promise<ActResult>;
  find(): Promise<void>;
  /** Accepts an open offer. `onward` is the account that takes the hand-off: null for this account. */
  accept(offerId: string, onward: string | null): Promise<ActResult>;
  giveUpAccept(offerId: string): Promise<ActResult>;
  /** Moves a sent offer's deadline later, `days` from now: one approval. */
  extend(ref: LocalId, days: number): Promise<ActResult>;
  retryExtend(ref: LocalId): Promise<ActResult>;
  giveUpExtend(ref: LocalId): Promise<ActResult>;
  /**
   * "Export for the partner app": reads this account's records through Shield and seals the
   * terms for the hand-off record (`chosen` names one when the offer was accepted twice). Nothing
   * is signed and nothing is kept: the result lives only in the panel that asked.
   */
  exportHandoff(target: ExportTarget, chosen?: string): Promise<ExportShown>;
};

const Context = createContext<OffersModel | null>(null);

export const OffersModelProvider = Context.Provider;

/** The model above, or null when there is none (a conversation drawn outside the offer pages). */
export function useOffersIfAny(): OffersModel | null {
  return useContext(Context);
}

export function useOffers(): OffersModel {
  const value = useContext(Context);
  if (!value) throw new Error("useOffers needs an offers provider above it");
  return value;
}

export const EMPTY_FOUND: FoundState = { busy: false, offers: null, ignored: 0, line: null };

/** The words for how sending an offer ended: when the words did not go, the line says nothing of the offer was sent. */
export function offerLine(done: OfferDone): ActResult {
  if (!done.ok) return { ok: false, line: OFFERS.refusal[done.reason] };
  const o = done.outcome;
  if (o.kind === "on_chain") return { ok: true, line: OFFERS.outcome.sentOffer };
  const why = o.kind === "not_sent" ? outcomeLine(o.problem, "offer") : OFFERS.outcome.uncertain;
  return { ok: false, line: done.stage === "message" ? `${OFFERS.outcome.wordsFirst} ${why}` : why };
}

/** The words for how an acceptance ended: a refusal on chain, or one made before signing for a passed deadline, says not to start work. */
export function acceptLine(done: AcceptDone): ActResult {
  if (!done.ok) return { ok: false, line: OFFERS.refusal[done.reason] };
  const o = done.outcome;
  if (o.kind === "on_chain") return { ok: true, line: OFFERS.outcome.accepted };
  return { ok: false, line: o.kind === "not_sent" ? outcomeLine(o.problem, "accept") : OFFERS.outcome.uncertain };
}

/** The words for how an extension ended. */
export function extendLine(done: ExtendDone): ActResult {
  if (!done.ok) return { ok: false, line: OFFERS.extend.refusal[done.reason] };
  const o = done.outcome;
  if (o.kind === "on_chain") return { ok: true, line: OFFERS.extend.done };
  return { ok: false, line: o.kind === "not_sent" ? outcomeLine(o.problem, "offer") : OFFERS.outcome.uncertain };
}

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

/** The live model: the open account's vault, chain's bindings and the wallet's one write path. */
export function LiveOffers({ children }: { children: ReactNode }) {
  const account = useAccount();
  const shield = useShield();
  const write = useWrite();
  const { session, state, chain } = account;
  const [store, setStore] = useState<Store | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [found, setFound] = useState<FoundState>(EMPTY_FOUND);
  const [checking, setChecking] = useState(false);
  const [twice, setTwice] = useState<readonly LocalId[]>([]);
  const [parties, setParties] = useState<readonly Party[]>([]);
  const [form, setForm] = useState<OfferFormState>(EMPTY_FORM_STATE);
  const refused = useRef(new Set<string>());
  const remembered = useRef<Remembered>(new Map());

  const live = offersOpen(chain);
  const wallet = walletFor(shield.state, state?.setup.wallet ?? null);
  const connected = wallet === "connected";

  const me: OffersMe | null = useMemo(() => {
    const address = state?.setup.wallet ?? null;
    return address && state ? { address, name: state.profile.name ?? null, kind: state.profile.accountKind } : null;
  }, [state]);

  const { send: writeSend } = write;
  const { readRecords } = shield;
  const deps: SendDeps | null = useMemo(() => {
    // The messages flow needs this account's name; an account with none has no conversation to offer in.
    if (!session || !me || me.name === null) return null;
    const lettersMe: Me = { address: me.address, name: me.name, kind: me.kind };
    const messages: MessagesDeps = {
      session,
      me: lettersMe,
      letters: lettersPort({ write: (r) => writeSend(r), records: () => readRecords(LETTERS_PROGRAM) }),
      lookup: chainLookup(chain),
      now: () => Date.now(),
      random: randomBytes,
      refused: refused.current,
      remembered: remembered.current,
      lock: holdLock(session),
    };
    return {
      session,
      chain,
      me,
      port: reviewsPort({ write: (r) => writeSend(r), records: () => readRecords(REVIEWS_PROGRAM) }),
      now: () => Date.now(),
      random: randomBytes,
      lock: holdLock(session),
      messages,
    };
  }, [session, me, chain, writeSend, readRecords]);

  const reload = useCallback(async () => {
    if (!session) return;
    try {
      const s = await loadStore(session);
      setStore(s);
      setProblem(s ? null : "damaged");
      const b = await loadBook(session);
      if (b.ok) setParties([...b.book.conversations.values()].map((c) => ({ name: c.them.name, account: c.them.address, id: c.id })));
    } catch {
      setProblem("damaged");
    }
  }, [session]);

  const readHeight = useCallback(async () => {
    if (!live) return;
    try {
      const h = await chain.explorer.latestHeight();
      if (h.ok) setHeight(h.value);
    } catch {
      // the days left are left out
    }
  }, [chain, live]);

  const first = useRef(false);
  useEffect(() => {
    if (first.current || !session) return;
    first.current = true;
    void reload();
    void readHeight();
  }, [session, reload, readHeight]);

  useEffect(() => {
    void reload();
  }, [reload, write.stage]);

  const guarded = useCallback(
    async (run: (d: SendDeps) => Promise<ActResult>): Promise<ActResult> => {
      if (!deps) return { ok: false, line: OFFERS.refusal.damaged };
      // Nothing is made or kept while the programs are absent or Shield is not the linked account.
      if (!live) return { ok: false, line: OFFERS.notLiveSend };
      if (!connected) return { ok: false, line: OFFERS.wallet.none };
      try {
        return await run(deps);
      } catch {
        return { ok: false, line: OFFERS.refusal.bad_input };
      } finally {
        await reload();
      }
    },
    [deps, live, connected, reload],
  );

  const find = useCallback(async () => {
    if (!deps || !live || !connected) return;
    setFound((f) => ({ ...f, busy: true, line: null }));
    try {
      const r = await findOffers(deps);
      if (r.ok && r.height !== null) setHeight(r.height);
      setFound(r.ok ? { busy: false, offers: r.offers, ignored: r.ignored, line: null, words: r.words } : { busy: false, offers: null, ignored: 0, line: OFFERS.refusal[r.reason] });
    } catch {
      setFound({ busy: false, offers: null, ignored: 0, line: OFFERS.refusal.chain_unreadable });
    } finally {
      await reload();
    }
  }, [deps, live, connected, reload]);

  const prepare = useCallback(
    async (c: Conversation) => {
      const kept = theirHello(c)?.body.accountKind ?? null;
      // On the real build the programs are absent: nothing is read, and the form says sending opens when they are live.
      if (!live) {
        setForm({ reading: false, partners: null, theirKind: kept, line: OFFERS.form.partnersNotLive });
        return;
      }
      setForm((f) => ({ ...f, reading: true, line: null }));
      try {
        const [partners, kind] = await Promise.all([
          readOfferPartners(chain),
          kept !== null || c.them.address === null ? Promise.resolve(null) : readAccountKind(chain, c.them.address, { fresh: true }),
        ]);
        const theirKind = kept ?? (kind !== null && kind.ok ? kind.value : null);
        setForm({ reading: false, partners: partners.ok ? partners.partners : null, theirKind, line: partners.ok ? null : OFFERS.form.partnersUnread });
      } catch {
        setForm({ reading: false, partners: null, theirKind: kept, line: OFFERS.form.partnersUnread });
      }
    },
    [chain, live],
  );

  const exportOne = useCallback(
    async (target: ExportTarget, chosen?: string): Promise<ExportShown> => {
      if (!deps) return { ok: false, choices: null, line: OFFERS.export.refusal.damaged };
      if (!live) return { ok: false, choices: null, line: OFFERS.export.refusal.not_live };
      if (!connected) return { ok: false, choices: null, line: OFFERS.export.wallet };
      try {
        return exportShown(await exportHandoff(deps, target, chosen));
      } catch {
        return { ok: false, choices: null, line: OFFERS.export.refusal.records_unreadable };
      }
    },
    [deps, live, connected],
  );

  const model: OffersModel = {
    sample: false,
    live,
    kind: me?.kind ?? null,
    address: me?.address ?? null,
    connected,
    otherWallet: wallet === "other",
    stage: write.stage,
    store,
    problem,
    height,
    found,
    checking,
    twice,
    parties,
    form,
    prepare,
    send: (conversationId, request) =>
      guarded(async (d) => {
        // A new salt for each offer, drawn here; the terms bytes are what is hashed and sealed.
        const terms = termsBytesOf(request.draft, randomBytes);
        if (!terms) return { ok: false, line: OFFERS.refusal.bad_input };
        return offerLine(await sendOffer(d, conversationId, { days: request.days, kind: request.kind, terms, partner: request.partner }));
      }),
    retry: (ref) => guarded(async (d) => offerLine(await retryOffer(d, ref))),
    giveUp: (ref) =>
      guarded(async (d) => {
        const r = await giveUpOffer(d, ref);
        return r.ok ? { ok: true, line: r.result === "landed" ? OFFERS.outcome.sentOffer : OFFERS.sent.states.given_up } : { ok: false, line: OFFERS.refusal[r.reason] };
      }),
    checkSent: () =>
      guarded(async (d) => {
        setChecking(true);
        try {
          const r = await checkOffersSent(d);
          if (r.ok) setTwice(r.twice);
          return r.ok ? { ok: true, line: OFFERS.sent.checked(r.accepted) } : { ok: false, line: OFFERS.refusal[r.reason] };
        } finally {
          setChecking(false);
        }
      }),
    find,
    accept: async (offerId, onward) => {
      const r = await guarded(async (d) => acceptLine(await acceptOffer(d, offerId, onward)));
      await find();
      return r;
    },
    giveUpAccept: (offerId) =>
      guarded(async (d) => {
        const r = await giveUpAccept(d, offerId);
        return r.ok ? { ok: true, line: r.result === "landed" ? OFFERS.outcome.accepted : OFFERS.accept.givenUp } : { ok: false, line: OFFERS.refusal[r.reason] };
      }),
    extend: (ref, days) => guarded(async (d) => extendLine(await extendOffer(d, ref, days))),
    retryExtend: (ref) => guarded(async (d) => extendLine(await retryExtend(d, ref))),
    giveUpExtend: (ref) =>
      guarded(async (d) => {
        const r = await giveUpExtend(d, ref);
        return r.ok ? { ok: true, line: OFFERS.extend.givenUp } : { ok: false, line: OFFERS.extend.refusal[r.reason] };
      }),
    exportHandoff: exportOne,
  };
  return <OffersModelProvider value={model}>{children}</OffersModelProvider>;
}
