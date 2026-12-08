// The words of the marker's page, "Check a business" (business-mark.md, slice M6), beside the ones
// core holds (the sentence for each check, the token's places). None of them says "verified",
// "trusted", "safe" or "official" (marker_pages.test.tsx holds that): a mark says what a marker
// checked, never more.

import { MARK_DOES_NOT_MEAN, MARK_RUN_SECOND, type MarkChecksFailure, type MarkRefusal, type MarkTokenFailure, PRODUCT_NAME } from "@kalux/core";
import type { AdminRefusal } from "../../marks/marker_admin";
import type { KeptState, MarkerRefusal, UnmarkRefusal, WriteOutcome } from "../../marks/marker";
import type { Until } from "../when/days";
import { DAY_WORDS, realDays } from "../when/days_copy";

const block = (n: number) => n.toLocaleString("en-US");
const short = (a: string) => (a.length > 20 ? `${a.slice(0, 10)}...${a.slice(-6)}` : a);
/** A time by this device's clock, to the minute. */
export const clockTime = (ms: number) => new Date(ms).toLocaleString("en-US", { year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });

/** What a write is, for its outcome lines. */
export type MarkerAction = "mark" | "end" | "add" | "retire" | "keep";

export const MARKER = {
  title: "Check a business",
  heading: "Check a business",
  sample: "Sample",
  beingBuilt: "Being built",
  cancel: "Not now",
  lead: (product: string) =>
    `A marker named by the ${product} admin checks that a business's website or DNS names its Shield account, records what it found, and makes a mark on the business's name. The record stays in your account on this device. Only a commitment to it goes on chain.`,

  /** Who sees what: the page reads the marks program before it shows anything else. */
  role: {
    notLiveTitle: "Checking businesses is being built",
    notLive:
      "This page opens when the marks program is live on the Aleo network and the admin has named markers. Until then nothing is read, kept or signed here.",
    reading: "Reading the marks program.",
    noWallet: "Link your Shield account first. The marks program decides who is a marker by the Shield account.",
    failed: "Could not read the marks program right now, so this page cannot say what you may do here. Try again in a moment.",
    readAgain: "Read again",
    notMarkerTitle: "This page is for markers",
    notMarker: (account: string) =>
      `The marks program does not list the Shield account ${account} as a marker. Markers are named by the admin, one account at a time.`,
    retiredTitle: "The admin retired this account as a marker",
    retired: (from: number) => `Marks and ends this account made from block ${block(from)} on do not count. It cannot make or end a mark.`,
    retiredRecords: "Your records stay on this device, below, and travel in the account file. Nothing can be made or ended from here.",
    youAre: (account: string) => `You are a marker: the marks program lists ${account} and the admin has not retired it.`,
    youAreAdmin: "You are the admin. Your part of this page is below.",
    youAreAdminAndMarker: "You are the admin, and a marker as well.",
  },

  /** The form: what the marker found, typed in as it was read. */
  form: {
    heading: "Check a business",
    lead: "Read the business's domain yourself, then type in what you read. Nothing here fetches anything: you run the commands, and this page checks what you found against the marking rule before anything is signed.",
    token: "The business's token",
    tokenHint: "The one line the business sent you, beginning kalux-mark v1. The name and the account it names are the ones the mark is made for.",
    domain: "The domain",
    domainHint: "The domain alone, like example.com. Not a subdomain, and not an address on a shared host.",
    commands: "The commands to run",
    commandsLead: "Run these yourself and type in what they print.",
    checksLegend: "What you checked",
    checkFile: "The website file names this account",
    checkFileHint: "The file at the domain's own address holds the token.",
    checkDns: "The DNS names this account",
    checkDnsHint: "The TXT record holds the token, read from at least two resolvers.",
    checkOwn: "Judged the organisation's own domain",
    checkOwnHint: "Only for a business on the list of names kept for the business they name, with a domain that is its own.",
    checkRegister: "Found in a public business register",
    checkRegisterHint: "A business with this name is in a public register. Type in the entry you found.",
    fileHeading: "The website file, as read",
    fileStatus: "What the domain's own address answered",
    fileStatus200: "200, the file itself",
    fileStatusRedirect: (s: number) => `${s}, a redirect to the www address`,
    wwwStatus: "What the www address answered",
    fileText: "The file's text, as read",
    fileTextHint: "Paste the whole file. It must hold only token lines.",
    dnsHeading: "The DNS record, as read",
    dnsLead: "One row per resolver: its name or address, and what dig printed there. Leave rows you did not use empty.",
    resolver: (n: number) => `Resolver ${n}`,
    resolverText: (n: number) => `What resolver ${n} printed`,
    register: "The register entry you found",
    contact: "How the business reached you",
    contactHint: "Who wrote and how, in a line or two. It stays in your record and is never public.",
    notes: "Notes",
    notesHint: "Anything else you want to keep with the record. It is never public.",
    days: "Days until the mark ends",
    daysHint: (max: number) => `From 1 to ${max}. The business accepts it before it shows. ${DAY_WORDS.dayHere}`,
    renew: "Renew my mark on this name",
    renewHint: "Your own mark on this name still stands. A renewal replaces it, and the business must accept it again before it shows.",
    check: "Check against the rules",
    checking: "Checking",
    changed: "You changed the form since it was checked. Check it again.",
  },

  /** The summary of a mark that passed every rule, before anything is signed. */
  plan: {
    heading: "The mark you are about to make",
    name: "Name",
    account: "Account",
    domain: "Domain",
    ends: "Ends",
    /** The mark's length in days of 28,800 blocks, and how long that is at the chain's measured pace, or the pace measured on testnet. */
    endsAt: (h: number, days: number, until: Until) =>
      until.measured ? `At block ${block(h)}, ${DAY_WORDS.blockDays(days)} from now: ${until.words} at today's pace` : `At block ${block(h)}, ${DAY_WORDS.blockDays(days)} from now. ${DAY_WORDS.faster}`,
    checked: "What the mark will say was checked",
    replaces: (by: string, mine: boolean) =>
      mine ? "It replaces your own earlier mark on this name." : `It replaces the mark ${short(by)} made, which no longer counts or which you may write over as the admin.`,
    keptNotHeld: "Nobody holds this name yet. The admin kept it for this account, and the mark shows only once the business registers it.",
    awaitingReserve:
      "Nobody holds this name, and the admin has not kept it for this account yet. Keep the record now: nothing is signed. Once the admin keeps the name for the account, make the mark from it under Your records.",
    keep: "Keep the record",
    keeping: "Keeping the record.",
    publicTitle: "What goes on chain, in public",
    publicLines: [
      "The mark: the business's account, your account, the checks, the domain, the days, and a commitment to your record.",
      "Making a mark is a public transaction from your Shield account, with a public network fee.",
    ],
    privateTitle: "What stays private",
    privateLines: [
      "The record itself: the file and DNS text you read, the register entry, the contact and your notes. It is kept in your account on this device before Shield is asked, and nobody can read it from the commitment.",
    ],
    doesNotMean: MARK_DOES_NOT_MEAN,
    connect: "Connect Shield to the account linked to this one to make the mark.",
    make: "Make the mark",
    making: "Approve the request in Shield. Waiting for the network to take it.",
  },

  /** The records kept on this device. */
  kept: {
    heading: "Your records",
    lead: `Each mark you made from this account on this device, with its record. A record stays while its mark may still land or stands, and for ${DAY_WORDS.blockDays(365)} (about ${realDays(365)} days at today's pace) after the mark ends, runs out or is replaced. A record whose mark never landed stays for a day after Shield was asked, and one kept with nothing signed can go at any time.`,
    none: "No record is kept on this device.",
    reading: "Reading.",
    damaged: "Your records could not be read on this device, so nothing was changed.",
    made: (name: string, domain: string | null) => (domain ? `${name}, for ${domain}` : name),
    keptAt: (when: string) => `Kept on this device ${when}.`,
    commitment: "Commitment on chain",
    state: {
      awaitingReady: "The admin keeps this name for the account now, or the account holds it. Make the mark from this record.",
      awaiting: "Kept, and nothing signed. The mark can be made from this record once the admin keeps the name for the account.",
      noMarkYet: (until: string) => `No mark on this name carries this record yet. Shield was asked for it, and it may still land, so the record stays until ${until}.`,
      noMark: "No mark on this name carries this record. Shield was asked more than a day ago, so you may remove it. If that mark still landed later, its record would be gone.",
      replaced: (until: number) => `Another mark is on this name now. This record stays until block ${block(until)}, ${DAY_WORDS.blockDays(365)} after its mark could have ended.`,
      waiting: (ends: number) => `Waiting for the business to accept it. It ends at block ${block(ends)}.`,
      accepted: (ends: number) => `Accepted. It shows beside the business's name until block ${block(ends)}.`,
      endedHolder: "The business ended this mark.",
      endedMarker: "A marker ended this mark.",
      expired: "This mark has ended: its days ran out.",
      failed: "Could not read this mark right now.",
      not_live: "The marks program is not live, so nothing was read.",
    },
    end: (name: string) => `End the mark on ${name}`,
    remove: (name: string) => `Remove the record for ${name}`,
    make: (name: string) => `Make the mark on ${name}`,
    makePublic: "Making a mark is a public transaction from your Shield account, with a public network fee. The mark carries a commitment to this record.",
    removed: "Removed from this device.",
    notRemoved: "Nothing was removed. The record could not be found, or your records could not be read.",
    notRemovedKept: `Nothing was removed: its mark may still land, still stands, or ended less than ${DAY_WORDS.blockDays(365)} ago.`,
    keepFor: `Its mark may still land, still stands, or ended less than ${DAY_WORDS.blockDays(365)} ago, so it stays.`,
  },

  /** Ending a mark by its name. */
  end: {
    heading: "End a mark by name",
    lead: "End a mark you made, or, as the admin, any mark. The business sees that a marker ended it.",
    name: "The name",
    check: "Look up the mark",
    summary: (name: string, by: string, mine: boolean) => (mine ? `Your mark on ${name}.` : `The mark ${short(by)} made on ${name}.`),
    expired: "Its days have run out already; ending it says a marker ended it.",
    public: "Ending a mark is a public transaction from your Shield account, with a public network fee.",
    confirm: (name: string) => `End the mark on ${name}`,
    ending: "Approve the request in Shield. Waiting for the network to take it.",
  },

  /** The admin's part. */
  admin: {
    heading: "The admin's part",
    lead: "The three calls the admin key is kept for. Each is checked against the chain first, then signed in Shield from the admin account with a public network fee.",
    addHeading: "Name a marker",
    addLead: "The account becomes a marker. An account is named once, ever: a retired marker is never named again.",
    addField: "The marker's Shield account",
    addCheck: "Check the account",
    addSummary: (a: string, self: boolean) => (self ? `Name your own account, ${a}, as a marker.` : `Name ${a} as a marker.`),
    addConfirm: "Name this marker",
    retireHeading: "Retire a marker",
    retireLead: "Every mark and end the marker made from the block you give on stops counting. The block only ever moves earlier.",
    retireField: "The marker's Shield account",
    retireFrom: "From block",
    retireFromHint: "At or below the latest block. To retire from now, use the latest block.",
    retireCheck: "Check the account",
    retireSummary: (a: string, from: number, latest: number) => `Retire ${a} from block ${block(from)}. The latest block is ${block(latest)}.`,
    retireConfirm: "Retire this marker",
    keepHeading: "Keep a name for a business",
    keepLead:
      "For a name kept back so nobody can pose as the business it names. After a marker has checked the business's token, keep the name for the account the token names, and the business can register it.",
    keepField: "The business's token",
    keepCheck: "Check the token",
    keepSummary: (name: string, a: string) => `Keep ${name} for ${a}.`,
    keepMoves: (from: string) => `It is kept for ${from} now. This moves it.`,
    keepConfirm: "Keep this name",
    keepNoRecordHere:
      "This account is not a marker, so this page cannot see a marker's record. Keep a name only once the marker who checked the token says it keeps the record.",
    working: "Approve the request in Shield. Waiting for the network to take it.",
    note: "A public transaction from the admin account, with a public network fee.",
  },

  /** How a write ended. */
  outcome: {
    done: {
      mark: "The mark is made. It waits for the business to accept it.",
      end: "The mark is ended.",
      add: "The marker is named.",
      retire: "The marker is retired from that block.",
      keep: "The name is kept for that account.",
    } satisfies Record<MarkerAction, string>,
    unconfirmed: "The network took the request, but it does not read back yet. Look again in a moment.",
    declined: "You declined in Shield. Nothing was sent.",
    rejected: "The network refused the request. Something changed since it was checked: read again and check once more.",
    maybe: "Shield sent the request and the network has not answered yet. It may still go through; look again later.",
    wallet: "Shield is not connected to the account linked to this one, on the right network. Nothing was sent.",
    notSent: "Nothing was sent.",
    recordGone: "The record was taken back off this device, since no mark can rest on it.",
    recordKept: "The record stays on this device in case the mark lands.",
    recordWaiting: "The record is kept on this device. Nothing was signed. Once the admin keeps the name for this account, make the mark from it under Your records.",
    recordBackToWaiting: "The record stays on this device, waiting, since no mark rests on it.",
  },

  /** Why a mark was refused, in the order the rules are asked. */
  refusal: {
    not_live: "The marks program is not live on the Aleo network yet, so nothing was read, kept, signed or sent.",
    no_wallet: "Link your Shield account first.",
    not_marker: "The marks program does not list your Shield account as a marker, so nothing was signed.",
    retired: (from: number) => `The admin retired your account as a marker from block ${block(from)}, so nothing was signed.`,
    bad_token: {
      empty: "Paste the business's token.",
      not_a_token: "That is not a token. It is one line: kalux-mark v1 network=... name=... account=...",
      bad_network: "The token names a network this app does not know.",
      bad_name: "The token's name is not a valid name.",
      bad_account: "The token's account is not an Aleo address.",
    } satisfies Record<MarkTokenFailure | "empty", string>,
    other_network: (network: string) => `The token is for ${network}, and this app is on another network.`,
    app_name: "That name is one of this app's own, kept for nobody, so no marker may mark it.",
    bad_days: (max: number) => `The days run from 1 to ${max}, in whole days.`,
    evidence: "What you typed in does not hold together as a record:",
    marker_holds: "You hold this name, or it is kept for you. A marker never marks its own name.",
    held_by_other: "Another account holds this name, not the one the token names.",
    held_as_person: "This name is held as a person's name. Only a business's name is marked.",
    not_kept_for_account: "Nobody holds this name, and it is not kept for the account the token names.",
    account_is_person: "The account the token names is a person's account. Only a business is marked.",
    standing_other: (by: string) => `A mark by another marker, ${short(by)}, stands on this name. Only that marker or the admin may write over it.`,
    already_made: (ends: number) =>
      `Your own mark on this name stands until block ${block(ends)}. Making it again replaces it, and the business must accept it again. Tick "Renew my mark on this name" to do that.`,
    may_still_land: (sentAt: string, until: string) =>
      `You asked Shield for a mark on this name for this account on ${sentAt}, and it may still land. Look again after ${until}. A second mark now would carry a second record and a second public fee, and replace the first.`,
    not_needed: "The account holds this name, or the admin keeps it for the account already. Make the mark instead.",
    record_waiting: "A record for this name and account waits on this device already. Make the mark from it under Your records once the admin keeps the name.",
    not_found: "That record is not waiting on this device. Read your records again.",
    unreadable: "The Aleo explorer could not be read just now. Nothing was kept or signed. Try again in a moment.",
    not_kept: "The record could not be kept on this device first, so nothing was signed. Try again in a moment.",
    too_many: "A hundred records are kept already. Remove one whose mark no longer stands.",
    damaged: "Your records could not be read on this device, so nothing was kept or signed.",
    not_buildable: "This call could not be built. Nothing was signed.",
  },

  /** The marking rule's refusals (core's planMark), asked first. */
  rule: {
    bad_name: "The token's name is not a valid name.",
    bad_account: "The token's account is not an Aleo address.",
    bad_marker: "Your Shield account is not an Aleo address.",
    own_account: "The token names your own account. A marker never marks its own account.",
    unknown_check: "That holds a check this app has no words for.",
    domain_bit_required: "Tick the website or the DNS check. A mark always checks a domain.",
    bad_checks: {
      not_u8: "Those checks are not ones a mark can hold.",
      no_checks: "Tick at least one check.",
      official_without_domain_bit: "Judging the domain the organisation's own needs the website or the DNS check too.",
      domain_bit_without_domain: "The website and DNS checks need a domain. Type it in.",
      domain_without_domain_bit: "A domain needs the website or the DNS check.",
    } satisfies Record<MarkChecksFailure, string>,
    bad_domain: "That is not a domain as a mark holds one: lowercase letters a to z, digits and hyphens, with a dot between parts, like example.com.",
    unlisted_suffix: "That domain does not end in a suffix on the public list of domain suffixes this app holds.",
    private_suffix: "That domain is on a shared host, where anyone can get an address, so no marker may mark it.",
    is_suffix: "That is a domain suffix, not a domain.",
    subdomain: "That is a subdomain. A mark holds the domain itself, like example.com rather than shop.example.com.",
    app_word: (on: "name" | "domain", word: string) =>
      on === "name" ? `The name reads like ${word}, one of this app's own words, so no marker may mark it.` : `The domain reads like ${word}, one of this app's own words, so no marker may mark it.`,
    look_alike: (on: "name" | "domain", entry: string, withOwn: boolean) =>
      withOwn
        ? `${entry} is kept for the business it names. A marker may mark it only with this domain judged the organisation's own: tick that check if you judged it so.`
        : on === "name"
          ? `The name reads like ${entry}, a name kept for the business it names, so no marker may mark it.`
          : `The domain reads like ${entry}, a name kept for the business it names, so no marker may mark it with this name.`,
  },

  /** Why an end was refused. */
  unmark: {
    not_live: "The marks program is not live on the Aleo network yet, so nothing was read or signed.",
    no_wallet: "Link your Shield account first.",
    not_marker: "The marks program does not list your Shield account as a marker, so nothing was signed.",
    bad_name: "That is not a name: 3 to 31 characters, the letters a to z, the digits 0 to 9 and hyphens.",
    no_mark: "There is no mark on that name.",
    unreadable: "The Aleo explorer could not be read just now. Nothing was signed. Try again in a moment.",
    not_buildable: "This call could not be built. Nothing was signed.",
    retired: (from: number) => `The admin retired your account as a marker from block ${block(from)}, so nothing was signed.`,
    already_ended: (by: "holder" | "marker") => (by === "holder" ? "The business ended this mark already." : "A marker ended this mark already."),
    other_marker: (by: string) => `Another marker, ${short(by)}, made this mark. Only that marker or the admin may end it.`,
  },

  /** Why an admin call was refused. */
  adminRefusal: {
    not_live: "The marks and names programs are not live on the Aleo network yet, so nothing was read or signed.",
    not_admin: "Only the admin account may do this. Nothing was signed.",
    bad_address: "That is not an Aleo address.",
    zero_address: "That is the zero address, which nobody holds.",
    unreadable: "The Aleo explorer could not be read just now. Nothing was signed. Try again in a moment.",
    not_buildable: "This call could not be built. Nothing was signed.",
    already_added: (voidFrom: number, trusted: boolean) =>
      trusted ? "This account is a marker already." : `This account was a marker and was retired from block ${block(voidFrom)}. An account is named once, ever.`,
    never_added: "This account was never named as a marker.",
    bad_height: "Type a block height, in whole numbers.",
    above_height: (h: number) => `That block is above the latest one, ${block(h)}.`,
    not_earlier: (stored: number) => `This marker is retired from block ${block(stored)} already. The block only moves earlier.`,
    other_network: (network: string) => `The token is for ${network}, and this app is on another network.`,
    not_listed: "That name is not a business's own name on the list of names kept for the business they name.",
    not_reserved: "The names program does not keep that name back. It may be registered as it is.",
    already_kept: "The name is kept for that account already.",
    held: "Somebody holds that name.",
    in_hold: (ends: number) => `That name was released and is held back until block ${block(ends)}.`,
    account_is_person: "The token names a person's account. A name is kept only for a business.",
    account_is_admin: "The token names the admin account, which holds no name.",
    no_record: "You are a marker on this device and keep no record of this token. Check the business and keep its record first, under Check a business.",
  },
} as const;

