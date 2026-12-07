"use client";

// What the application pages read and do, as one value in React context. The live provider builds
// it from the open account, the explorer and Shield; the sample fixture (sample.tsx, imported only
// by pages added for screenshots, never by a route of the app) builds it from scripted data. The
// pages never know which.

import { LETTERS_PROGRAM, readPosting } from "@kalux/chain";
import type { LocalId } from "@kalux/core";
import { type UseWriteStage, useShield, useWrite } from "@kalux/wallet";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  type ApplicationChoice,
  type ApplyDeps,
  type Delivery,
  type Known,
  type PageData,
  type PostingToApply,
  type ReceiveReport,
  apply,
  deliverApplication,
  giveUpApplication,
  loadPageData,
  newKnown,
  receiveApplications,
  toApply,
} from "../../apply/service";
import { type AttachRefusal, type CredentialPick, checkAttached, knownNamesIn, presentationsFor } from "../../apply/credentials";
import { type ReaderOutcome, monthOf } from "../../credentials/reader";
import type { JsonObject } from "@kalux/crypto";
import { holdLock } from "../../locks/hold";
import type { Me } from "../../messages/incoming";
import { chainLookup } from "../../messages/names_lookup";
import { type EditOutcome, editResume } from "../../resume/service";
import { lettersPort } from "../../messages/wallet_port";
import { useAccount } from "../app/session";
import { programOpen, walletFor } from "../messages/model";

export type ReceiveState = { readonly busy: boolean; readonly report: ReceiveReport | null; readonly failed: boolean };

/** How an action ended. `shown`: the outcome is already on the page, as the application's own state. */
/** The bound presentations of picked credentials, made from the vault, or why not. */
export type Presented = { readonly ok: true; readonly credentials: readonly JsonObject[] } | { readonly ok: false; readonly reason: AttachRefusal | "not_ready" | "unexpected" };

export type ApplyResult = { readonly ok: true } | { readonly ok: false; readonly reason: string; readonly shown?: boolean };

export type ApplyModel = {
  /** True only in the sample fixture: every page then carries the Sample label. */
  readonly sample: boolean;
  /** This account: its linked address, registered name and kind. Null while it opens. */
  readonly me: Me | null;
  readonly data: PageData | null;
  readonly problem: string | null;
  readonly lettersOpen: boolean;
  /** Shield is connected, to the account linked to this one. */
  readonly connected: boolean;
  /** Shield is connected to another account than the one linked to this one: nothing is sent or read. */
  readonly otherWallet: boolean;
  /** Where the send in progress is, from the wallet's write path. */
  readonly stage: UseWriteStage;
  readonly received: ReceiveState;
  apply(posting: PostingToApply, choice: ApplicationChoice): Promise<ApplyResult>;
  retry(conversationId: LocalId): Promise<ApplyResult>;
  giveUp(conversationId: LocalId): Promise<ApplyResult>;
  checkApplications(): Promise<void>;
  /** Gives the resume its root if it has none yet (before facts are first shown), kept in the vault. */
  prepareResume(): Promise<ResumeResult>;
  /** A new root over the same facts: what is attached after it cannot be matched to what went before. */
  newRoot(): Promise<ResumeResult>;
  /** The bound presentations of the picked credentials, as the application would carry them. Nothing is written or sent. */
  present(picks: readonly CredentialPick[]): Promise<Presented>;
  /** The reader's check of each credential, against `sender` as the account that sends them (the hello's sender, or this account in a preview). */
  checkCredentials(credentials: readonly JsonObject[], sender: string | null): Promise<ReaderOutcome[]>;
  /**
   * Checks already made, by conversation, for a page rendered without a browser (the tests and the
   * sample): the received list shows these at once instead of checking again.
   */
  readonly checked?: Readonly<Record<string, readonly ReaderOutcome[]>>;
};

/** How a change to the resume's root ended. */
export type ResumeResult = EditOutcome | { readonly ok: false; readonly reason: "unexpected" | "not_ready" };

const Context = createContext<ApplyModel | null>(null);

export const ApplyModelProvider = Context.Provider;

/** The model, or null where there is none (a visitor's page, or a page rendered on its own). */
export const useApplyModel = (): ApplyModel | null => useContext(Context);

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

const fromDelivery = (d: Delivery): ApplyResult =>
  !d.ok ? d : d.outcome.kind === "on_chain" ? { ok: true } : { ok: false, reason: d.outcome.kind === "not_sent" ? d.outcome.problem : "uncertain", shown: true };

