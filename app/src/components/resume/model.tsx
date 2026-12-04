"use client";

// What the resume pages read and do, as one value in React context. The live provider builds it
// from the open account's vault; the sample fixture (sample.tsx, imported only by pages a
// screenshot run adds, never by a route of the app) keeps a made-up resume in memory. The pages
// never know which.

import type { Role } from "@kalux/vault";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useState } from "react";
import { type Edit, type EditOutcome, type Kept, editResume, loadResume } from "../../resume/service";
import { useAccount } from "../app/session";

export type ResumeModel = {
  /** True only in the sample fixture: every page then carries the Sample label. */
  readonly sample: boolean;
  /** The open account's role, or null while it opens. Only a worker keeps a resume. */
  readonly role: Role | null;
  /** The resume as kept, or null while it is read or when it could not be. */
  readonly kept: Kept | null;
  /** Why the resume could not be read, or null. */
  readonly problem: "damaged" | null;
  /** One change, made from the list the page shows. On a refusal the page reads the resume again. */
  edit(edit: Edit): Promise<EditOutcome | { ok: false; reason: "unexpected" }>;
};

const Context = createContext<ResumeModel | null>(null);

export const ResumeModelProvider = Context.Provider;

/** The model, or null where there is none (a page rendered on its own). */
export const useResumeModel = (): ResumeModel | null => useContext(Context);

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

/** The live model: the open account's vault. Nothing here reaches the network. */
export function LiveResume({ children }: { children: ReactNode }) {
  const { session } = useAccount();
  const [kept, setKept] = useState<Kept | null>(null);
  const [problem, setProblem] = useState<"damaged" | null>(null);

  const reload = useCallback(async () => {
    if (!session) return;
    try {
      const read = await loadResume(session);
      setKept(read.ok ? read.kept : null);
      setProblem(read.ok ? null : read.reason);
    } catch {
      setKept(null);
      setProblem("damaged");
    }
  }, [session]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const edit = useCallback(
    async (change: Edit) => {
      if (!session || !kept) return { ok: false as const, reason: "unexpected" as const };
      try {
        const out = await editResume({ session, random: randomBytes }, kept.facts, change);
        if (out.ok) setKept(out.kept);
        else await reload();
        return out;
      } catch {
        await reload();
        return { ok: false as const, reason: "unexpected" as const };
      }
    },
    [session, kept, reload],
  );

  const model: ResumeModel = { sample: false, role: session?.role ?? null, kept, problem, edit };
  return <ResumeModelProvider value={model}>{children}</ResumeModelProvider>;
}