export const RUN_SECOND = MARK_RUN_SECOND;

/** The words for why a mark was refused. Evidence problems come as a list, each in core's words. */
export function markerRefusalLine(r: MarkerRefusal): { title: string; lines: readonly string[] } {
  const R = MARKER.refusal;
  const one = (title: string) => ({ title, lines: [] });
  switch (r.reason) {
    case "retired":
      return one(R.retired(r.voidFrom));
    case "bad_token":
      return one(R.bad_token[r.failure]);
    case "other_network":
      return one(R.other_network(r.network));
    case "rule":
      return one(ruleLine(r.refusal));
    case "bad_days":
      return one(R.bad_days(400));
    case "evidence":
      return { title: R.evidence, lines: [...new Set(r.problems.map((p) => p.message))] };
    case "standing_other":
      return one(R.standing_other(r.by));
    case "already_made":
      return one(R.already_made(r.expiresAt));
    case "may_still_land":
      return one(R.may_still_land(clockTime(r.sentAt), clockTime(r.until)));
    default:
      return one(R[r.reason]);
  }
}

/** The words for a refusal of the marking rule. */
export function ruleLine(r: MarkRefusal): string {
  const L = MARKER.rule;
  switch (r.reason) {
    case "bad_checks":
      return L.bad_checks[r.failure];
    case "bad_domain":
      return L.bad_domain;
    case "app_word":
      return L.app_word(r.on, r.word);
    case "look_alike":
      return L.look_alike(r.on, r.entry, r.allowedWithOfficial);
    default:
      return L[r.reason];
  }
}

