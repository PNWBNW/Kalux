// The words of asking for a name or a mark, and of accepting one (business-mark.md, slice M5),
// beside the ones core holds (the sentence for each check, the label, what a mark does not mean)
// and the label's own (copy.ts). None of them says "verified", "trusted", "safe" or "official"
// (ask_pages.test.tsx holds that): a mark says what a marker checked, never more.

import { MARK_DNS_LABEL, MARK_FILE_PATH, PRODUCT_NAME } from "@kalux/core";
import type { AskRefusal } from "../../marks/ask";
import type { AcceptRefusal, WouldNotShow } from "../../marks/accept";
import { DAY_WORDS, realDays } from "../when/days_copy";

const block = (n: number) => n.toLocaleString("en-US");

/** What the markers mapping says of the account that made a waiting mark. */
export type MarkerWord = "named" | "retired" | "unknown";

/**
 * The marker's standing for the "Made by" line. Rule 4 of chain's `markStanding` is checked before
 * rules 5 and 6 and the marking rule, so only `marker_unknown` and `marker_void` say anything
 * against the marker; every other reason, or none, means the admin named it and has not retired it.
 */
export const markerOf = (wouldNotShow: WouldNotShow | null): MarkerWord =>
  wouldNotShow === "marker_unknown" ? "unknown" : wouldNotShow === "marker_void" ? "retired" : "named";

