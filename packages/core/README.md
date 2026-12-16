# @kalux/core

The rules of the marketplace, as plain data and pure functions: what a name is, the closed lists
people pick from, what a posting, listing or request may hold, the messages two accounts send,
the two state machines a conversation runs, and the shape of everything an account keeps in its
vault.

It is pure. Nothing here touches the network, storage, the page, the clock or randomness: a time
is an argument, and so are random bytes (`postingIdFrom`, `localIdFrom`). It imports only
`@kalux/crypto`. `src/boundary.test.ts` reads the source and fails if any of that changes.

Every function that reads something from outside (a form, a message, the chain, the vault)
returns a reason instead of throwing. Every function that changes a conversation checks what it is
given (ids, times, the number of messages) and gives back only a value the vault reader takes back.

## Modules

| File | What it holds |
|---|---|
| `product.ts` | The product's name, tagline and web address, written once |
| `names.ts` | The rule for a valid name, `parseName`, `normalizeName` |
| `reserved.ts` | The reserved words, `isReservedName`, look-alike checks between names |
| `codes.ts` | `closedList`: a list of keys with stable numeric codes |
| `vocabulary.ts` | The closed lists: kinds of account, fields of work, kinds of job, places, pay types |
| `text.ts` | Byte length, the characters refused, the kept form of text (`cleanLine`, `cleanBlock`) |
| `ids.ts` | Posting ids (31 bytes), local ids (16 bytes), message ids |
| `currency.ts` | The currency code table every program that shows money shares (0 none, 1 US dollars in cents, 2 USDCx, 3 to 255 held), what the programs accept and the forms offer today, `formatAmount` |
| `pay.ts` | A posting's pay range (type, currency, amounts) and its checks |
| `posting.ts` | `validateJobPosting`, the posting's public facts as codes and back |
| `posting_body.ts` | The posting body's bytes: `encodePostingBody`, `decodePostingBody`; a whole posting off chain: `parsePosting` |
| `posting_status.ts` | `postingStatus`: open, closed, expired or removed |
| `listing.ts` | `validateListing`: a person or business offering a service |
| `listing_body.ts` | A listing's body as bytes (headline, area, description): `encodeListingBody`, `decodeListingBody` |
| `request.ts` | `validateRequest`: someone asking for a service |
| `resume.ts` | Resume facts, their groups for selective disclosure, `validateResume` |
| `resume_disclosure.ts` | A resume committed as 64 places under one root; `discloseResume` shows chosen facts, `checkResumeDisclosure` is the reader's check (the format and what a reader learns are at the top of the file) |
| `credential.ts` | A credential's words: its kinds, each kind's fields in place order, the 8 records, `validateCredentialFacts`, `credentialFactsOf`, the id as decimal text |
| `credential_id.ts` | The lock of a worker's secret and the holder commitment made from it, the id kalux_credentials_v1 stores a credential under, `prepareCredential` (the business), the opening the worker keeps, `openDelivery`, and `recordCredentialSent` (the business records the opening it sent without keeping its seed) |
| `credential_disclosure.ts` | `presentCredential` shows chosen places; the reader's check in two steps (`checkCredentialPresentation`, pure; `judgeCredential`, over what the app read from the chain) and `credentialWords` |
| `message.ts` | Message kinds and bodies, `parseMessage`, `makeMessage`; an offer's body from terms bytes and back (`offerBody`, `offerTerms`) |
| `slots.ts` | Which of the other side's counters to read next, and what was read |
| `hello.ts` | The hello state machine |
| `application_flow.ts` | The application state machine; "accepted" comes from a record read on chain (`ACCEPTANCE_RECORDS`, `ACCEPTED_FROM`) |
| `conversation.ts` | A conversation: starting, sending, `receive`, `recordAcceptance`, keeping it |
| `applicants.ts` | A posting's applicants, the duplicate-application rule, `admitAndStart` |
| `schema.ts` | Versioned reading with migrations: `readWith` |
| `collections.ts` | Every vault collection, its parser, and `readCollection` |
| `result.ts` | `Result`, `ok`, `fail`, form problems |
| `reservation_order.ts` | Every name the admin reserves on chain, in order: the app's own 52 words, then the business list; `appReservationOrder`, `appReservationBatches`, `checkReservationOrder` (`docs/policy/RESERVED_NAMES.md`) |
| `review.ts` | A review's stars and tags, review and reply words as bytes (`packReviewWords`, `readReviewWords`, `packReplyWords`, `readReplyWords`), `validateReview`, `validateReply`, a job offer's deadline (`acceptByFor`, any whole number of days from 1 to 365) and whether a deadline read from a record counts (`deadlineCounts`) |
| `terms.ts` | The terms of a job offer (`docs/architecture/HANDOFF.md`, part 4): the three forms (`JobTerms`, `CustomerTerms`, `BusinessTerms`), their code tables, `encodeTerms`, the strict reader `decodeTerms`, the format rule for text (`readTermsText`), the hash (`termsHash`). The vectors are `terms.vectors.json`, written by `scripts/terms_vectors.py` |
| `partners.ts` | The partner apps in words (part 9): `PARTNER_APPS` (id, name, one line), `NO_PARTNER` (0, never in the table), `partnerApp`, `partnerIdsToRead` |
| `personal_details.ts` | `findPersonalDetail`: a street address, email address or phone number in public words |
| `review_vault.ts` | The `jobs` and `reviews` vault collections: `parseJobs`, `parseReviews` |
| `opportunity.ts` | An opportunity on `kalux_opportunities_v1`'s board: its closed lists (kind, direction, place, value type), the body's bytes (`packOpportunityBody`, `readOpportunityBody`), `validateOpportunity`, its facts as codes and back (`opportunityFactCodes`, `parseOpportunityFacts`), the field code, its id |
| `opportunity_vault.ts` | The `opportunities` vault collection: what this business posted, the responses it sent with their markers, the responses it admitted: `parseOpportunities` |
| `business_mark.ts` | The business mark without the chain: the token (`markToken`, `parseMarkToken`), the domain (`parseMarkDomain`), the public suffix rule (`publicSuffix`, `suffixRefusal`), the marking rule (`planMark`), reading the token file and TXT record (`checkMarkFile`, `checkMarkDns`), the evidence record and its commitment (`checkMarkEvidence`, `encodeMarkEvidence`, `evidenceCommitment`), and the words for each check |
| `public_suffix_list.ts` | The Public Suffix List's rules, pinned at one commit, as data (MPL 2.0, its notice at the top). Written by `scripts/public_suffix_list.py`, never by hand |

## Names

