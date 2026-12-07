"use client";

// What a page draws for a business mark, once read: the label "Domain checked: <domain>" (core's
// words) and its panel, "could not check", the profile's line for a name the admin kept, or
// nothing. Loaded only by MarkPanel, and only when this build can read marks. (Chain's mark rule
// and core's suffix list come through the shared package indexes, so the bundler puts them in the
// page's own chunk all the same: see marks/README.md, Loading.)

import { ChevronDown, CircleHelp, Globe } from "lucide-react";
import { MARK_ADMIN_KEPT, MARK_CHECKS, MARK_COULD_NOT_CHECK, MARK_DOES_NOT_MEAN, MARK_LINE_GONE, MARK_RUN_SECOND, markCheckCommands, markToken } from "@kalux/core";
import type { ChainContext } from "@kalux/chain";
import { checkChainName, shownName } from "../../account/chain_names";
import { type AdminKept, type MarkView, readAdminKept, readMarkView } from "../../marks/standing";
import { SampleTag } from "../ui/Tag";
import { MARKS } from "./copy";

/**
 * Where a label sits:
 *   card     on a card in a list: the label alone (the card is a link; nothing inside it opens)
 *   full     on a page about one business: the label opens its panel
 *   profile  on a profile: as full, and, when no mark shows, the line for a name the admin kept (D14)
 */
export type MarkVariant = "card" | "full" | "profile";

export type MarkState = { readonly view: MarkView; readonly adminKept: AdminKept | null };

/** A name the page does not show as a name: no mark, no line, nothing read for it. */
const HIDDEN: MarkState = { view: { kind: "none" }, adminKept: null };

/**
 * Everything a label needs, read for one name and the account a page shows beside it. A name the
 * page shows as the account in its place (one of the app's words, or a name kept for a business or
 * a look-alike of one, not held by the account the admin kept it for) gets nothing: a label never
 * sits beside a name the page refuses to show (chain_names.ts, the same check the page makes).
 */
export async function readMarkState(chain: ChainContext, name: string, account: string, variant: MarkVariant, signal?: AbortSignal): Promise<MarkState | "aborted"> {
  const options = signal ? { signal } : {};
  const trust = await checkChainName(chain, name, account, options);
  if (signal?.aborted) return "aborted";
  if (trust === "refused") return HIDDEN;
  const view = await readMarkView(chain, name, account, options);
  if (view === "aborted") return "aborted";
  if (variant !== "profile" || (view.kind !== "none" && view.kind !== "not_live")) return { view, adminKept: null };
  const kept = await readAdminKept(chain, name, account, options);
  return kept === "aborted" ? "aborted" : { view, adminKept: kept };
}

export function CouldNotCheck({ className = "" }: { className?: string }) {
  return (
    <p data-mark="failed" className={`mt-1 flex items-start gap-1.5 text-step--1 text-muted ${className}`}>
      <CircleHelp aria-hidden="true" size={14} strokeWidth={1.75} className="mt-1 shrink-0" />
      <span>{MARK_COULD_NOT_CHECK}</span>
    </p>
  );
}

/** The label itself: words, never a bare mark. */
function Label({ line, sample }: { line: string; sample: boolean }) {
  return (
    <span className="inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-sm border border-teal px-2 text-step--1 font-medium text-teal">
      <Globe aria-hidden="true" size={14} strokeWidth={1.75} className="shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{line}</span>
      {sample ? <SampleTag label={MARKS.sample} className="ml-1 shrink-0" /> : null}
    </span>
  );
}

function Command({ term, text }: { term: string; text: string }) {
  return (
    <div className="mt-3">
      <p>{term}</p>
      <pre className="mt-1 rounded-sm bg-sunk p-3 font-mono text-step--1 whitespace-pre-wrap break-all">
        <code>{text}</code>
      </pre>
    </div>
  );
}

