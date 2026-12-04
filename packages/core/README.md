# @kalux/core

The rules of the marketplace, as plain data and pure functions: what a name is, the closed lists
people pick from, what a posting, listing or request may hold, the messages two accounts send,
the two state machines a conversation runs, and the shape of everything an account keeps in its
vault.

It is pure. Nothing here touches the network, storage, the page, the clock or randomness: a time
is an argument, and so are random bytes (`postingIdFrom`, `localIdFrom`). It imports only
`@kalux/crypto`. `src/boundary.test.ts` reads the source and fails if any of that changes.

Every function that reads something from outside (a form, a message, the chain, the vault)
returns a reason instead of throwing.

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
| `posting_body.ts` | The posting body's bytes: `encodePostingBody`, `decodePostingBody` |
| `posting_status.ts` | `postingStatus`: open, closed, expired or removed |
| `listing.ts` | `validateListing`: a person or business offering a service |
| `request.ts` | `validateRequest`: someone asking for a service |
| `resume.ts` | Resume facts, their groups for selective disclosure, `validateResume` |
| `message.ts` | Message kinds and bodies, `parseMessage`, `makeMessage` |
| `slots.ts` | Which of the other side's counters to read next, and what was read |
| `hello.ts` | The hello state machine |
| `application_flow.ts` | The application state machine |
| `conversation.ts` | A conversation: starting, sending, `receive`, keeping it |
| `applicants.ts` | A posting's applicants, and the duplicate-application rule |
| `schema.ts` | Versioned reading with migrations: `readWith` |
| `collections.ts` | Every vault collection, its parser, and `readCollection` |
| `result.ts` | `Result`, `ok`, `fail`, form problems |

## Names

A name is 3 to 31 characters of `a` to `z`, `0` to `9` and the hyphen. It starts and ends with a
letter or digit and has no two hyphens in a row. 31 bytes is the most one Aleo field element carries
whole, so a name travels as one field. `normalizeName` trims and lower-cases what a person typed;
anything outside ASCII is refused, never folded, so a full-width or Kelvin-sign "kalux" cannot pass
for the real one.

**Reserved.** Nobody may register the product's name or a staff word. The reserved words:
`kalux`, `hewn`, `admin`, `administrator`, `support`, `help`, `helpdesk`, `official`, `security`,
`team`, `staff`, `moderator`, `system`, `root`, `wallet`, `shield`, `aleo`, `provable`, `verified`,
`verify`, `safety`, `abuse`, `noreply`. Sound-alikes of the product's name: `calux`, `kaluks`,
`kalucks`, `qalux`.

Names are compared in a folded form: hyphens removed, digits read as the letter they look like
(`0` o, `1` l or i, `2` z, `3` e, `4` a, `5` s, `6` g, `7` t, `8` b, `9` g), `rn` read as `m` and
`vv` as `w`, and a letter repeated in a row kept once. A name is reserved when its folded form is
near a reserved word (one letter dropped, added or swapped with its neighbour, for words of five
letters or more; exact for shorter ones), near two reserved words written together, or holds the
product's name, or when any part between hyphens is near the product's name or a sound-alike.
Digits at either end are also tried removed.

**Look-alikes.** `lookAlikeOf(name, trusted)` names the trusted name (one this account already
talks to) that a new name folds near to, so the app can warn before a person replies.

## Closed lists

Every list has a key (the word code uses and storage keeps) and a numeric code (what goes on
chain). A code never changes or is reused once given; `vocabulary.test.ts` holds a snapshot that
fails if one moves. `closedList` refuses a repeated code or one above 255.

| List | Codes |
|---|---|
| Kinds of account | business 1, person 2 |
| Kinds of job | full-time 1, part-time 2, seasonal 3, contract 4, temporary 5, apprenticeship 6 |
| Places | on-site 1, remote 2, hybrid 3 |
| Pay types | not-stated 0, hourly 1, salary 2 |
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
| Hourly pay | 1 to 1,000,000 cents | Stops a slip of the keyboard before it goes public |
| Salary | 1 to 1,000,000,000 cents | The same |
| Listing headline, area | 120 bytes; description 1,500 | A card and a short page |
| Request title, area | 120 bytes; description 1,500 | The same |
| Resume | 60 facts, 12,000 bytes of text | An application carries it and must fit one envelope |
| Text message | 4,000 bytes | A long letter, not a file |
| Notes on an application step | 2,000 bytes; offer terms 4,000 | |
| Envelope | 65,536 bytes (`MAX_MESSAGE_BYTES` in crypto) | The largest message of every kind stays under it; a test fills every field with characters JSON doubles |
| Read window | 8 counters, from the next unread one | Each counter looked at is one read of the chain |
| Gaps remembered | 64 | Older gaps are given up |
| Messages kept in a conversation | 200 | Older ones move to pages that are never rewritten |
| Conversations | 1,500; postings 200; pages 339 in all, 50 per conversation | The vault holds 2,048 collections an account |
| Applicants on one posting | 1,000 | |