A name is 3 to 31 characters of `a` to `z`, `0` to `9` and the hyphen. It starts and ends with a
letter or digit and has no two hyphens in a row. 31 bytes is the most one Aleo field element carries
whole, so a name travels as one field. `normalizeName` trims and lower-cases what a person typed;
anything outside ASCII is refused, never folded, so a full-width or Kelvin-sign "kalux" cannot pass
for the real one.

**Reserved.** Nobody may register the product's name or a name that speaks for the app. The
reserved words: `kalux`, `hewn`, `admin`, `administrator`, `sysadmin`, `support`, `help`,
`helpdesk`, `helpcenter`, `info`, `official`, `security`, `team`, `staff`, `moderator`, `mod`,
`mods`, `system`, `root`, `wallet`, `shield`, `aleo`, `provable`, `verified`, `verify`, `trust`,
`safety`, `abuse`, `noreply`, `donotreply`, `postmaster`, `webmaster`, `billing`, `foundation`.
Claim words, refused as any part of a name: `admin`, `administrator`, `sysadmin`, `official`,
`verified`, `verify`, `moderator`, `mod`, `mods`, `staff`, `noreply`, `postmaster`, `webmaster`.
Sound-alikes of the product's name: `calux`, `kaluks`, `kalucks`, `qalux`.

Names are compared in a folded form: hyphens removed, digits read as the letter they look like
(`0` o, `1` l or i, `2` z, `3` e, `4` a, `5` s, `6` g, `7` t, `8` b, `9` g), `rn` read as `m` and
`vv` as `w`, and a letter repeated in a row kept once (the "light" form keeps repeats). How near
counts as too near depends on the reserved word's folded length:

| Folded length | Near means |
|---|---|
| under 5 | the light forms are equal (`r00t` is `root`; `rot` is free) |
| 5 or 6 | equal, one letter added, or two neighbours swapped (`admins`, `amdin`; `sport` and `amin` are free) |
| 7 or more | also one letter dropped, or one put for another |
| the product's name | all of those, a letter put for another only inside the word (`kalvx`, `kelux`; `kalua` is free) |

A name is reserved when it is near a reserved word or two written together; when one part between
hyphens is near a claim word, also behind `the`, `sys` or `site` (`site-admin`, `verified-pro`);
when every part is a reserved word or a filler word such as `the`, `and`, `customer` or `center`
(`customer-support`, `trust-and-safety`, `help-center`); or when one part holds the product's
name, or a run of whole parts is near it or a sound-alike (`kalux-pro`, `my-ka-lux`). A run starts
and ends on part boundaries, so `alaska-luxury-homes` is free. Other reserved words count only as
the whole name, because trades use them fairly (`ace-security-services`, `medical-billing`,
`hand-hewn-tables`). Digits at either end are also tried removed, and each form is folded both
with pairs merged first and with repeats kept once first, so `vverify` is near `verify`.

**Look-alikes.** `lookAlikeOf(name, trusted)` names the trusted name (one this account already
talks to) that a new name folds near to, so the app can warn before a person replies. Both names
are folded every way: the digit 1 as l and as i, with and without digits at either end, and with
repeats kept once both after and before `rn` and `vv` are merged, so `rivver-works` is near
`river-works`. Near means equal, or, when the shorter of the two folded forms has five letters or
more, one letter added or dropped or two neighbours swapped. The answer is the same whichever name
was changed (`river-works123` and `river-works` either way round; `team` and `steam` neither way).

## Closed lists

Every list has a key (the word code uses and storage keeps) and a numeric code (what goes on
chain). A code never changes or is reused once given; `vocabulary.test.ts` holds a snapshot that
fails if one moves. `closedList` refuses a repeated code or one above 255.