export const ASK = {
  beingBuilt: "Being built",
  sample: "Sample",

  /** Under the name step's refusal of a name kept for the business it names. */
  nameStep: {
    kept: (name: string) => `The ${PRODUCT_NAME} admin kept ${name} for your Shield account. You can register it as your business name.`,
    line: "If you are this business, you can ask for it.",
    link: "Ask for your name",
  },

  /** What a request and its token mean in public, said before anything is built. */
  publicNote: {
    title: "What the token makes public",
    lines: [
      "The token is one line that names your Shield account, your name and the network. Once you publish it on your website or in your DNS, anyone can read that your domain names this account, and web archives and DNS history keep it after you take it down.",
      "Every public thing this account does (postings, listings, answers, public fees) is then tied to your domain.",
      "A mark is public on purpose: anyone can list every marked business with its account, its name's key and its domain.",
    ],
    understand: "I understand that publishing the token ties this domain to my Shield account in public, for good.",
    mustUnderstand: "Tick the box to say you understand what the token makes public.",
  },

  form: {
    name: "The name you are asking for",
    nameHint: "Exactly the name kept for your business, as the name step showed it.",
    domain: "Your domain",
    domainHint: "The domain alone, like example.com. Not a subdomain, and not an address on a shared host such as a site builder's.",
    build: "Build the token",
    building: "Building the token",
    kept: "The token is built and the request is kept in your account on this device. Nothing was sent.",
  },

  refusal: {
    not_business: "Only a business account can ask for a name or a mark.",
    no_wallet: "Link your Shield account first: the token names it.",
    bad_name: "That is not a name: 3 to 31 characters, the letters a to z, the digits 0 to 9 and hyphens.",
    app_word: (word: string) => `${word} is one of this app's own words. It is kept for nobody, so nobody can ask for it.`,
    not_kept: "That name is not kept for a business. If it is free, you can register it on the name step as it is.",
    look_alike: (entry: string) => `That name reads too close to ${entry}, a name kept for the business it names. If you are that business, ask for ${entry} itself.`,
    not_own_name: "That name is kept so nobody can pose as a business, but it is no business's own name, so nobody is given it. Ask for the business's own name.",
    has_name: (name: string) => `This account already holds ${name}, and an account holds one name. Ask for a mark on ${name} instead.`,
    no_name: "Register your business name first. Then you can ask for a mark on it.",
    name_refused: "Your name reads like one of this app's words or a name kept for another business, so no marker may mark it.",
    bad_domain: "That is not a domain as a mark holds one: lowercase letters a to z, digits and hyphens, with a dot between parts, like example.com. A domain in other letters is written in its xn-- form.",
    empty_domain: "Type your domain, like example.com.",
    unlisted_suffix: "That domain does not end in a suffix on the public list of domain suffixes this app holds.",
    private_suffix: "That domain is on a shared host, where anyone can get an address, so no marker may mark it. Use a domain of your own.",
    is_suffix: "That is a domain suffix, not a domain. Type your own domain, like example.com.",
    subdomain: "That is a subdomain. Type the domain itself, like example.com rather than shop.example.com.",
    domain_app_word: (word: string) => `The domain reads like ${word}, one of this app's own words, so no marker may mark it.`,
    domain_look_alike: (entry: string) => `The domain reads like ${entry}, a name kept for the business it names, so no marker may mark it.`,
    domain_not_listed:
      "For a name kept for the business it names, a marker may mark only a domain whose first part is one of that business's own names on the list (paypal.com for paypal). This domain is not, so no marker could mark it.",
    name_not_held: "The names program does not show this account holding that name as a business's right now.",
    unreadable: "The Aleo explorer could not be read just now. Nothing was kept. Try again in a moment.",
    too_many: "Ten requests are kept already. Remove one you no longer need first.",
    damaged: "Your requests could not be read on this device, so nothing was changed.",
  },

  /** A kept request. */
  request: {
    heading: "Your requests",
    none: "No request is kept on this device.",
    kindName: (name: string) => `Asking for the name ${name}`,
    kindMark: (name: string) => `Asking for a mark on ${name}`,
    keptAt: (when: string) => `Kept on this device ${when}.`,
    official: "A marker would also have to judge this domain to be the organisation's own.",
    token: "The token",
    publishFile: "Either put this line in a file at:",
    publishDns: "Or put it in a DNS TXT record at:",
    fileNote: "The file must hold only token lines, one per line, and nothing else, sent over https with no redirect, except from the bare domain to its www address.",
    copy: "Copy the token",
    copied: "Copied.",
    copyFailed: "This browser did not let the page copy. Select the token and copy it yourself.",
    remove: (domain: string) => `Remove the request for ${domain}`,
    removed: "Removed from this device. Anything you published stays where you put it.",
    sendName:
      "Then send the name and the domain, nothing else, to the contact address. There is no contact address for this yet: it is being built.",
    sendMark: "Then send your name and the domain to a marker's name in Messages. No marker is named yet: this is being built.",
    nextName: (name: string) =>
      `If a marker finds the token and judges the domain to be the organisation's own, the admin keeps ${name} for your Shield account. The name step then lets ${name} through, and you register it yourself.`,
    nextMark: "If a marker finds the token, the marker makes the mark, and it waits on this page for you to accept it.",
  },

  /** The "Ask for your name" page. */
  askName: {
    title: "Ask for your name",
    heading: "Ask for your name",
    lead: (product: string) =>
      `Some names are kept back so nobody can pose as the business they name. If you are that business, a marker named by the ${product} admin can check that your domain names your Shield account. Then the admin keeps the name for your account, and you register it.`,
    nameFirst: "Your account holds a name already, and an account holds one name.",
    toMine: "Your requests and your mark",
  },

  /** The "Your mark" page. */
  mine: {
    title: "Your mark",
    heading: "Your mark",
    lead: (product: string) =>
      `A mark is a line beside your business name, "Domain checked: your domain". It says a marker named by the ${product} admin checked that your website or DNS names your Shield account. It shows only after you accept it, and it ends after at most ${DAY_WORDS.blockDays(400)}, about ${realDays(400)} days at today's pace.`,
    notBusiness: "Marks are for business accounts.",
    notBusinessLine: "A person's name never shows a mark.",
    waitingHeading: "A mark for you",
    getHeading: "Get a mark",
    getLead: "Build the token for your domain, publish it, and ask a marker to check it.",
    askNameHeading: "Ask for a name kept for your business",
    askNameLead: "If the name step keeps your business's own name back, ask for it here.",
    askNameLink: "Ask for your name",
  },

  /** The mark on this business's own name, as read. */
  own: {
    notLive: "Marks open when the marks program is live on the Aleo network. Nothing is read or sent until then.",
    notLiveTitle: "Marks are being built",
    reading: "Reading.",
    readAgain: "Read again",
    noName: "Register your business name first. A mark is made on a name.",
    failed: "Could not check for a mark right now. Try again in a moment.",
    none: (name: string) => `No mark waits on ${name}.`,
    notHeld: (name: string) => `The names program does not show this account holding ${name} as a business's right now, so no mark on it can show beside you.`,
    otherHolder: (name: string) => `The mark on ${name} is for another account, so it does not show beside you.`,
    endedHolder: "You ended the mark on your name. A marker can make a new one.",
    endedMarker: "A marker ended the mark on your name. A marker can make a new one.",
    expired: "The mark on your name has ended. A marker can make a new one after checking again.",
    accepted: "You accepted this mark. It shows beside your name:",
    waitingLead: "A marker made this mark on your name. It shows nowhere until you accept it.",
    label: "It would read:",
    /** Who made the mark, said only as far as the markers mapping bears it out (`markerOf`). */
    marked: (by: string, at: number, ends: number, marker: MarkerWord) =>
      marker === "named"
        ? `Made by the account ${by}, a marker named by the ${PRODUCT_NAME} admin, at block ${block(at)}. It ends at block ${block(ends)}.`
        : marker === "retired"
          ? `Made by the account ${by}, a marker the admin retired, at block ${block(at)}. It ends at block ${block(ends)}.`
          : `Made by the account ${by} at block ${block(at)}. It ends at block ${block(ends)}.`,
    checked: "What the marker says was checked",
    acceptPublic:
      "Accepting is a public transaction from your Shield account, with a public network fee. It says this business accepts these exact checks, this domain and this evidence. If any of them change after you read it, the accept fails. Who made the mark and when it ends are not part of the accept: once the network takes it, this page reads the mark again and says so if it is not the one shown here.",
    accept: "Accept this mark",
    accepting: "Approve the request in Shield. Waiting for the network to take it.",
    connect: "Connect Shield to the account linked to this one to accept.",
    /** An accept of this same mark was handed to Shield and may still land (pending.ts). */
    pendingHolding: "An accept may still land. Read again later.",
    pendingHoldingLine: (minutes: number) =>
      `You asked Shield to accept this mark, and the network has not shown it accepted yet. Accept is offered again ${minutes} minutes after you asked.`,
    pendingMayLand:
      "An earlier accept of this mark may still land. If it does, another accept is refused by the network and its public fee is still paid.",
    wouldNotShow: "This mark would show on no page, so it cannot be accepted here:",
    why: {
      marker_unknown: "The account that made it is not a marker the admin named.",
      marker_void: "The admin retired the marker that made it, from a block at or before the mark.",
      unknown_check: "It holds a check this app has no words for.",
      bad_domain: "Its domain is not one this app shows: a subdomain, a shared host's, or not a domain at all.",
      look_alike: "Its name and domain read like a name kept for another business.",
    } satisfies Record<WouldNotShow, string>,
  },

  /** How an accept ended. */
  outcome: {
    accepted: "Accepted. The mark now shows beside your name.",
    acceptedOther:
      "The network took the accept, but the mark accepted on your name is not the one this page showed: who made it, or when it was made or ends, changed while Shield was asking. Read it again below. Ending a mark from this app is being built.",
    acceptedHidden: "The network took the accept, but the mark does not show beside your name right now. Read it again below.",
    unconfirmed: "The network took the request, but the mark does not read as accepted yet. Look again in a moment.",
    declined: "You declined in Shield. Nothing was sent.",
    notSent: "The mark was not accepted. Nothing changed on your account.",
    rejected: "The network refused the accept. If the mark changed after you read it, read it again below.",
    maybe: "Shield sent the request and the network has not answered yet. It may still go through; look again later.",
    wallet: "Shield is not connected to the account linked to this one, on the right network. Nothing was sent.",
    refusal: {
      not_live: "The marks program is not live on the Aleo network yet, so nothing was signed or sent.",
      not_waiting: "Read again, the mark is no longer waiting for you. Nothing was signed.",
      changed: "The mark changed since you read it. Nothing was signed. Read it again below before you accept.",
      would_not_show: "This mark would show on no page, so nothing was signed.",
      not_acceptable: "This mark cannot be accepted. Nothing was signed.",
      pending: "An accept of this mark may still land. Nothing was signed. Read again later.",
      not_kept: "The accept could not be kept on this device first, so nothing was signed. Try again in a moment.",
    } satisfies Record<AcceptRefusal, string>,
  },
} as const;

/** Where the token goes, for a domain. */
export const tokenPlaces = (domain: string) => ({ file: `https://${domain}${MARK_FILE_PATH}`, dns: `${MARK_DNS_LABEL}.${domain}` });

/** The words for a refusal of a request. */
export function askRefusalLine(refusal: AskRefusal): string {
  const R = ASK.refusal;
  switch (refusal.reason) {
    case "app_word":
      return R.app_word(refusal.word);
    case "look_alike":
      return R.look_alike(refusal.entry);
    case "has_name":
      return R.has_name(refusal.name);
    case "bad_domain":
      return refusal.failure === "empty" ? R.empty_domain : R.bad_domain;
    case "domain_app_word":
      return R.domain_app_word(refusal.word);
    case "domain_look_alike":
      return R.domain_look_alike(refusal.entry);
    default:
      return R[refusal.reason];
  }
}