/** The panel: each check as its sentence, who marked it and when, what it does not mean, and how to check it yourself. */
function Panel({ view, name, account }: { view: Extract<MarkView, { kind: "shown" }>; name: string; account: string }) {
  const { mark, domain, sentences } = view.mark;
  const commands = domain === null ? null : markCheckCommands(domain);
  // Only the commands for what the marker checked: a file-only mark's DNS record never held the line.
  const file = (mark.checks & MARK_CHECKS.DOMAIN_FILE) !== 0;
  const dns = (mark.checks & MARK_CHECKS.DOMAIN_DNS) !== 0;
  // The token names the business's name: written out only when this app shows that name.
  const token = shownName(name, account).kind === "name" ? markToken(view.network, name, account) : null;
  return (
    <div className="mt-2 max-w-2xl rounded-md border border-line bg-surface p-5 text-step--1 text-text">
      <p className="font-semibold">{MARKS.checked}</p>
      <ul className="mt-2 grid list-disc gap-1 pl-5">
        {sentences.map((s) => (
          <li key={s} className="[overflow-wrap:anywhere]">
            {s}
          </li>
        ))}
      </ul>
      <p className="mt-3 [overflow-wrap:anywhere]">{MARKS.who(mark.by)}</p>
      <p className="mt-1">{MARKS.heights(mark.markedAt, mark.acceptedAt, mark.expiresAt)}</p>
      {view.endIgnored ? <p className="mt-1 [overflow-wrap:anywhere]">{MARKS.endIgnored(view.endIgnored.by, view.endIgnored.at, view.endIgnored.voidFrom)}</p> : null}
      {view.network === "testnet" ? <p className="mt-1">{MARKS.testnet}</p> : null}
      <p className="mt-4 font-semibold">{MARKS.notMeans}</p>
      <p className="mt-1">{MARK_DOES_NOT_MEAN}</p>
      <p className="mt-4 font-semibold">{MARKS.yourself}</p>
      {commands === null || (!file && !dns) ? (
        <p className="mt-1">{MARKS.noDomain}</p>
      ) : (
        <>
          {token !== null && token.ok ? (
            <>
              <p className="mt-1">{MARKS.yourselfLine(file, dns)}</p>
              <pre className="mt-1 rounded-sm bg-sunk p-3 font-mono text-step--1 whitespace-pre-wrap break-all">
                <code>{token.value}</code>
              </pre>
            </>
          ) : (
            <p className="mt-1">{MARKS.yourselfLineNoName(file, dns)}</p>
          )}
          {file ? (
            <>
              <Command term={MARKS.fileFirst} text={commands.file} />
              <Command term={MARKS.fileWww} text={commands.fileWww} />
              <p className="mt-1 text-muted">{MARK_RUN_SECOND}</p>
            </>
          ) : null}
          {dns ? <Command term={MARKS.dns} text={commands.dns} /> : null}
          <p className="mt-3">{MARK_LINE_GONE}</p>
        </>
      )}
    </div>
  );
}

/** What a page draws for a mark it read. */
export function MarkBody({ state, name, account, variant, sample }: { state: MarkState; name: string; account: string; variant: MarkVariant; sample: boolean }) {
  const { view } = state;
  if (view.kind === "failed") return <CouldNotCheck />;
  if (view.kind !== "shown") {
    if (variant === "profile" && state.adminKept === "kept") return <p data-mark="admin-kept" className="mt-2 text-step--1 text-muted">{MARK_ADMIN_KEPT}</p>;
    return null;
  }
  const { label } = view.mark;
  if (variant === "card") {
    return (
      <span data-mark="shown" className="mt-2 flex">
        <Label line={label.line} sample={sample} />
      </span>
    );
  }
  return (
    <details data-mark="shown" className="group mt-2">
      <summary className="inline-flex min-h-11 max-w-full cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid [&::-webkit-details-marker]:hidden">
        {/* The label and its chevron stay on one line; the second line may wrap below them. */}
        <span className="inline-flex min-w-0 max-w-full items-center gap-2">
          <Label line={label.line} sample={sample} />
          <ChevronDown aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0 text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" />
        </span>
        {label.second ? <span className="text-step--1 text-muted">{label.second}</span> : null}
        <span className="sr-only">{MARKS.open}</span>
      </summary>
      <Panel view={view} name={name} account={account} />
    </details>
  );
}