| List | Codes |
|---|---|
| Kinds of account | business 1, person 2 |
| Kinds of job | full-time 1, part-time 2, seasonal 3, contract 4, temporary 5, apprenticeship 6 |
| Places | on-site 1, remote 2, hybrid 3 |
| Pay types | not-shown 0, hourly 1, daily 2, weekly 3, monthly 4, yearly 5, whole-job 6 (the codes `kalux_jobs_v1` checks) |
| Kinds of opportunity | subcontracting 1, supply 2, partnership 3, referral 4, other 5 (`kalux_opportunities_v1`'s `Facts.kind`) |
| Opportunity directions | offering 1, seeking 2 (`Facts.direction`) |
| Opportunity places | on-site 1, remote 2, either 3 (`Facts.place`) |
| Value types | not-shown 0, whole-job 1, hourly 2, monthly 3, yearly 4, per-unit 5 (`Facts.value_type`) |
| Fields of work | none 0, general-construction 1, carpentry 2, electrical 3, plumbing 4, heating-cooling 5, roofing 6, painting 7, masonry 8, flooring 9, landscaping 10, cleaning 11, pest-control 12, home-repair 13, moving 14, auto-repair 15, trucking 16, warehousing 17, manufacturing 18, welding 19, farming 20, tree-care 21, food-service 22, catering 23, lodging 24, retail 25, health-care 26, home-care 27, childcare 28, teaching 29, beauty 30, fitness 31, pet-care 32, office 33, bookkeeping 34, legal 35, computers 36, design 37, marketing 38, photography 39, events 40, security-services 41, tailoring 42 |

`none` is for a profile that has not picked a field; a posting, listing or request must pick one.
Other short closed lists live beside the thing they describe: message kinds, application replies
(`seen`, `closed`), resume groups and fact kinds, language levels, contact methods, draft kinds,
posting statuses.

## Limits, and why

| Limit | Value | Why |
|---|---|---|
| Posting title, location | 120 bytes each | One line on a card |
| Posting description | 2,000 bytes | Room for duties, hours and how to start; whether the packed body fits the program is the chain package's check |
| Posting body | 2,280 bytes at most | 1 + 33 (key) + 6 (lengths) + 2,240 of text |
| Pay | Not shown: no amounts. Otherwise lowest 0 or more, highest at least the lowest and at least 1, in cents, at most 2^53 - 1 | The jobs program's own rule, so what the form accepts the program accepts and what the program stored reads back. The upper bound is the largest whole number JavaScript holds exactly; a u64 on chain may go higher, and such a posting reads as `bad_pay` |
| Listing headline, area | 120 bytes; description 1,500 | A card and a short page |
| Request title, area | 120 bytes; description 1,500 | The same |
| Resume | 60 facts, 12,000 bytes of text | An application carries the facts picked, as a disclosure, and must fit one hello record (the app counts the room first) |
| Text message | 4,000 bytes | A long letter, not a file |
| Notes on an application step | 2,000 bytes; offer terms 4,000 | |
| Envelope | 65,536 bytes (`MAX_MESSAGE_BYTES` in crypto) | The largest message of every kind stays under it; a test fills every field with characters JSON doubles |
| Read window | 8 counters, from the next unread one | Each counter looked at is one read of the chain |
| Gaps remembered | 64 | Older gaps are given up |
| Messages in a conversation's collection | 400 at most; 200 after `pageOut` | Then the oldest 200 move to a page that is never rewritten, so every page holds 200 |
| Conversations | 1,500; postings 200; pages 333 in all, 50 per conversation | The vault holds 2,048 collections an account |
| Opportunity title, area | 120 bytes each (the title required, the area not); description 1,500 | One line on a card, and a short page |
| Opportunity body | 1,488 bytes packed at most | The opportunities program's `BODY_BYTES` (48 fields); up to 1,487 bytes of text always fit, and the longest text, 1,747 bytes, fits only when it deflates enough |
| Opportunity value | As pay: not shown is no currency and no amounts; shown is US dollars in cents, the highest at least the lowest and at least 1, at most 2^53 - 1 | The opportunities program's `facts_ok` |
| Opportunities kept | 1,000, each with up to 16 response keys; responses sent 1,000, admitted 1,500 | Each list is in one collection, sealed again on every change |
| Applicants on one posting | 1,000 | |
| Review and reply words | 1,500 bytes of text; at most 992 bytes packed | 992 bytes is the reviews program's `TEXT_BYTES` (32 fields); up to 990 bytes of text always fit |
| Job offers kept | 1,000 made, 1,000 received; reviews written 1,000, replies 2,000 | Each list is one collection, sealed again on every change |

Byte limits are on UTF-8 after the text is in its kept form: NFC, no blank space at either end,
`\r\n` made `\n` in multi-line fields. Refused in every field, checked by code point (`text.ts`):

| Refused | Code points |
|---|---|
| Control characters | U+0000 to U+001F (a line break, U+000A, kept in a field of several lines), U+007F to U+009F |
| Direction controls | U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069 |
| The byte order mark, the line and paragraph separators | U+FEFF, U+2028, U+2029 |
| Characters that draw nothing (`isInvisible`) | U+00AD, U+034F, U+115F, U+1160, U+17B4, U+17B5, U+180B to U+180F, U+200B, U+2060 to U+206F, U+3164, U+FE00 to U+FE0F, U+FFA0, U+FFF0 to U+FFFB, U+1BCA0 to U+1BCA3, U+1D173 to U+1D17A, U+E0000 to U+E0FFF |
| Half of a surrogate pair on its own | U+D800 to U+DFFF |

`isInvisible` covers every code point Unicode 17 marks Default_Ignorable_Code_Point, except the
direction controls (refused by their own row) and the zero-width joiner and non-joiner, plus the
interlinear annotation marks (U+FFF9 to U+FFFB); a test walks the whole code space and fails if the
engine marks one that is let through. Three kinds are kept where they change how text is drawn,
and refused everywhere else:

- The zero-width joiner and non-joiner (U+200D, U+200C): refused two in a row, and where the
  characters on both sides are ASCII or the edge of the text; kept elsewhere, where emoji and
  Persian or Indic text need them.
- The variation selectors. U+FE0E and U+FE0F only after a character Unicode marks Emoji (a heart,
  the information sign), and after an ASCII one (a digit, `#`, `*`) only as a keycap, with U+20E3
  next. U+FE00 to U+FE0D only after a Han ideograph or a symbol outside ASCII (the standardized
  variants of CJK ideographs and of mathematical symbols). U+E0100 to U+E01EF only after a Han
  ideograph. Never first, never two in a row, and never after a letter but a Han ideograph or one
  Unicode marks Emoji (the information sign).
- The tag characters (U+E0020 to U+E007F): only as the flags of England, Scotland and Wales, the
  black flag, then the tags "gbeng", "gbsct" or "gbwls", then the cancel tag. Any other run of
  tags is refused, so tags, which draw nothing, cannot carry hidden words.

So "Kal" and "ux" with an invisible character between, a zero-width space, two joiners or a
variation selector, cannot pass for one word, and "555", a bare variation selector and "1234"
cannot pass for two numbers. A number written as keycaps is a different matter: see what the
personal-detail check does not find.
Which characters count as Emoji or Han is the browser's own Unicode data, so a character added to
Unicode after the browser was made reads as neither.

## The posting body

```
body = 0x01 ‖ hiringKey(33) ‖ u16be(len) title ‖ u16be(len) location ‖ u16be(len) description
```

The key is the compressed P-256 key applications are sealed to. One posting has one byte string:
the decoder refuses text that is not in its kept form, a key that is not a point, a version it does
not know, and any byte after the description. The public facts (field, kind of job, place, pay)
travel as codes beside the body (`postingFactCodes`, `parsePostingFacts`). `parsePosting(body, facts)`
reads both and applies the rule that spans them (a location unless the work is remote), so every
posting it accepts is one `validateJobPosting` accepts.

A posting's status, by `postingStatus(state, height)`: removed, then closed, then expired, then
open, the first that applies. An end height that is not a number reads as expired.

## Messages

`{ "v": 1, "id": "<32 hex>", "kind": "<kind>", "body": { ... } }`, nothing more. A message carries
no time; the order is the order this device read them in.

| Kind | Body |
|---|---|
| `text` | `text` |
| `application` | `postingId`, `name`, `note`, `disclosure` (resume facts shown under the resume's root, `resume_disclosure.ts`, or null; any object passes the body check, and the reader's check decides) |
| `application_reply` | `postingId`, `reply` (`seen` or `closed`), `note` |
| `interview` | `postingId`, `when`, `where`, `note` |
| `offer` | `postingId` (the posting the offer answers, or null outside a posting), `fields` (base64url without padding of the terms' fields, at most 5,574 characters), `letter` (text, at most 16,000 bytes). Read only when `fields ‖ u16(letter bytes) ‖ utf8(letter)` reads strictly as terms (`terms.ts`, by the format rule, not this package's text rule) and back to the same letter, so one terms byte string has one body (`docs/architecture/HANDOFF.md`, part 5). `offerBody(postingId, terms)` makes it; `offerTerms(message)` gives the bytes back |
| `decline` | `postingId`, `offerId` (the `offer` message turned down, or null), `note` |
| `withdraw` | `postingId`, `note` |
| `hello` | `name`, `accountKind`, `publicKey` (base64url, 33 bytes), `line` |
| `note` | `text`: written by this app for its own person, never sent |
| `vouch_request` | `kind` (a credential kind), `lock` (the lock of the worker's secret, base64url, 32 bytes; never the secret, and no account: the business's app makes the holder commitment from the lock and the account the conversation is with), `note` |
| `credential` | `request` (the `vouch_request` it answers), `issuerName`, `seed` (base64url, 32 bytes), `facts` (8 records, base64url); only the outer shape is checked here, `openDelivery` does the rest. The sender records it with `recordCredentialSent`, which keeps a note in its place |
| `credential_kept` | `id` (decimal text, 1 to 2^248 - 1): the worker kept that credential, so the business's app removes the seed from its `vouched` entry, if that entry is at "issued" or "delivered" (one still "saved" is not changed; the id is public once the issue lands) |
| `opportunity_response` | `poster` (the poster's address text), `opportunityId`, `name` (the responding business's name), `note` (up to 2,000 bytes, may be empty), `listing` (a listing id as decimal text, 1 to 2^248 - 1, or null). Only ever the first message of a conversation, sealed to the opportunity's response key (crypto's `sealResponse`); in a slot it is dropped as `not_expected`. `respondsTo(message, poster, id)` is the poster's check that it names the opportunity whose key opened it |