export function unmarkRefusalLine(r: UnmarkRefusal): string {
  const U = MARKER.unmark;
  switch (r.reason) {
    case "retired":
      return U.retired(r.voidFrom);
    case "already_ended":
      return U.already_ended(r.by);
    case "other_marker":
      return U.other_marker(r.by);
    default:
      return U[r.reason];
  }
}

export function adminRefusalLine(r: AdminRefusal, trusted = 0xffffffff): string {
  const A = MARKER.adminRefusal;
  switch (r.reason) {
    case "already_added":
      return A.already_added(r.voidFrom, r.voidFrom === trusted);
    case "above_height":
      return A.above_height(r.height);
    case "not_earlier":
      return A.not_earlier(r.stored);
    case "bad_token":
      return MARKER.refusal.bad_token[r.failure];
    case "other_network":
      return A.other_network(r.network);
    case "in_hold":
      return A.in_hold(r.endsAt);
    default:
      return A[r.reason];
  }
}

/** The words for how a write that reached Shield ended. */
export function outcomeLine(action: MarkerAction, o: WriteOutcome): { ok: boolean; line: string } {
  const O = MARKER.outcome;
  switch (o.kind) {
    case "done":
      return { ok: true, line: O.done[action] };
    case "unconfirmed":
      return { ok: false, line: O.unconfirmed };
    case "maybe":
      return { ok: false, line: O.maybe };
    case "not_sent":
      if (o.problem === "declined") return { ok: false, line: O.declined };
      if (o.problem === "rejected") return { ok: false, line: O.rejected };
      if (o.problem === "refused" && ["not_connected", "wrong_network", "account_changed", "busy"].includes(o.detail)) return { ok: false, line: O.wallet };
      return { ok: false, line: O.notSent };
  }
}

/** What a kept record's mark is now. */
export function keptLine(s: KeptState): string {
  const S = MARKER.kept.state;
  switch (s.kind) {
    case "awaiting_reserve":
      return s.ready ? S.awaitingReady : S.awaiting;
    case "no_mark":
      return s.mayLand ? S.noMarkYet(clockTime(s.until)) : S.noMark;
    case "replaced":
      return S.replaced(s.until);
    case "waiting":
      return S.waiting(s.mark.expiresAt);
    case "accepted":
      return S.accepted(s.mark.expiresAt);
    case "ended":
      return s.by === "holder" ? S.endedHolder : S.endedMarker;
    default:
      return S[s.kind];
  }
}

export const MARKER_PRODUCT = PRODUCT_NAME;
