// Every word the credentials pages show: asking for a credential in a conversation, vouching in
// answer, "Credentials you vouched" with each status read from the network, keeping one that
// arrived, and the words a credential message shows in its conversation. Plain and direct, no
// dashes for pauses, nothing from fishing. What is not live says so (rule K-04): the credentials
// program is not deployed, so nothing is asked for, vouched or kept until it is.

import { CREDENTIAL_KIND_LABELS, type CredentialKind, type Message, SKILL_LEVELS } from "@kalux/core";
import { fragmentHref } from "../address/fragment";

const n = (x: number) => x.toLocaleString("en-US");

export const CREDENTIALS_PATHS = { vouch: "/credentials/vouch/", vouched: "/credentials/vouched/" } as const;

/** The keys of the vouching page's address: the conversation (`id`), the request it answers, and the credential it replaces. */
export const VOUCH_KEYS = ["id", "request", "replaces"] as const;

/** The vouching page, for one request of one conversation, after "#". */
export const vouchHref = (conversation: string, request: string, replaces?: string) =>
  fragmentHref(CREDENTIALS_PATHS.vouch, replaces === undefined ? { id: conversation, request } : { id: conversation, request, replaces });

export const kindLabel = (kind: CredentialKind): string => CREDENTIAL_KIND_LABELS[kind];

export const LEVEL_LABELS: Readonly<Record<(typeof SKILL_LEVELS)[number], string>> = {
  beginner: "Beginner",
  competent: "Competent",
  proficient: "Proficient",
  expert: "Expert",
};

/** How a send that reached Shield ended without landing, and the wallet refusals the model makes, in every refusal map. */
const SEND_ENDS = {
  no_wallet: "Connect Shield to the account linked to this one first. Nothing was signed.",
  other_wallet: "Shield is connected to another account. Switch to the account linked to this one. Nothing was signed.",
  declined: "Shield did not sign it. Nothing was sent.",
  not_allowed: "Shield did not allow it. Nothing was sent.",
  refused: "The wallet refused it before signing. Nothing was sent.",
  rejected: "It did not go through. The network did not take it, so nothing changed.",
  wallet_failed: "Shield did not finish it. Nothing was sent.",
  maybe: "Shield sent it, and the network has not said yet whether it took it. Read again in a few minutes before trying again.",
  unexpected: "That did not work. Nothing was signed.",
} as const;