## The hello

Two accounts that have never talked each say hello. Once both have, they are connected and agree a
pair key. A hello once connected is refused: a new key never restarts a conversation.

| From | my_hello | their_hello | decline | block | unblock |
|---|---|---|---|---|---|
| stranger | requested (me) | requested (them) | | blocked (was stranger) | |
| requested (me) | | connected | | blocked (was requested (me)) | |
| requested (them) | connected | requested (them) | stranger | blocked (was requested (them)) | |
| connected | | | | blocked (was connected) | |
| blocked (was X) | | blocked (ignored) | | | X |

An empty cell is refused; `machines.test.ts` checks all 40 pairs of the eight states and five
events. Unblocking goes back to where the block was made, so a connected pair stays connected and
its slots are read again.

`receiveHello(conversation, hello, from, at)` takes the address that sent the record. A hello from
another address than the one the conversation is with, under another name, or under a reserved
name is dropped. While the other side's first hello waits, the same key again is a duplicate and a
different key is refused (`key_changed`): the pair key is agreed with the first (`theirHello`).

## An application

| From | Action | By | To |
|---|---|---|---|
| drafted | send | applicant | sent |
| sent | seen | business | seen |
| sent, seen, interview | interview | business | interview |
| sent, seen, interview, offered | offer | business | offered |
| sent, seen, interview, offered | decline | business | declined |
| interview, offered | decline | applicant | declined |
| sent, seen, interview, offered | withdraw | applicant | withdrawn |
| sent, seen, interview, offered | close | business | closed |

Accepted, declined, withdrawn and closed are final for messages. Everything else is refused, and
`machines.test.ts` checks all 126 triples of state, action and role.

**Accepted comes from the chain.** No message accepts an offer: the acceptance is `accept` or
`accept_extended` of `kalux_reviews_v1` (`docs/architecture/HANDOFF.md`, part 5), and each side
learns of it from its own private record, the acceptor from its review ticket and the business from
`JobAccepted` (`ACCEPTANCE_RECORDS`). `recordAcceptance(conversation, record)` moves the
application to "accepted" from any state but the draft (`ACCEPTED_FROM`), a final one too, since an
offer cannot be withdrawn on chain; reading it again changes nothing; the other side's record is
`wrong_record`. Matching the record to its conversation and its terms to an `offer` message is the
caller's. `machines.test.ts` checks all 36 triples of state, record and side.

**Offers.** An `offer` message in a conversation that began with an application names that posting
and moves it to "offered"; in one that began with a hello it names no posting and moves nothing,
and an offer outside a posting is refused in an application's conversation (`wrong_posting`). Each
side keeps the id of the latest offer (`lastOfferId`). An applicant's decline of an offer names it;
any other decline names none. A received decline is taken whatever offer it names: a no to an
earlier offer is still a no.

**Crossing.** The two sides act without waiting for each other. When a step arrives that its
sender's role may take but this side's state refuses (a "closed" reply that arrives after the
acceptance was read on chain), it is kept with `conflict` (`crossed`), moves nothing, and `receive`
reports a conflict, so the app can show both people that their actions crossed. A step the
sender's role never takes (an offer from the applicant) is dropped.

**One application, one conversation.** Every application carries the applicant's one-time public
key. An application whose key is already on the posting's list is the same application handed in
again, and is answered with the conversation it started (`admitApplication` says `duplicate`). The
same name with a new key is the same person applying again (`repeat`), shown beside the first.
`admitAndStart(list, opened, start)` is the one call for an application just opened: it checks the
list, makes the conversation and adds the applicant together. The conversation tracks the posting
the parcel was opened under; an application whose body names another is refused, as is one whose
name differs from a name the caller already knows or is reserved.

## Receiving

The other side writes in slots numbered from 0. `receive` takes what one slot held and says what it
did:

| Outcome | Meaning |
|---|---|
| `added` | Kept, and the state machine moved |
| `conflict` | Kept and marked, nothing moved: the two sides' steps crossed |
| `duplicate` | A slot already read, or a message id already held |
| `not_yet` | Past the window; read when the window gets there |
| `needs_page_out` | The conversation is full; nothing changes until `pageOut` |
| `dropped` | The slot is used up and nothing is kept, with the reason |
| `bad_counter` | Not a counter; nothing changes |
| `bad_time` | The time given is not one; nothing changes |

A lost message does not stall the rest: the window moves with what arrives and the missing counter
is kept as a gap to look at again. A malformed message uses up its slot.

## Vault collections