/** The live model: the open account's vault, chain's bindings and the wallet's one write path. */
export function LiveApply({ children }: { children: ReactNode }) {
  const account = useAccount();
  const shield = useShield();
  const write = useWrite();
  const { session, state, chain } = account;
  const [data, setData] = useState<PageData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [received, setReceived] = useState<ReceiveState>({ busy: false, report: null, failed: false });
  const known = useRef<Known>(newKnown());
  const checkedOnce = useRef(false);

  const lettersOpen = programOpen(chain, LETTERS_PROGRAM);
  const wallet = walletFor(shield.state, state?.setup.wallet ?? null);
  const connected = wallet === "connected";

  const me: Me | null = useMemo(() => {
    const address = state?.setup.wallet ?? null;
    const name = state?.profile.name ?? null;
    return address && name && state ? { address, name, kind: state.profile.accountKind } : null;
  }, [state]);

  const { send: writeSend } = write;
  const { readRecords } = shield;
  const deps: ApplyDeps | null = useMemo(() => {
    if (!session || !me) return null;
    return {
      session,
      me,
      letters: lettersPort({ write: (r) => writeSend(r), records: () => readRecords(LETTERS_PROGRAM) }),
      lookup: chainLookup(chain),
      now: () => Date.now(),
      random: randomBytes,
      lock: holdLock(session),
      recheck: async (poster, postingId) => {
        const read = await readPosting(chain, poster, postingId);
        if (!read.ok) return null;
        return read.value === null ? "removed" : toApply(read.value);
      },
    };
  }, [session, me, chain, writeSend, readRecords]);

  const reload = useCallback(async () => {
    if (!session) return;
    try {
      const read = await loadPageData(session);
      if (read.ok) {
        setData(read.data);
        setProblem(null);
      } else setProblem(read.reason);
    } catch {
      setProblem("unreadable");
    }
  }, [session]);

  // Read again whenever a send moves: the application is kept from its first stage.
  useEffect(() => {
    void reload();
  }, [reload, write.stage]);

  const checkApplications = useCallback(async () => {
    if (!deps || deps.me.kind !== "business" || !lettersOpen || !connected) return;
    setReceived((c) => ({ ...c, busy: true, failed: false }));
    try {
      const done = await receiveApplications(deps, known.current);
      setReceived({ busy: false, report: done.ok ? done.report : null, failed: !done.ok });
    } catch {
      setReceived({ busy: false, report: null, failed: true });
    }
    await reload();
  }, [deps, lettersOpen, connected, reload]);

  useEffect(() => {
    if (checkedOnce.current || !deps || deps.me.kind !== "business" || !lettersOpen || !connected) return;
    checkedOnce.current = true;
    void checkApplications();
  }, [deps, lettersOpen, connected, checkApplications]);

  const guarded = useCallback(
    async (run: (d: ApplyDeps) => Promise<ApplyResult>): Promise<ApplyResult> => {
      if (!deps) return { ok: false, reason: "not_ready" };
      try {
        return await run(deps);
      } catch {
        return { ok: false, reason: "unexpected" };
      } finally {
        await reload();
      }
    },
    [deps, reload],
  );

  const sending = useCallback(
    (run: (d: ApplyDeps) => Promise<Delivery>) =>
      guarded(async (d) => {
        // Nothing is sealed or kept while the program is absent or Shield is not the linked account.
        if (!lettersOpen || !connected) return { ok: false, reason: "closed" };
        return fromDelivery(await run(d));
      }),
    [guarded, lettersOpen, connected],
  );

  const rootEdit = useCallback(
    async (kind: "prepare" | "new_root"): Promise<ResumeResult> => {
      if (!session || !data) return { ok: false, reason: "not_ready" };
      try {
        return await editResume({ session, random: randomBytes }, data.resume.facts, { kind });
      } catch {
        return { ok: false, reason: "unexpected" };
      } finally {
        await reload();
      }
    },
    [session, data, reload],
  );

  const present = useCallback(
    async (picks: readonly CredentialPick[]): Promise<Presented> => {
      if (!session) return { ok: false, reason: "not_ready" };
      try {
        return await presentationsFor({ session }, picks);
      } catch {
        return { ok: false, reason: "unexpected" };
      }
    },
    [session],
  );

  const book = data?.book ?? null;
  const checkCredentials = useCallback(
    (credentials: readonly JsonObject[], sender: string | null) => checkAttached(chain, credentials, sender, { today: monthOf(Date.now()), known: book ? knownNamesIn(book) : [] }),
    [chain, book],
  );

  const model: ApplyModel = {
    sample: false,
    me,
    data,
    problem,
    lettersOpen,
    connected,
    otherWallet: wallet === "other",
    stage: write.stage,
    received,
    apply: (posting, choice) => sending((d) => apply(d, posting, choice)),
    retry: (id) => sending((d) => deliverApplication(d, id)),
    giveUp: (id) => guarded((d) => giveUpApplication(d, id)),
    checkApplications,
    prepareResume: () => rootEdit("prepare"),
    newRoot: () => rootEdit("new_root"),
    present,
    checkCredentials,
  };

  return <ApplyModelProvider value={model}>{children}</ApplyModelProvider>;
}
