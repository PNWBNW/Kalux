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
| `pay.ts` | A posting's pay range and its checks |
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
| `message.ts` | Message kinds and bodies, `parseMessage`, `makeMessage` |
| `slots.ts` | Which of the other side's counters to read next, and what was read |
| `hello.ts` | The hello state machine |
| `application_flow.ts` | The application state machine |
| `conversation.ts` | A conversation: starting, sending, `receive`, keeping it |
| `applicants.ts` | A posting's applicants, the duplicate-application rule, `admitAndStart` |
| `schema.ts` | Versioned reading with migrations: `readWith` |
| `collections.ts` | Every vault collection, its parser, and `readCollection` |
| `result.ts` | `Result`, `ok`, `fail`, form problems |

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
| Conversations | 1,500; postings 200; pages 336 in all, 50 per conversation | The vault holds 2,048 collections an account |
| Applicants on one posting | 1,000 | |

Byte limits are on UTF-8 after the text is in its kept form: NFC, no blank space at either end,
`\r\n` made `\n` in multi-line fields. Refused in every field, checked by code point: control
characters, direction overrides, the byte order mark, the line and paragraph separators, and
characters that draw nothing (the soft hyphen, zero-width space, word joiner and invisible
operators, the combining grapheme joiner, the Hangul and Khmer fillers, the Mongolian selectors,
the interlinear annotation marks, and tag characters outside a flag emoji such as England's). The
zero-width joiner and non-joiner are refused between two ASCII characters and kept elsewhere,
where emoji and Persian or Indic text need them. So "Kal" and "ux" with an invisible character
between cannot pass for one word.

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
| `offer` | `postingId`, `terms` |
| `accept` | `postingId`, `offerId` (the offer accepted), `note` |
| `decline` | `postingId`, `offerId` (the offer turned down, or null), `note` |
| `withdraw` | `postingId`, `note` |
| `hello` | `name`, `accountKind`, `publicKey` (base64url, 33 bytes), `line` |
| `note` | `text`: written by this app for its own person, never sent |
| `vouch_request` | `kind` (a credential kind), `lock` (the lock of the worker's secret, base64url, 32 bytes; never the secret, and no account: the business's app makes the holder commitment from the lock and the account the conversation is with), `note` |
| `credential` | `request` (the `vouch_request` it answers), `issuerName`, `seed` (base64url, 32 bytes), `facts` (8 records, base64url); only the outer shape is checked here, `openDelivery` does the rest. The sender records it with `recordCredentialSent`, which keeps a note in its place |
| `credential_kept` | `id` (decimal text, 1 to 2^248 - 1): the worker kept that credential, so the business's app removes the seed from its `vouched` entry, if that entry is at "delivered" |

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
| offered | accept | applicant | accepted |
| sent, seen, interview, offered | decline | business | declined |
| interview, offered | decline | applicant | declined |
| sent, seen, interview, offered | withdraw | applicant | withdrawn |
| sent, seen, interview, offered | close | business | closed |

Accepted, declined, withdrawn and closed are final. Everything else is refused, and
`machines.test.ts` checks all 144 triples of state, action and role.

**Offers.** Each side keeps the id of the latest offer (`lastOfferId`). An accept names the offer it
accepts, and the business takes it only when that is its latest offer. An applicant's decline of
an offer names it; any other decline names none. A received decline is taken whatever offer it
names: a no to an earlier offer is still a no.

**Crossing.** The two sides act without waiting for each other. When a step arrives that its
sender's role may take but this side's state refuses (an accept crossing a "closed" reply), or an
accept of an offer that is not the latest, it is kept with `conflict` (`crossed` or
`stale_offer`), moves nothing, and `receive` reports a conflict, so the app can show both people
that their actions crossed. A step the sender's role never takes (an offer from the applicant) is
dropped.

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
| `credentials` | A worker's asks for credentials (each with its secret) and the credentials kept (each opening and its id); 40 together at most | They ask, or keep one |
| `vouched` | The credentials this business issued: the records, root, id, the lock the ask carried and the holder commitment made from it, the seed until the worker kept the opening, and the stage; 500 at most | It vouches, or the worker keeps one |

`keys` holds, by purpose: the marker secret, P-256 pairs for hiring (by posting) and for hellos (by
conversation), pair keys, fact seeds, and the ML-KEM seeds (64 bytes) that make the post-quantum
half of a hybrid key: `kemHiring` beside a posting's hiring pair, `kemHello` beside a hello's pair
until its answer is in. A `keys` collection written before the ML-KEM seeds reads as having none.

Split this way, a new message rewrites its own conversation and the index (one collection of short
lines, up to 1,500 of them), never the keys or the other conversations; the vault also seals its
head again on every write. Every collection carries `v`. `readCollection(name, raw)` parses strictly and
answers `damaged`, `unknown_version`, `newer_version` or `unknown_name` rather than throwing. A
conversation or page kept under another's name reads as damaged. Every collection is at version 1
but `resume`, at version 2: it gained the commitment (the reference of its seed in `keys.factSeeds`
and the place of each fact), and a version 1 resume reads as version 2 with none yet. `readWith`
runs migrations from older versions, and never writes back.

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
  entry at "delivered" (at any other stage the message changes nothing, since the id is public
  from the moment the issue lands and the message could come before the opening was sent). The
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
- Counting pages across all conversations, against the 336 the vault has room for, is the app's:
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

## Not here

Keys and sealing (`@kalux/crypto`), storage (`@kalux/vault`), reading and writing the chain, the
wallet, and screens. Program and function names are in the chain package's program table.