| Name | Holds | Rewritten when |
|---|---|---|
| `profile`, `settings`, `hidden`, `resume` | Small things the person edits | They edit them |
| `keys` | Every secret, by purpose | A key is made |
| `conversations` | One short line per conversation | Any message (its time and unread count) |
| `conversation.<id>` | One conversation and up to 400 of its newest messages | A message in it |
| `conversation.<id>.<n>` | Page n of its older messages | Never, once written |
| `postings` | This business's postings | A posting is made |
| `applicants.<ref>` | Who applied to one posting | Someone applies |
| `applications` | This person's applications and applied markers | They apply |
| `drafts` | Unsent work | It is edited |
| `setup` | Where the account stands in its setup steps: the recovery choice, the linked Shield account, what was put off | A step is taken |
| `jobs` | Job offers this business made (with each offer's nonce, `about`, kind, partner id and terms bytes, kept before Shield is asked) and job offers this account received; version 2 | An offer is made, read or accepted |
| `reviews` | Reviews this account wrote, by job id, and replies this business sent, one per job and revision | A review or reply is written, revised or withdrawn, or seen on chain |
| `credentials` | A worker's asks for credentials (each with its secret) and the credentials kept (each opening and its id); 40 together at most | They ask, or keep one |
| `vouched` | The credentials this business issued: the records, root, id, the lock the ask carried and the holder commitment made from it, the seed until the worker kept the opening, and the stage; 500 at most | It vouches, or the worker keeps one |
| `opportunities` | The opportunities this business posted (id, title, when), the responses it sent (poster, id, conversation, when) with a responded marker for each, and the responses it admitted (conversation, opportunity, the sending account, the name it carried and the height it was checked at) | It posts or edits one, responds, or admits a response |

`keys` holds, by purpose: the marker secret, P-256 pairs for hiring (by posting) and for hellos (by
conversation), pair keys, fact seeds, and the ML-KEM seeds (64 bytes) that make the post-quantum
half of a hybrid key: `kemHiring` beside a posting's hiring pair, `kemHello` beside a hello's pair
until its answer is in. A `keys` collection written before the ML-KEM seeds reads as having none.
It also holds the response keys of this business's opportunities, by opportunity id: `opportunity`
(P-256 pairs) and `kemOpportunity` (ML-KEM seeds), each a list of every key the opportunity ever
had, oldest first, the n-th of each list making one key, up to 16. Both or neither, naming the
same opportunities with lists of the same length; a `keys` collection written before them reads
as having none.

Split this way, a new message rewrites its own conversation and the index (one collection of short
lines, up to 1,500 of them), never the keys or the other conversations; the vault also seals its
head again on every write. Every collection carries `v`. `readCollection(name, raw)` parses strictly and
answers `damaged`, `unknown_version`, `newer_version` or `unknown_name` rather than throwing. A
conversation or page kept under another's name reads as damaged. Every collection is at version 1
but `resume` and `jobs`, at version 2. `resume` gained the commitment (the reference of its seed in
`keys.factSeeds` and the place of each fact), and a version 1 resume reads as version 2 with none
yet. `jobs` gained the members of the hand-off (`docs/architecture/HANDOFF.md`, part 12), some left
empty until the slices that fill them; its version 1 was never written on a real build and reads
as `unknown_version`, with no migration. `readWith` runs migrations from older versions, and never
writes back.

## Credentials

A business's statement about work a person did for it, a licence or a skill it stands behind
(the program is `kalux_credentials_v1`). A
credential is 8 places committed with crypto's `commitFacts` under a seed made for it alone: place
0 the header (`credential_header`: the kind and the expiry its issuer wrote, or ""), then the
kind's fields in a fixed order, one per place (`credential_field`: its name and value, "" when
left empty), then blanks. An empty field is a field record, not a blank, so a reader shown an
employment's empty `to` reads "still employed when issued, at block H"; a blank is never shown.

| Kind | Places 1 to 7 |
|---|---|
| `employment` | role, from, to, place, hours (a kind of job), summary (1,000 bytes) |
| `contract` | work (what was done), from, to, place, summary |
| `licence` | name, number, issued, summary |
| `skill` | skill, level (`beginner`, `competent`, `proficient`, `expert`), summary |

Pay is not a field. The words are fixed at issue: to record an end date, the business replaces the
credential and issues a new one. An end before its start is refused by the form, by
`prepareCredential`, by an opening and by `vouched` (all through `credentialFactsOf`), and by a
reader shown both months.

- **The lock**: `taggedHash(CREDENTIAL_SECRET, secret)`, the secret 32 random bytes the worker's
  app makes for one ask and keeps. The `vouch_request` carries the lock, never the secret, and
  names no account.
- **Holder commitment**: `taggedHash(CREDENTIAL_HOLDER, utf8(the worker's address), lock)`. The
  business's app makes it (`prepareCredential`, `holderFromLock`) from the lock and the account
  its conversation is with, which the signed hello named. So the commitment names the account the
  business's app saw, not one the asker chose: a secret's holder on another account cannot show
  the credential as issued to that account (`other_holder`). The worker's app and a reader make
  the same commitment from the account and the secret (`holderCommitment`).
- **Id**: the first 31 bytes of `taggedHash(CREDENTIAL_ID, utf8(the issuer's address), the holder
  commitment, the root)`, read as a little-endian number, so below 2^248. kalux_credentials_v1
  stores the entry under `{ issuer: the signer, id }` and never computes the id; the program
  refuses 0. An address goes in as its one text form (`aleo1` and 58 lower-case characters). This
  package checks that shape only and refuses anything else before hashing; the checksum is
  chain's `isAddress`, which the app must run on a presentation's issuer and on a bound subject
  before it reads the chain or calls `judgeCredential` (see Known limits). No account vouches for
  itself: `prepareCredential` and an opening refuse an issuer that is its own subject.
- **The opening** (`kalux-credential`, `v` 1): the issuer, its name, the worker's account and
  secret, the seed and the 8 records, kept in the worker's `credentials`. Whoever holds the seed
  can show any fact. This package keeps the business's seed in one place, its `vouched` entry,
  and `vouchedAfterKept` removes it there when the worker's `credential_kept` arrives for an
  entry at "issued" or "delivered". "Issued" counts because a device restored from a file saved
  before the delivery holds the entry at that stage while another device delivered it. An entry
  still "saved" (not seen on chain) is not changed, nor one already kept. The id is public once
  the issue lands, so the message could come before the opening was sent; that worker then never
  gets one, which only the worker's own app could cause and only the worker loses. The
  `credential` message the business sent also carries the seed: `recordCredentialSent` records
  it as a note under the same message id, so the seed and the records never reach the
  conversation's collection or its pages. `recordSent` would keep the whole message, so the app
  must not use it for a `credential`. The sealed envelope waiting to be sent, and anything else
  the app holds, is the app's to clear once the send is confirmed; that is not built here.