export const CREDENTIALS = {
  title: "Credentials",
  sample: "Sample",
  sampleNote: "Sample credentials, to show how these pages will look when credentials are live. Nothing here was signed or sent.",
  beingBuilt: "Being built",
  reading: "Reading",
  retry: "Read again",

  notLive: {
    title: "Credentials open when the credentials program is live",
    text: "The credentials program is not deployed yet, so nothing can be asked for, vouched or kept from these pages. Each step is shown so you can see what will happen. Nothing is signed or sent until then.",
  },
  noWallet: {
    title: "Connect Shield to ask, vouch or keep",
    text: "Credentials are asked for, vouched and kept only from the Shield account linked to this one.",
    action: "Go to your profile",
  },
  otherWallet: {
    title: "Shield is connected to another account",
    text: "Nothing is sent from this account through another Shield account. Switch accounts in Shield, then connect again from your profile.",
    action: "Go to your profile",
  },
  damaged: "What this account keeps for credentials did not read. Nothing was changed.",
  generic: "That did not work. Nothing was signed.",

  // ---- The words of a credential -------------------------------------------------------------
  facts: {
    kind: "Kind",
    expires: "Expires",
    noExpiry: "Does not expire",
    empty: "Left empty",
    stillThere: "Still working there when vouched",
  },

  // ---- In a conversation ------------------------------------------------------------------------
  messages: {
    vouch_request: (kind: string) => `Asked for a credential: ${kind}`,
    credential: "Sent a credential",
    credential_kept: "Kept the credential",
  },

  panel: {
    heading: "Credentials",
    person: {
      text: (name: string) =>
        `Ask ${name} to vouch for work you did with them. If they do, the words they write come to you privately, and you choose who sees them later.`,
      form: "Ask for a credential",
      kind: "What to ask for",
      note: "A note for them (optional)",
      noteHint: "Say what the work was, so they know what to write.",
      ask: "Ask for a credential",
      asking: "Asking",
      askNote:
        "The request goes as a message in this conversation: one approval in Shield. It carries a lock made from a secret this account keeps, and a key from this account that the credential is sealed to. The secret itself never leaves this account.",
      asked: (kind: string) => `You asked for a credential: ${kind}`,
      askedLine: "Waiting for them to vouch.",
      forget: "Forget this ask",
      forgetNote: "Forgetting it here means a credential sent in answer cannot be opened. Nothing is sent.",
      arrived: (kind: string) => `A credential arrived: ${kind}`,
      keep: "Keep it",
      keeping: "Keeping",
      keepNote:
        "Keeping it tells them you have it, as a message in this conversation: one approval in Shield. Their list then stops keeping the part that opens it. That part came to you sealed to a key your account alone holds, so once their list lets go of it, nothing their account keeps opens it, except a saved-account file or another device of theirs from before then.",
      keptLine: "Kept in this account. You choose later who sees these words.",
      tellKept: "Tell them you kept it",
      telling: "Sending",
      tellKeptNote:
        "The message saying you kept it did not go. Until they get one, their list keeps the part that opens this credential. One approval in Shield.",
      states: {
        ready: "Checked: it answers your ask, it opens with your secret, and the network holds it under their name.",
        waiting: "It answers your ask. The network does not show their transaction yet. Read again in a minute.",
        kept: "Kept in this account.",
        replaced: "The business marked this one replaced. Keep the newer one they sent. This one is set aside.",
        withdrawn: "The business withdrew this one. It is set aside.",
        kept_other: "You kept another credential for this ask, and the network does not show that one replaced. This one is set aside.",
        malformed: "This did not open with your ask's secret. It is set aside.",
        bad_facts: "Its words are not ones this app takes. It is set aside.",
        other_kind: "It is not the kind you asked for. It is set aside.",
        no_ask: "It answers no ask kept in this account. It is set aside.",
        other_issuer: "It names an account other than the one this conversation is with. It is set aside.",
        other_name: "The network holds it under a name other than the one it gives. It is set aside.",
        unreadable: "The network could not be read just now. Read again.",
      } as Readonly<Record<string, string>>,
      refusals: {
        not_live: "The credentials program is not live on the Aleo network yet, so nothing was signed or sent.",
        not_a_person: "Only a person's account asks for a credential.",
        no_conversation: "This conversation is not kept in this account.",
        not_connected: "Asking opens once you are both connected in this conversation.",
        bad_address: "This conversation's account could not be read. Nothing was signed.",
        not_a_business: "The network does not show a business name held by this account, and only a business vouches. Nothing was signed.",
        unreadable: "The network could not be read just now, so nothing was asked of Shield. Try again.",
        bad_kind: "Choose what kind of credential to ask for.",
        full: "This account keeps as many credentials and asks as it can. Forget an ask first. Nothing was signed.",
        damaged: "What this account keeps for credentials did not read. Nothing was changed.",
        bad_note: "The note is too long, or holds words that cannot be sent. Shorten it.",
        no_keys: "This conversation has no key yet. Nothing was signed.",
        no_message: "That credential is not in this conversation. Nothing was signed.",
        no_ask: "It answers no ask kept in this account. Nothing was signed.",
        waiting: "The network does not show their transaction yet. Read again in a minute. Nothing was signed.",
        kept: "It is already kept in this account. Nothing was signed.",
        replaced: "The business marked this one replaced. Keep the newer one. Nothing was signed.",
        withdrawn: "The business withdrew this one. Nothing was signed.",
        kept_other: "You kept another credential for this ask, and the network does not show that one replaced. Nothing was signed.",
        told: "They were already told you kept it, or that message is on its way. Nothing was signed.",
        ...SEND_ENDS,
      } as Readonly<Record<string, string>>,
    },
    business: {
      text: (name: string) => `${name} can ask your business to vouch for work they did with you. You vouch only in answer to a request they send.`,
      none: "No requests for a credential in this conversation yet.",
      request: (kind: string) => `They asked for a credential: ${kind}`,
      theirNote: "Their note",
      vouch: "Vouch for them",
      stage: {
        none: "Not answered yet.",
        saved: "Kept here, not on the network yet. Open Credentials you vouched to try again.",
        issued: "On the network. The words are not sent to them yet.",
        delivered: "Sent to them.",
        kept: "They kept it. Your list no longer keeps the part that opens it. What you sent them was sealed to a key their account alone holds, so your account cannot open that part again, except from a saved-account file made before they kept it, or a device of yours that has not opened this conversation since.",
      },
      deliver: "Send it to them",
      delivering: "Sending",
      deliverNote: "The words go to them as a message in this conversation: one approval in Shield.",
      list: "Credentials you vouched",
    },
  },

  // ---- Vouching --------------------------------------------------------------------------------
  vouch: {
    heading: "Vouch for someone",
    back: "Back to the conversation",
    lead: (name: string, kind: string) => `${name} asked your business for a credential: ${kind}. Write only what you can stand behind.`,
    theirNote: "Their note",
    replacing: "This replaces a credential you marked replaced. The form starts from its words.",
    expires: "Expires (optional)",
    expiresHint: "YYYY-MM. Leave it empty if it does not expire.",
    monthHint: "YYYY-MM",
    choose: "Choose",
    review: "Review",
    edit: "Change the words",
    reviewHeading: "Check before you sign",
    theyGet: "What they receive, privately",
    publicHeading: "What becomes public",
    publicTag: "Public",
    publicText:
      "Your account and your name's key, and the block, show that you vouched for someone. Nothing shows whom or what. Someone who knows who worked for you, and when, may guess whom from the block.",
    standBehind: "Your name stands behind these words. You can withdraw or replace them later. You cannot change them.",
    approvals:
      "Vouching takes two approvals in Shield: one puts it on the network, with a public fee from your account, and one sends the words to them as a message in your conversation.",
    kept: "Before Shield is asked, the words and the part that opens them are kept in this account, so nothing is lost if the page closes.",
    sign: "Vouch and sign",
    signing: "Vouching",
    refusals: {
      not_live: "The credentials program is not live on the Aleo network yet, so nothing was signed or sent.",
      not_a_business: "Only a business account vouches. Nothing was signed.",
      no_conversation: "This conversation is not kept in this account. Nothing was signed.",
      not_connected: "You vouch only in a conversation where you are both connected. Nothing was signed.",
      no_request: "They have sent no such request in this conversation. You vouch only in answer to one. Nothing was signed.",
      bad_address: "This conversation's account could not be read. Nothing was signed.",
      full: "Credentials you vouched is full. Remove a replaced or withdrawn one first. Nothing was signed.",
      too_many_waiting: "Too many sends are waiting in Credentials you vouched. Try again or give up some first. Nothing was signed.",
      already_vouched: "You already answered this request. Open Credentials you vouched to see it. Nothing was signed.",
      name_not_held: "The Shield account linked to this account does not hold your business name now. Nothing was signed.",
      their_name_not_held: "Their account does not hold a registered name now. Nothing was signed.",
      subject_is_business: "Their account holds a business name. Vouching for a business is not offered. Nothing was signed.",
      not_replaced: "That credential is not marked replaced on the network. Mark it replaced first. Nothing was signed.",
      unreadable: "The network could not be read just now, so nothing was asked of Shield. Try again.",
      damaged: "What this account keeps for credentials did not read. Nothing was changed.",
      bad_facts: "Some of the words cannot be used. Check each field. Nothing was signed.",
      ...SEND_ENDS,
    } as Readonly<Record<string, string>>,
    outcome: {
      on_chain: "Vouched. It is on the network. Now send the words to them.",
      not_sent: "Shield did not send it. Nothing is on the network. It is kept in Credentials you vouched, to try again or give up.",
      maybe: "Shield sent it, and the network has not said yet whether it took it. It is kept in Credentials you vouched. Read again in a few minutes before trying again.",
      may_be_on_its_way: "The last try may still be on its way. Read again in a few minutes before trying again. Nothing was signed.",
      in_progress: "This credential is being sent from another tab. Nothing was signed.",
    } as Readonly<Record<string, string>>,
    sent: "Sent to them. They keep the words and choose who sees them.",
    toList: "Go to credentials you vouched",
  },

  // ---- What the business vouched ------------------------------------------------------------------
  vouched: {
    heading: "Credentials you vouched",
    lead: "Every credential your business vouched, with its status read from the network. The words are kept in this account and went sealed to the person they are for.",
    empty: "Nothing vouched yet",
    emptyLine: "When someone you worked with asks for a credential in a conversation, you can vouch from there.",
    for: (name: string) => `For ${name}`,
    unnamed: "A conversation no longer kept",
    status: {
      active: "Active",
      replaced: "Replaced",
      withdrawn: "Withdrawn",
      not_on_chain: "Not on the network",
      unreadable: "Not read just now",
      not_live: "Being built",
    },
    issuedAt: (block: number) => `Vouched at block ${n(block)}`,
    changedAt: (block: number) => `Changed at block ${n(block)}`,
    nameNotHeld: "The network no longer shows your business holding the name it was vouched under.",
    notOnChain: "The network does not hold this credential. It may still be on its way.",
    send: {
      asking: "Shield was asked. Its answer is not known here yet.",
      failed: "The last try did not go through.",
      uncertain: "Shield sent it, and the network had not said whether it took it.",
    },
    delivery: {
      none: "Not sent to them yet.",
      on_its_way: "The words are on their way to them.",
      landed: "Sent to them.",
      lost: "The message with the words did not go. Send it again.",
    },
    stage: {
      saved: "Kept here, not on the network yet.",
      issued: "On the network.",
      delivered: "On the network, and sent to them.",
      kept: "They kept it.",
    },
    tryAgain: "Try again",
    tryAgainNote: "Sends the same credential again, with the same id. Never a second one. The network is read first.",
    giveUp: "Give up",
    giveUpNote: "Forgets this credential and its words once it surely did not reach the network. When that is not known, the network is read first, and one it holds stays listed.",
    deliver: "Send it to them",
    deliverAgain: "Send it again",
    replace: "Replace",
    withdraw: "Withdraw",
    clear: "Remove from this list",
    clearNote: "Only this list changes. The network keeps its status.",
    revoke: {
      replaced: {
        title: "Mark this credential replaced?",
        text: "The network will show it replaced, for good. Then you write new words in answer to the same request, and they keep the new one in its place.",
        yes: "Mark replaced and sign",
      },
      withdrawn: {
        title: "Withdraw this credential?",
        text: "The network will show it withdrawn, for good. Anyone who checks it later sees that you withdrew it. Its words stay with them, marked withdrawn.",
        yes: "Withdraw and sign",
      },
      approval: "One approval in Shield, with a public fee from your account. It shows on the network that this credential is replaced or withdrawn, not whom it is for.",
      no: "Keep it as it is",
      busy: "Signing",
    },
    writeNew: "Write the new words",
    outcome: {
      on_chain: "Done. It is in a block.",
      not_sent: "Shield did not send it. Nothing changed on the network.",
      maybe: "Shield sent it, and the network has not said yet whether it took it. Read again in a few minutes before trying again.",
      given_up: "Given up.",
      found: "The network holds it after all. It stays listed.",
      cleared: "Removed from this list.",
      delivered: "Sent to them.",
    } as Readonly<Record<string, string>>,
    refusals: {
      not_live: "The credentials program is not live on the Aleo network yet, so nothing was signed or sent.",
      no_entry: "This credential is not kept in this account. Nothing was signed.",
      not_yours: "This credential was vouched from another account. Nothing was signed.",
      unreadable: "The network could not be read just now, so nothing was asked of Shield. Try again.",
      may_be_on_its_way: "The last try may still be on its way. Read again in a few minutes. Nothing was signed.",
      in_progress: "This credential is being sent from another tab. Nothing was signed.",
      damaged: "What this account keeps for credentials did not read. Nothing was changed.",
      not_on_chain: "The network does not hold this credential yet. Nothing was signed.",
      already_revoked: "The network already shows it replaced or withdrawn. Nothing was signed.",
      bad_why: "Choose replaced or withdrawn. Nothing was signed.",
      no_seed: "They already kept it, so there is nothing more to send.",
      on_its_way: "The words are already on their way to them.",
      delivered: "The words were already sent to them.",
      no_conversation: "The conversation with them is not kept in this account. Nothing was signed.",
      still_active: "Only a replaced or withdrawn credential can be removed from this list.",
      no_send: "Nothing is waiting to be sent.",
      too_many_waiting: "Too many sends are waiting. Try again or give up some first. Nothing was signed.",
      ...SEND_ENDS,
    } as Readonly<Record<string, string>>,
  },

  privacy: {
    heading: "What is private",
    items: [
      "The words of a credential go to the person it is for as a message in your conversation, sealed with the key the two of you hold. The network holds them only sealed.",
      "In public the network holds the credential's id, the account that vouched, its name's key, the blocks and the status. Nothing there names the person or says what the words are.",
      "The person keeps the words in their own account and chooses later who sees them. The business keeps its own copy of the words.",
      "The part that opens the credential goes to the person sealed a second time, to a key their account alone holds. Once they say they have it, the business's list stops keeping that part, the next time it opens the conversation with them. After that, nothing the business's account keeps opens it: not its list, not the message it sent, not the conversation's key. The exceptions: a saved-account file the business made before then, and a device of the business's that has not opened that conversation since.",
    ],
  },
};

/** The line a credential message shows in its conversation, or null for any other kind. */
export function credentialMessageText(message: Pick<Message, "kind" | "body">): string | null {
  if (message.kind === "vouch_request") {
    const body = message.body as { kind?: unknown; note?: unknown };
    const kind = typeof body.kind === "string" && body.kind in CREDENTIAL_KIND_LABELS ? kindLabel(body.kind as CredentialKind) : "";
    const note = typeof body.note === "string" && body.note !== "" ? `\n${body.note}` : "";
    return `${CREDENTIALS.messages.vouch_request(kind)}${note}`;
  }
  if (message.kind === "credential") return CREDENTIALS.messages.credential;
  if (message.kind === "credential_kept") return CREDENTIALS.messages.credential_kept;
  return null;
}