Byte limits are on UTF-8 after the text is in its kept form: NFC, no blank space at either end,
`\r\n` made `\n` in multi-line fields. Control characters, direction overrides and invisible
separators are refused, so text cannot pretend to be something else on screen.

## The posting body

```
body = 0x01 ‖ hiringKey(33) ‖ u16be(len) title ‖ u16be(len) location ‖ u16be(len) description
```

The key is the compressed P-256 key applications are sealed to. One posting has one byte string:
the decoder refuses text that is not in its kept form, a key that is not a point, a version it does
not know, and any byte after the description. The public facts (field, kind of job, place, pay)
travel as codes beside the body (`postingFactCodes`, `parsePostingFacts`).

A posting's status, by `postingStatus(state, height)`: removed, then closed, then expired, then
open, the first that applies. An end height that is not a number reads as expired.

## Messages

`{ "v": 1, "id": "<32 hex>", "kind": "<kind>", "body": { ... } }`, nothing more. A message carries
no time; the order is the order this device read them in.

| Kind | Body |
|---|---|
| `text` | `text` |
| `application` | `postingId`, `name`, `note`, `facts` (resume facts) |
| `application_reply` | `postingId`, `reply` (`seen` or `closed`), `note` |
| `interview` | `postingId`, `when`, `where`, `note` |
| `offer` | `postingId`, `terms` |
| `accept`, `decline`, `withdraw` | `postingId`, `note` |
| `hello` | `name`, `accountKind`, `publicKey` (base64url, 33 bytes), `line` |
| `note` | `text`: written by this app for its own person, never sent |

## The hello

Two accounts that have never talked each say hello. Once both have, they are connected and agree a
pair key. A hello once connected is refused: a new key never restarts a conversation.

| From | my_hello | their_hello | decline | block | unblock |
|---|---|---|---|---|---|
| stranger | requested (me) | requested (them) | | blocked | |
| requested (me) | | connected | | blocked | |
| requested (them) | connected | requested (them) | stranger | blocked | |
| connected | | | | blocked | |
| blocked | | blocked (ignored) | | | stranger |

An empty cell is refused.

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
`machines.test.ts` checks all 144 pairs of state, action and role.

**One application, one conversation.** Every application carries the applicant's one-time public
key. An application whose key is already on the posting's list is the same application handed in
again, and is answered with the conversation it started (`admitApplication` says `duplicate`). The
same name with a new key is the same person applying again (`repeat`), shown beside the first.

## Receiving

The other side writes in slots numbered from 0. `receive` takes what one slot held and says what it
did:

| Outcome | Meaning |
|---|---|
| `added` | Kept, and the state machine moved |
| `duplicate` | A slot already read, or a message id already held |
| `not_yet` | Past the window; read when the window gets there |
| `dropped` | The slot is used up and nothing is kept, with the reason |
| `bad_counter` | Not a counter; nothing changes |

A lost message does not stall the rest: the window moves with what arrives and the missing counter
is kept as a gap to look at again. A malformed message uses up its slot.

## Vault collections

| Name | Holds | Rewritten when |
|---|---|---|
| `profile`, `settings`, `hidden`, `resume` | Small things the person edits | They edit them |
| `keys` | Every secret, by purpose | A key is made |
| `conversations` | One short line per conversation | Any message |
| `conversation.<id>` | One conversation and its newest 200 messages | A message in it |
| `conversation.<id>.<n>` | Page n of its older messages | Never, once written |
| `postings` | This business's postings | A posting is made |
| `applicants.<ref>` | Who applied to one posting | Someone applies |
| `applications` | This person's applications and applied markers | They apply |
| `drafts` | Unsent work | It is edited |

Split this way, a new message rewrites one conversation and one index line, never the keys or the
other conversations. Every collection carries `v`. `readCollection(name, raw)` parses strictly and
answers `damaged`, `unknown_version`, `newer_version` or `unknown_name` rather than throwing. A
conversation or page kept under another's name reads as damaged. Every collection is at version 1;
`readWith` runs migrations from older versions when a schema gains them, and never writes back.

## Known limits

- Look-alikes: one letter put for another outside the folds (`l` for `i`, `m` for `n`) is not
  found. The folds cover what a font makes ambiguous, not every typo.
- The name in an application is what the applicant wrote. Whether the account that sent it holds
  that name is for the chain package to check.
- A gap older than the 64 kept is given up; its message, if it ever comes, is not read.
- A resume's "to" month is not checked to fall after its "from" month.
- A duplicate message id is found only among the messages a conversation still keeps, not in its
  pages.
- The posting body's size after compression is the chain package's to check.
- Counting pages across all conversations, against the 339 the vault has room for, is the app's:
  this package reads one collection at a time.

## Not here

Keys and sealing (`@kalux/crypto`), storage (`@kalux/vault`), reading and writing the chain, the
wallet, and screens. Program and function names are in the chain package's program table.