- **A presentation** (`kalux-credential-shown`, `v` 1): the issuer, its name, the holder
  commitment, the root and the places shown with their salts and 3-step paths, place 0 always
  among them; never the seed. `bound` (the worker's account and secret) is added inside an
  application or a conversation, and for a copy only when the worker turns it on; without it a
  presentation names nobody.
- **The reader's check**: `checkCredentialPresentation` refuses the whole presentation for a wrong
  format, a member it does not know (a seed included), text past 16,000 characters, text that is
  not what `JSON.stringify` writes of it (a member given twice, a number or a letter written
  another way, blank space inside), place 0 not shown, nothing but place 0 shown, a place or a
  record shown twice, anything that does not lead to the root, a place that does not hold its
  field, an end shown before the start shown, or `bound` that does not make the holder
  commitment. The app reads the chain and `judgeCredential` refuses when there is no entry under
  `{ issuer, id }`, when its name key is not the given name's, or when the entry is not one the
  program can store (a status other than 1, 2 or 3, a height that is no u32, a change before the
  issue, an active entry whose two heights differ); it reports the status and its block,
  who holds the name now, who the credential was issued to (set apart when bound to another
  account than the sender, or not bound where the app always binds), a business subject, a
  look-alike name, the admin's account or reservations, and the expiry. Whether an expiry has
  passed is yes, no or unknown: without this month as "YYYY-MM" (null, a full date, a year
  outside 1900 to 2100) the report says `passed: null` and the words say the page cannot tell,
  never that it has not passed. `credentialWords` says it:
  "`<name>` says:" before the facts, "This is `<name>`'s word, no more." after them, and never that
  anything is checked as true.

Known answers for the lock, the holder commitment, the id and one whole credential are in
`credential.test.ts`. `scripts/credential_known_answers.py` derives them without this package or
any other, on a BLAKE3 written out from its specification; `--check` compares its values with the
test file.

## Known limits

- Look-alikes: one letter put for another outside the folds (`l` for `i`, `m` for `n`) is not
  found. The folds cover what a font makes ambiguous, not every typo.
- Reserved names: one letter put for another in a word of five or six folded letters is not
  found (`admim`, `sypport`), because too many fair words sit one letter from short ones
  (`stuff` from `staff`). Reserved words other than claim words count only as the whole name or
  beside filler words.
- The name in an application, and the name and kind of account in a hello, are what the sender
  wrote. Whether the sending account holds that name and kind on `kalux_names_v1` is for the app
  to check, against the signer the letters program writes into a hello's record
  (`app/src/messages`, `app/src/apply`); this package checks only that a hello comes from the
  address the conversation is with.
- Whether a name is reserved is checked when a hello or an application arrives, not when a stored
  message is read back, so a later change to the list never damages a kept conversation.
- A gap older than the 64 kept is given up; its message, if it ever comes, is not read.
- A job's end is checked to come after its start only in a person's own resume
  (`validateResume`), not in facts that arrive in an application.
- A duplicate message id is found only among the messages a conversation still keeps, not in its
  pages.
- The posting body's size after compression is the chain package's to check.
- Counting pages across all conversations, against the 333 the vault has room for, is the app's:
  this package reads one collection at a time.
- An address is checked for its shape only (`aleo1` and 58 lower-case bech32 characters), never
  its checksum: this package has no bech32m. A string of the right shape that is no account is
  hashed into a holder commitment or an id like any other. The app must run chain's `isAddress`
  on a presentation's issuer and bound subject before reading the chain or calling
  `judgeCredential`; nothing here does it.
- A holder commitment names the account the business's app was talking to only when that app is
  this one. A business that changes its own app can make a secret of its own and issue a
  credential to any account, the worker's or another, without that account asking; "Issued to
  the account that sent it" means the commitment opens to that account, not that the account
  asked for it.
- The business's seed is removed from `vouched` and kept out of its conversation only when the
  app records the sent opening with `recordCredentialSent`. `recordSent` accepts a `credential`
  and would keep its seed. The outbox and the sealed envelope are outside this package.
- An end before its start is refused wherever a credential's 8 records are read together, and by
  a reader shown both months. A reader shown only one of the two cannot tell.
- An opportunity's amounts are a u64 on chain; this package reads and writes them up to
  2^53 - 1, and an opportunity with a larger one reads as `bad_value`.
- An opportunity keeps 16 response keys at most. The program lets `update` replace the key any
  number of times; refusing a 17th replacement is the app's.
- The caps allow 16,000 response keys in all (1,000 opportunities, open or closed, with 16 keys
  each), and the poster's app tries every key it holds on each hello under its lookup id: about 35
  seconds at crypto's measured 2.2 ms a key (`../crypto/README.md`, "Trying every key, measured").
  Nothing here orders the keys or bounds how many are tried on one hello; that is the app's.
- A responded marker stops an honest app responding twice to one opportunity. Nothing enforces
  it: another app, or this one on a device without the vault copy, can respond again, and the
  poster sees the second response beside the first.

## Reviews

A review is written with a ticket the reviews program (`kalux_reviews_v1`, not deployed yet) gives
an account that accepted a job offer from a business. Everything in it is public for good. The page's words for
it are "From an account that accepted a job offer from this business": that is all a review
proves.

**Stars** are a whole number from 1 to 5, as the program checks. **Tags** are one byte, a bit
each; the bits never move once given:

| Bit | Tag |
|---|---|
| 0 | `on-time`: On time |
| 1 | `tidy`: Left things tidy |
| 2 | `clear-communication`: Communicated clearly |
| 3 | `fair-price`: Fair price |
| 4 | `good-work`: Good work |
| 5 | `would-hire-again`: Would hire again |
| 6, 7 | Not given yet |

The program does not check the tag byte. This app writes only bits of the list (`tagsToByte`);
a reader ignores bits it does not know (`tagsFromByte`), so a later version can add a tag.

**Words**, a review's and a reply's alike:

```
words   = (no bytes)                     no words: a rating alone; a review only, never a reply
        | pack(0x01 ‖ text UTF-8)        crypto's pack: 0x00 ‖ bytes stored, or
                                           0x01 ‖ u32be(len) ‖ deflate-raw(bytes), when shorter
```

The text is in its kept form, several lines, at most 1,500 bytes, with no personal detail
(below). Packed, it must fit 992 bytes (`REVIEW_TEXT_BYTES`): up to 990 bytes of text always fit
stored, longer text only when it deflates to 992 bytes or fewer (`packReviewWords` says
`too_long` otherwise). The program holds them as `Text { length: u16, words: [field; 32] }`; the
chain package cuts the bytes into fields. Reading refuses anything this app would not write from
some text, and words holding a personal detail as `personal_detail`, so a page can say why it
shows a gap. Another encoder's deflate stream for the same text reads the same.

**A job offer's deadline** (`accept_by`) is a whole day (a multiple of 28,800 blocks) any whole
number of days from 1 to 365 ahead: `acceptByFor(height, days)` gives the first whole day at least
that many days after the height, so at most 10,540,799 blocks ahead for 365. The offer form still
offers 7, 14 or 30 (`OFFER_DAYS`) until it asks for the days (`docs/architecture/HANDOFF.md`,
slice H7). A deadline read from a record counts (`deadlineCounts`, part 5, check 7) when it is a
whole day and less than 366 days (10,540,800 blocks) ahead of the height read; one already passed
still counts. A review can be written up to 365 days of blocks after the deadline
(`reviewOpenUntil`). `MAX_ACCEPT_BY` (4,284,455,295) is the program's, so the window cannot pass
a u32; this app sets nothing past `LAST_ACCEPT_BY`, the whole day before it.

## The terms of a job offer

The words of an offer are one byte string, published for partner apps to read
(`docs/architecture/HANDOFF.md`, part 4, is the format; `terms.ts` builds it). **The fields are
not frozen:** they wait on Joshua's read of part 4 (part 14, question 2) and may change until an
offer has been sent on a live build. No page writes or reads terms yet: the offer form and the
acceptor's check come with later slices.

```
terms = format (01) ‖ kind (1 a job, 2 customer work, 3 business to business) ‖ salt (32 bytes)
        ‖ the kind's fields, every one present, in part 4's order
        ‖ letter (u16 length, 0 to 16,000 bytes of UTF-8)
terms hash = the first 31 bytes of SHA3-256( utf8("KALUX::TERMS::v1") ‖ terms ), little-endian
```

`decodeTerms` refuses exactly what part 4's "Reading is strict" lists, each with its own reason
(`TermsFailure`), and nothing else, so one byte string has one reading. Its text rule is the
format rule's code point lists alone: UTF-8 is decoded by hand and nothing calls the engine's
normaliser, white-space list or character classes (`terms.test.ts` reads the source to hold that),
so two readers on different engines agree on the same bytes. `encodeTerms` writes the bytes and
reads them back, so it never gives bytes a reader refuses; it does not normalise (the form applies
core's text rule first). The salt is an argument: this package draws nothing. A hash of 0 means
draw another salt. The tag is crypto's `TAGS.TERMS` (`TERMS_TAG`), registered there with the
export's two; the export itself, which carries these bytes to a partner app, is crypto's
(`packages/crypto/README.md`, "The hand-off export").

The `offer` message carries the terms cut in two: the fields (the bytes before the letter's
length, at most 4,180, `TERMS_FIELDS_MAX_BYTES`) and the letter as text. `splitTerms` cuts them;
`joinTerms` rebuilds `fields ‖ u16(letter bytes) ‖ utf8(letter)`, reads it strictly and refuses a
split other than the one the bytes give (`letter_mismatch`).

`scripts/terms_vectors.py` derives the three vectors, the 34 byte strings a reader must refuse
(with the reason) and the two it must read from part 4 alone, on Python's own SHA3-256, and writes
`src/terms.vectors.json`; `--check` (in CI) fails when the file or the values printed in part 4
differ from what it derives.

**The partner apps** (`partners.ts`, part 9) are a table of words: an id, a name and one line. The
truth is the reviews program's `partners` mapping; 0 means no partner app and is never in the
table. The first entry is id 1, the bookkeeping and payroll app part 9 names. The app names a
partner in words only, and reads the mapping for every id in the table whatever an offer names.

## Personal details in public words

`findPersonalDetail` looks for a street address, an email address and a phone number, and
`validateReview`, `validateReply`, `packReviewWords`, `packReplyWords` and the readers refuse
words that hold one. It finds common written forms: `name@domain.tld` (spaces around the @
allowed), the at and dot spelled out (`name at domain dot com`, `name (at) domain (dot) com`);
phone numbers of 8 to 15 digits after a `+`, of 10 to 15 digits, or of 7 to 9 in the groups
numbers are written in (`555-1234`, `612 345 678`), with a space allowed beside a dot, hyphen or
slash between groups (`555 - 123 - 4567`), but not dates, two years or an amount after a
currency sign; a house number, up to three words and a kind of street (`12 Alder Street`, `5 Oak
Way`, `40 rue du Bac`), a street then its number (`Hauptstrasse 5`, `Calle Mayor 12`), and an
apartment, suite or post office box with a number. The problem it gives names the words it read,
as they were written.

The finders read a folded copy of the words, so a detail typed another way is still found: a
no-break space or a narrow one is a space; an en dash, a figure dash or a minus sign is a hyphen;
the digits of any script, and fullwidth letters, digits and signs, are their plain forms (NFKC);
and characters that draw nothing (a variation selector, a zero-width joiner) are left out. Only
the copy is folded: the words themselves are kept and sent as written.

The check runs when words are written (the forms), each time they are packed to send, and when
words are read off chain. The `reviews` vault collection does not run it: it keeps words by
their shape only (kept form, size, no refused character), so a later version that finds more
never makes a kept review or reply unreadable. Words kept by an earlier version may then hold a
detail this version finds; packing them to send refuses them (`personal_detail`).

**It is a check that finds common forms, not a guarantee.** It does not find:

- a number or an address written out in words ("five five five, one two three four");
- a phone number of fewer than 7 digits, of 7 to 9 digits in an unusual grouping, of two groups
  with a space beside their separator ("555 - 1234", which reads as a range), or split over
  lines;
- a phone number written as keycaps (each digit followed by U+20E3, with or without U+FE0F
  before it), or with U+2800, the blank Braille pattern, which draws as a space, between its
  groups;
- a street address without a house number before the street ("Main Street"), or one whose
  street is a plain English word in lower case ("12 old mill road");
- an email address spelled out in a form not listed above, or with an uncommon ending after a
  bare " at ";
- a detail written with letters that only look alike (a letter O for a zero, a letter of
  another script inside "street").

And it refuses some fair words: a number, then words, then "street" or "avenue" ("3 best street
tacos"); a website after " at " ("found them at example.com", "met them at kalux.app", read as
an email address); a 3-4 digit pair ("450 1200", "450-1200"); and three or more short groups of
digits, such as "10/10/10/10", sizes ("100 - 200 - 300") or an invoice number such as
2026-12-04-001. The writer puts them another way. A determined writer can always get a detail
past it: the review page must say so (it is not built yet), and `remove` in the reviews program,
once deployed, is what stands behind it.
## The business mark

A mark is a marker's public statement that, at one block, it checked facts about the business
account holding a name (`kalux_marks_v1`, being built, will store it; this package has what needs
no chain). The format is at the top of `business_mark.ts`.

**The token.** One line, `kalux-mark v1 network=<testnet|mainnet> name=<name> account=<aleo1...>`,
published as a line of `https://<domain>/.well-known/kalux.txt` or as a TXT record at
`_kalux.<domain>`. `parseMarkToken` takes only the exact line `markToken` writes. The file check
takes a file only when every line is a token line ("\n" or "\r\n" between them, one line break
allowed at the end, 4,096 bytes at most) and one is the expected line; an HTML page or a page any
address answers with is refused. The DNS check reads what `dig +short TXT` printed, joining the
quoted strings of one record, with the same rule per record. The address in a token is checked
for its shape here; chain's `isAddress` also checks its checksum and point.

**The domain.** Lowercase ASCII, 4 to 253 bytes, at least two labels of 1 to 63 of `a` to `z`,
`0` to `9` and the hyphen, no hyphen at a label's ends, no ACE prefix but `xn--`, no trailing dot,
no all-digit last label. An `xn--` label is kept and shown as ASCII, never decoded.

**The public suffix rule** (the mark design's D16). A mark's domain must be exactly a registrable
domain whose public suffix is in the list's ICANN section, by the list's own algorithm over both
sections: `acme.github.io` (a shared host), `github.io` (a suffix itself), `shop.acme.com` (a
subdomain) and a top label the list does not hold are refused. The list is pinned at commit
`ac5bc7fb4ad642a1911190bed1d4d059e7db1ed0` of the list's repository
(`https://raw.githubusercontent.com/publicsuffix/list/ac5bc7fb4ad642a1911190bed1d4d059e7db1ed0/public_suffix_list.dat`;
SHA-256 of the file
`6453d03fd10fc2eff28442cb5dd72371111d173f61c2eb618d23c5a080d630a0`, read 2026-12-05): 6,953 ICANN
and 3,592 private rules, Unicode rules written as their `xn--` form. It is never read from the
network; the index over it is built on first use. Moving the pin is a pull request of its own.

**The marking rule.** `planMark` is what a marker's page runs before any write: a valid name and
account, never the marker's own; checks that follow the program's rule, only bits with words, and
a domain check always (D2 a); the domain and the suffix rule; and neither the name nor the
domain's first label matching the business list (`businessMatch`), unless the official-domain
check (4) is set and both are exact forms on one organisation's line of the list
(`bank-of-america` with `bofa.com`). Before that, neither may match the app's own reserved words
(`reservedMatch`: `kalux-official`, `verified-by-kalux`, `admin`), so no label reads as the app
speaking. One case is left to the business rule alone: a name and a first label that are exact
forms on one organisation's line. Five listed organisations read near an app word (`truist` is one
letter from `trust`; also Trust Wallet, Shield Wallet, E-Verify and the Aleo Foundation), and they
pass with check 4 like any other on the list; a test holds the eight forms this covers. A reserved
word on no line of the list has no exemption: no mark for a name the admin kept (`kalux`) or for a
domain whose first label is a reserved word (`aleo.org`). Whether such a word with check 4 should
pass is not decided. The name's key is chain's to compute from the name.

**The evidence.** The marker's record of one check, kept in the marker's vault as a plain object
(`MarkEvidence`, version 1): network, name, account, marker, checks, domain, height, the file read
(address, status, the one redirect to `www.` with its status, text) with bit 1, the DNS read (name,
2 to 4 resolvers and each answer) with bit 2, the register entry with bit 8 (and only then), the
contact and notes. Each resolver is named in its kept form, and two names that differ only in
case are one resolver. `checkMarkEvidence` gives back a plain copy of what it checked, and the
bytes are made from that copy. It does not ask the suffix list or the name lists: those move, and
a later copy must not make a kept record unreadable, so `planMark` is the rule before a write and
the words below are the rule on screen. Its bytes are crypto's canonical record, kind
`mark_evidence`; they carry no version of their own, so a version 2 record takes a new tag or
kind. On chain only

```
evidence = the first 31 bytes of SHA3-256( utf8(tag(MARK_EVIDENCE)) || salt(32) || record ),
           read as a little-endian unsigned integer
```

The salt is 32 random bytes the caller makes and keeps with the record. `scripts/mark_evidence_vectors.py`
derives the three test vectors on its own (a redirect and two resolvers; a mainnet record with
three checks; no domain, with text outside ASCII).

**The words.** One sentence per check bit, each starting "A marker named by the Kalux admin";
the label "Domain checked: <domain>", a second line "Judged the organisation's own domain" with
bit 4, "Found in a business register" for bit 8 alone; what a mark does not mean; the line for a
name the admin kept for an account. None says "verified", "trusted", "safe" or "official". A
mark's domain is whatever its marker wrote, so `markCheckSentences` and `markLabel` read it again
and give nothing unless the checks follow the program's rule and the domain parses, passes the
suffix rule and has a first label that matches no reserved word of the app (or, with check 4, is
an exact form of the business list, as in `planMark`). A page that shows a mark therefore loads
the pinned list.

**The commands.** `markCheckCommands` gives three, in the order shown: `curl` for the file at the
bare domain, `curl` for the file at its `www.` address (the one redirect a marker follows), and
`dig` for the TXT record. Each `curl` follows no redirect, takes HTTPS only, and prints the status,
the address read and where a redirect points, which is what a marker writes into the record.
Beside them: "If the first command prints 301, 302, 307 or 308, run the second." It gives nothing
for text that is not a mark's domain, since the text goes into a command line.

## An opportunity

A business-to-business posting on `kalux_opportunities_v1`'s board (not deployed yet). All of it
is public: the poster's name and account, the facts, the field it is for, the words and the
response key.

```
text = 0x01 ‖ u16be(len) title ‖ u16be(len) area ‖ u16be(len) description
body = pack(text)    crypto's pack: stored or deflate-raw, whichever is shorter; at most 1,488 bytes
```

The text is canonical (the decoder refuses text not in its kept form, a version it does not know
and any byte after the description); the packing is not, and another encoder's deflate reads the
same. `packOpportunityBody` says `too_long` when the text does not pack into 1,488 bytes;
`readOpportunityBody` never throws on what it reads off chain.

The facts travel as codes beside the body, in the order of the program's `Facts`: kind,
direction, place, value type, currency, lowest value, highest value (`opportunityFactCodes`,
`parseOpportunityFacts`). The value rule is the program's `facts_ok`: value type 0 takes currency
0 and both amounts 0; value types 1 to 5 take an accepted currency (`currency.ts`: US dollars,
code 1; USDCx, code 2, is held and refused), the highest at least the lowest and at least 1. The
field of work is `post`'s `field_of_work`, 0 for any field (`opportunityFieldCode`,
`parseOpportunityField`). An opportunity is open for 1 to 30 days (`isOpportunityDays`); a
business holds 10 open while the admin has not set another cap. Its id is a posting id's shape
(31 bytes, not all zero, the program's `id: field`); ids are per account, so the poster's account
and the id together name one opportunity. The 31 bytes are the field read little-endian, as
chain's `postingIdToField` and `fieldToPostingId`.

A response is an `opportunity_response` message sealed to the opportunity's response key (crypto's
`sealResponse` and `openResponse`, `../crypto/README.md`, "Responding to an opportunity").

## Not here

Keys and sealing (`@kalux/crypto`), storage (`@kalux/vault`), reading and writing the chain, the
wallet, and screens. Program and function names are in the chain package's program table.
