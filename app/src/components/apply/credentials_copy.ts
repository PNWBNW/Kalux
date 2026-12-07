// The words for credentials attached to an application (slice C6): picking them on the Apply
// panel, what each takes of the one signed record, what to leave off when the application does not
// fit, the business's own check run on them before sending, and the credentials a business reads on
// an application it received. Plain and direct, no dashes for pauses, nothing from fishing. A
// credential is its issuer's word that it vouched, never proof that the words are true (rule K-04),
// and the reader's report says so under every one.

import { MAX_APPLICATION_CREDENTIALS } from "@kalux/core";
import type { AttachRefusal } from "../../apply/credentials";

const n = (x: number) => x.toLocaleString("en-US");
const credentials = (count: number) => (count === 1 ? "1 credential" : `${n(count)} credentials`);

export const APPLY_CREDENTIALS = {
  // ---- The applicant ----
  legend: "Credentials to attach",
  hint: (most: number) =>
    `Up to ${n(most)} credentials you keep, each with the fields you pick. Its kind and its expiry always go. Only what you pick goes, inside the sealed application.`,
  bound:
    "Every credential in an application is bound: it names this account, so the business can tell it was issued to the account that sends the application. The business sets apart one that names another account, or none. The business can keep what you send and show it to others, and it names your account wherever it goes.",
  none: "No credential is kept in this account yet. When a business vouches for you, keep it on Your credentials to attach it here.",
  damaged: "Your credentials did not read, so none can be attached. Nothing was changed.",
  toCredentials: "Go to your credentials",
  from: "From",
  attach: "Attach this credential",
  attachHint: "Bound to this account.",
  full: (most: number) => `${n(most)} are attached, the most one application carries. Leave one off to attach this one.`,
  fieldsLegend: "Fields to show",
  fieldsHint: "The business sees only the fields you tick. A summary is left off unless you tick it: it is the longest field.",
  emptyValue: "Left empty by the business",
  noFields: "Tick at least one field, or leave this credential off.",
  takes: (bytes: number) => `Takes ${n(bytes)} bytes of the record.`,
  making: "Making the credentials to attach",
  count: (count: number, most: number) => `${credentials(count)} attached of at most ${n(most)}.`,
  roomLine: (bytes: number) => `The credentials attached take ${n(bytes)} bytes of the record.`,
  ceiling: (most: number) =>
    `${n(most)} is only the most one application carries. What really limits them is the one signed record: each credential takes about 1,000 bytes with one short field, and up to about 4,200 with every field at its longest, so four short ones fit and two with long summaries do not.`,

  drop: {
    over: (bytes: number) => `Too long for one signed record by ${n(bytes)} bytes, so nothing can be sent.`,
    any: "Leave off any one of these and it fits:",
    all: "No one of these is enough. Leave off all of these together and it fits:",
    noteOnly: "Your name and note alone are too long for one record. Shorten the note.",
    credential: "Credential:",
    fact: "Resume fact:",
  },

  preview: {
    row: "Credentials",
    none: "None attached",
    count: (count: number) => `${credentials(count)}, bound to this account, checked below with the check the business's app runs`,
    heading: "What the business will see of your credentials",
    text: "This is the check the business's app runs, on the very credentials that will go, with this account as the one that sends them. A name warning can differ: the business compares issuer names with the names it knows.",
    checking: "Checking the credentials with the check the business's app runs",
    item: (place: number, of: number) => `Credential ${n(place)} of ${n(of)}`,
  },

  refusal: {
    too_many_credentials: `An application carries at most ${n(MAX_APPLICATION_CREDENTIALS)} credentials. Leave one off. Nothing was sent.`,
    credential_twice: "The same credential is attached twice. Leave one off. Nothing was sent.",
    credential_changed: "A credential you attached is no longer kept in this account (another tab, perhaps). This page read them again. Nothing was sent.",
    credential_empty: "A credential you attached shows no field. Tick at least one, or leave it off. Nothing was sent.",
    credentials_damaged: "Your credentials did not read, so none could be attached. Nothing was sent.",
  } satisfies Record<AttachRefusal, string>,

  // ---- The business ----
  received: {
    heading: "Credentials from",
    none: "None attached",
    checking: "Checking each credential against the account that sent this application",
    text: "Each one is checked with the same reader as the Check a credential page, against the account that sent this application.",
    setApartHeading: "Set apart",
    setApartText: "These name another account than the one that sent this application, or none, so they say nothing about this applicant.",
    failed: "The rest of this application, its name, note and resume facts, read as usual. Only this credential failed the check.",
    repeatedHeading: "Sent more than once",
    repeated: (place: number, of: number, first: number) => `Credential ${n(place)} of ${n(of)} is the same credential as number ${n(first)}, so it is not shown again and counts once.`,
  },
} as const;
