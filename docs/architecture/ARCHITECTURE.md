# Kalux: how it is built

Written 2026-12-03. This is the map of the code and the choices behind it. What is being worked
on is in `docs/plan/PLAN.md`, not here.

## The shape

A static web app, three places data lives, and nothing else:

| Place | Holds | Who reads it |
|---|---|---|
| Public mappings on Aleo | What is public on purpose: postings, listings, cards, opportunities, reviews, marks and markers, and an entry for each credential naming only its issuer; for names, only a hash of each, which anyone can match to a name they guess | Anyone, through the explorer |
| Private records on Aleo | Messages, applications, job offers and review tickets, private requests to chosen businesses, responses to opportunities | The record's owner, through Shield |
| The vault (encrypted IndexedDB in the browser) | The working copy of an account: conversations, drafts, keys | Whoever unlocks it |

No server and no database (K-02).

## Standing alone

Kalux shares no code, program, storage or web origin with Hewn (Joshua, 2026-12-03; K-10). Where
Hewn already solved something, the code was copied in and changed. `docs/reference/hewn-dive/` and the
checks made of it on 2026-12-03 say which pieces those are.

| Thing | Kalux's own |
|---|---|
| Web origin | `kalux.hewnaccounting.com` (a path under `www.hewnaccounting.com` would share Hewn's origin, and with it Hewn's stored books and wallet connection) |
| IndexedDB database | `kalux` |
| Tag bound into every vault ciphertext | `kalux-vault` |
| Account id prefix | `kalux:acct:v1:` |
| Domain tags for hashes and keys | `KALUX::<PURPOSE>::v1` |
| Leo programs | `kalux_*.aleo`, in `programs/` |
| Saved-account file | `*.kalux` |

Because the tags and programs differ, a Kalux message can never be mistaken for a Hewn one, and a
hello in one app can never reset a conversation in the other.

The tags live in crypto's registry (`packages/crypto/src/tags.ts`), except a few that are
computed beside one program or page and named there. Those that other code must compute the same,
a program in its circuit or a partner app reading the hand-off, are not hashed with crypto's
BLAKE3 `taggedHash`:

| Tag | What it makes | Hash | Where |
|---|---|---|---|
| `KALUX::NAME_KEY::v1` | A name's key | SHA3-256 | `kalux_names_v1`; chain's `name_key.ts` |
| `KALUX::REQUEST_ID::v1` | A customer request's id | SHA3-256 | `kalux_requests_v1`; chain's `requests.ts` |
| `KALUX::OFFER_ID::v1`, `KALUX::JOB_ID::v1`, `KALUX::HANDOFF::v1` | An offer id, a job id and the hand-off value (`docs/architecture/HANDOFF.md`, part 3) | Poseidon2, the tag as a field | `kalux_reviews_v1`; `programs/tags.py` derives the three constants |
| `KALUX::MARK_EVIDENCE::v1` | A business mark's evidence commitment | SHA3-256 | crypto's registry; core's `business_mark.ts` |
| `KALUX::TERMS::v1` | An offer's terms hash (`docs/architecture/HANDOFF.md`, part 4) | SHA3-256 | crypto's registry; core's `terms.ts` |
| `KALUX::HANDOFF_EXPORT::v1` | The salt of a hand-off export's key (part 7) | PBKDF2-HMAC-SHA256 | crypto's registry and `handoff_export.ts` |
| `KALUX::HANDOFF_LOCATOR::v1` | A hand-off export's locator (part 7) | SHA3-256 | crypto's registry and `handoff_export.ts` |

`KALUX::JOB_ABOUT::v1` (an offer's `about`) starts an HMAC-SHA256 input
only the app computes (`app/src/reviews/about.ts`).

## Layout

```
app/                 The Next.js app, exported as static files: the landing page and the app itself
packages/crypto/     Hashes, key agreement, the sealed envelope, compression. No network, no storage
packages/vault/      The encrypted account store (IndexedDB). No network
packages/core/       What an account holds and the marketplace's rules. Pure
packages/chain/      Explorer reads, the program table per network, the codecs for records and mappings
packages/wallet/     Shield: connecting, and the one path every write is signed through
programs/            Kalux's Leo programs and their tests; `programs/README.md` is their contract
scripts/             The checks CI runs
brand/               The logo and icons
docs/                Product and design documents, and the reading notes on Hewn
```

Layers, lowest first: `crypto`; `vault` and `core`; `chain`; `wallet`; `app`. A package imports
only from below (K-08; `scripts/check_boundaries.py`).

## The programs

Written and tested, none deployed. `programs/README.md` is the contract the chain package is
written from: encodings, mappings, functions and what makes each fail.

| Program | Does | Public state |
|---|---|---|
| `kalux_names_v1` | Who owns which name, and what kind of account it is | Each name's key (a hash of the name, never the name), its owner, kind, field of work and height; reservations by key |
| `kalux_letters_v1` | The post box: private records carrying sealed messages | None |
| `kalux_jobs_v1` | Job postings, paged so the board can grow | The posting, who posted it, the board's indexes |

### Names are keys, not a directory

Decided by Joshua on 2026-12-04 (`docs/plan/PLAN.md`, decision 12). `register` takes the name as a private
input; the program checks it in the circuit and computes its **key** there, the first 31 bytes of
SHA3-256 over the tag `KALUX::NAME_KEY::v1` and the name. Every mapping is keyed by the key, and
`name_of` holds the key. What is public about a name:

- its key, the account that holds it, the account's kind (business or person), a business's field
  of work, and the height it was registered at;
- who released it last and when, by key;
- whether the admin reserves it, for nobody or for one account, by key.

The name itself is in no mapping of `kalux_names_v1` and no public input of it. Someone who knows
a name hashes it and looks it up, and the chain holds no list of names. **The limit:** the key is an
unsalted hash, and every key is public beside its account, so a key can be matched to a name by
hashing guesses: every name of up to 6 characters in under an hour on one CPU core (about a
million SHA3-256 hashes a second, measured 2026-12-04 with Python's `hashlib`), up to 7 in about a
day, and longer names with more hardware or from a list of words and people's names. Treat a name
as findable by anyone who might guess it. A short or common name is as good as public, and so is
every name the app publishes in its reserved list (`packages/core`) and every business name a job posting shows (a posting publishes
its business name on purpose, and `kalux_jobs_v1` hashes it the same way to check the poster owns
it). The explorer's operator also sees which key the app asks about. A key cannot be read back, so
the app keeps its own name in the vault and learns others' names from what they publish or seal to
it.

The app computes the same key in the browser (`packages/chain`, `name_key.ts`, with SHA3-256 from
`@noble/hashes`). SHA3-256 was chosen because Leo and the app's existing dependencies both compute
it; Aleo's own hashes (BHP256, Poseidon) would need the Provable SDK's WebAssembly in the browser.

The admin reserves keys, never names in a program (decision 13): one, sixteen to a call, or for one
account only, which is how a well-known business gets its name once the admin has checked who it
is. Registration is closed when `kalux_names_v1` is deployed and opens when the admin calls
`open_registration`, so the reserved list goes in before anyone can register a name from it.

Written and tested, not deployed (`programs/README.md` has each one's contract):

- `kalux_listings_v1`: business listings, public on purpose. A listing takes its business name in
  the clear, checked by key against `kalux_names_v1` as a posting is, and copies its field of work
  from the name's entry (a business that moves its name to another field leaves its old listings
  under the old field; readers hide them). Indexes for the whole directory, one field and one
  business; at most 5 listed per account by default (the admin can set 1 to 100).
- `kalux_requests_v1`: a customer's request, listed under one field of work; only an account
  holding a business name in that field can answer it, once, before it expires (this sorts
  answers by field and keeps nobody out: business names are free in any field). The customer's
  account is never stored: a request's id is the SHA3-256 of a secret the customer's vault keeps
  (`KALUX::REQUEST_ID::v1`), and `post` and `close` take that secret as a private input; the app
  must send both with a private fee, since a public fee names the payer. The business's app seals
  its answer to a one-time public key the request carries: built in the app (#31), P-256 and
  ML-KEM-768 together, bound to the key of the answering business's name (the program has room
  for ML-KEM-1024 and stores whatever bytes it is given). A request's words are not sealed:
  without a server there is no key only a field's businesses could hold, so anyone can read them,
  and which business answered is public (Joshua, 2026-12-04). For something sensitive the customer
  sends a private request instead (#31): a signed hello to each business they pick, then the words
  sealed in that conversation once the business answers it, never on the board.
- `kalux_cards_v1`: one entry per name key (holder, issue height, shown), issued and switched only
  by the account holding the name, read from `name_of`; no name is ever an input and nothing is
  counted.
- `kalux_reviews_v1`: a business makes a job offer to one account; accepting it gives that account
  a one-use review ticket in the same transaction, which it spends on one public review of the
  business. The reviewer's account is never stored. It cannot tell a real customer from a second
  account the business controls. No payment of any kind (decision 17); who may review is
  decision 18. It has the hand-off's shape (decision 23, `docs/architecture/HANDOFF.md`, part 3):
  an offer carries its kind, a salted terms hash, a partner id and a spare field, all private;
  `offer`, `extend` (the business moves the deadline later by a private slip, `Extension`),
  `accept` and `accept_extended` (with a slip), each acceptance naming the onward account;
  accepting gives the acceptor the ticket, the business `JobAccepted` and the onward account
  `Accepted`, the last two with the hand-off value; the records are `JobOffer`, `OfferCopy`,
  `Extension`, `ReviewTicket`, `JobAccepted`, `Accepted` and `Authored`. The partner list is the
  public mapping `partners`, written only by the admin (`add_partner`, `retire_partner`).
- `kalux_credentials_v1`: a business holding a business name issues a credential under an opaque
  id and can mark it replaced or withdrawn. Public: the issuing account, its name's key, a status
  and two heights; the person, their account and the words are never inputs.
- `kalux_marks_v1`: a marker account the admin adds checks a business's domain off chain and
  signs a mark of up to 400 days of 28,800 blocks (about 290 days at the 2.15 to 2.2 seconds a
  block measured 2026-12-07 and 2026-12-08) on a name key; the holder accepts it on chain, naming the checks, domain
  and evidence it read, before the app shows it ("Domain checked: <domain>", decision 19).
- `kalux_opportunities_v1`: the business-to-business board. A business posts under its business
  name with a hybrid response key; responses are signed hellos through `kalux_letters_v1`, so the
  program holds and counts none.

The program table in `packages/chain` has one entry per network; a program not deployed on a
network is simply absent, and the app hides what depends on it.

## Messages

A message is a private record (Aleo's lock) holding bytes sealed again under a key only the two
parties hold (the conversation's lock): AES-256-GCM, key from HKDF-SHA256 over a pair key agreed
by a hybrid key exchange, P-256 and ML-KEM-768 together. Where the next message will be is a hash
of the pair key and a counter, so only the two can find it. The outer lock, the record sealed to
the recipient's Aleo account, is not post-quantum.

Built 2026-12-04 (#25): the post-quantum part, with ML-KEM-768. Every pair key is hybrid, P-256
key exchange and ML-KEM-768 together (`packages/crypto/src/hybrid.ts`), so reading a conversation
takes breaking both; there is no form without ML-KEM. ML-KEM-1024 is held as a second algorithm id,
refused today. The first message (the hello, carrying the offer) and the answer go through the
letters program's `hello` function: the sender signs them in Shield and the program writes the
signer into the record as its sender, and a hello is taken as from a name only when that sender
holds the name. `hello` refuses any caller but the signer: a program in the middle is refused. The
answer names the offer it answers (`re`, a 16-byte tag of the offer) and its ML-KEM randomness is
derived from the responder's key, so a second device can make the same answer again. The cost: the recipient holds a record proving which account sent the first
message, so it is not deniable. Applications go the same way, answering the posting's hybrid
hiring key (`kalux_jobs_v1`'s `hiring_kems`). The details are in `app/src/messages/README.md`.

Known limits, stated on any page that describes this: the conversation key does not rotate yet,
and nothing on chain is ever deleted.

## The wallet

Shield only. Every write goes through one function in `packages/wallet`: it checks each program's
pinned edition against the explorer, then asks Shield to prove, sign and send (K-09). Shield
proves one program call at a time, so nothing Kalux does needs two programs in one proof.

A function may take up to two records of its own program as inputs and spend them in one call;
the wallet refuses a function listed with more. The function table lists each record's program,
name and members; the caller passes each record as Shield's record reader listed it, and the
write path sends each plaintext only after checking, before Shield is asked and for each record
on its own, that the record carries Shield's labels for that program and name and is not marked
spent (labels the caller must pass on unchanged from Shield's reader), that its members are the
record's, and that it names the connected account as owner; and that the two are not one record
given twice. Such a call goes with a private fee only, never a public one, and so does `offer`,
which spends no record but is marked private fee only in the function table (a public fee would
name the business beside each offer). Six functions in chain's function table take a record, all
of `kalux_reviews_v1` (`accept`, `accept_extended`, `extend`, `review`, `revise`, `withdraw`), and
`accept_extended` takes two (an offer and a slip). None is deployed, and only the fake wallet has
been asked: `docs/operations/RECORD_PROBE.md` is the testnet probe Joshua sends before one is
deployed, with a step for two records in one call.

When such a call fails in Shield, the result keeps Shield's message only if it cannot be
repeating a record it spends (no brace, visibility, nonce, address or literal of the record in it);
otherwise it carries fixed words, so a record's contents never reach a page from the write path.
The adapter's own console line for the failure is outside Kalux's code.

## Choices still open

They are listed once, in `docs/plan/PLAN.md` under "Waiting on Joshua" and "Open decisions".

## Selective disclosure: the resume

A worker's resume is kept in the vault (`resume`, version 2) with a commitment: a 32-byte seed in
the vault's `keys` collection and the place each fact sits among 64. Crypto's disclosure code
gives each place a salt and a leaf from the seed, and one Merkle root over the 64; places with no
fact hold a blank, so a reader cannot tell how many facts there are. A disclosure is plain JSON
(`format` `kalux-resume-facts`, `v` 1): the root, and for each shown fact its place, salt, the
fact's canonical bytes and the six hashes to the root (`packages/core/src/resume_disclosure.ts`).
The reader's check refuses the whole set if one fact fails, a place or fact repeats, nothing is
shown, or the root is not the expected one.

The root stays the same until the worker changes the resume or asks for a new one. That is a
linkability cost, said on the pages: readers who compare roots can tell they saw parts of one
resume. A disclosure proves a fact belongs to the committed resume, never that it is true. Nothing
of it goes on chain; attaching it to an application is described in `app/src/resume/README.md`.

## Job postings

A business posts, edits and closes a job from the pages under `/jobs/new/`, `/jobs/edit/` and
`/jobs/close/` (`app/src/post/`, `app/src/components/post/`). Each is one call to
`kalux_jobs_v1` through the wallet's one write path, with a public fee: the posting already names
its poster, so a public fee says nothing more.

Before a post is sent the app reads what the program would refuse after the fee is paid: the
business name is held by this account and is a business's, the posting fee setting is 0, and the
account is below the cap of open postings (its posts still on their way count). Then it makes a
fresh posting id and a fresh hybrid hiring key (a P-256 pair and a 64-byte ML-KEM-768 seed) and
writes both private halves, the posting's line in `postings` and a send entry in
`posting_sends`, in one vault transaction, before Shield is asked. An application sealed to the
key can therefore always be opened on this device.

A failed send leaves the entry, its id and its key: Try again sends the same posting under the
same id and key, after reading the chain again. When Shield did not say how a try ended, Try
again first looks for it: the change on chain (an edit counts only once the posting's
`updated_at` has moved), then the transaction by its id when Shield gave one. While that try may
still reach a block it signs nothing, for 15 minutes after Shield was asked unless the explorer
says how it ended; after that it can send again, and a second copy that lands pays a second fee.
Give up deletes the seeds, the line and the entry,
unless the send may have landed; then the seeds and the line are kept, and the post is "given up".
Every post names the last block it may land in (`valid_until`, 1,200 blocks after the height read
before Shield is asked; `kalux_jobs_v1` refuses it later). Once the chain is more than 100 blocks
past the last such block of any try, the posting is not there (read twice) and no transaction id
Shield gave for a try reads as accepted, it never landed, and the
business can clear it: only then are its seeds deleted. A posting the administrator removed keeps
its seeds too, and its page shows the business that posted it the applications it received. Each
send, and its giving up, holds a lock per entry across tabs (the browser's Web Locks, or a lease in
the vault where there are none) and checks in its vault transaction that the entry is still as it
read it, so two tabs do not send one change twice. An edit sends the same
hiring key again, so one set of seeds opens every application to the posting; a device without
the key cannot edit, but can close. Closing is permanent on chain; the key and the line stay in
the vault, so applications received before or after the close still open. The details are in
`app/src/post/README.md`.

Until `kalux_jobs_v1` is deployed, the pages show what would be sent and send nothing.

## The directory and the card

The directory reads `kalux_listings_v1`'s indexes through chain's readers, a page of 12 at a time,
newest first: every listing (`board_count`, `board_at`), one field of work (`field_count`,
`field_at`) or one business (`business_count`, `business_at`). Each listing is checked against
the names program as it is read: if the account that published it no longer holds the business
name in that field, the listing is hidden unless the person asks to see it, and marked when shown.
A listing's status is looked at before its words: a removed one is never shown and a withdrawn one
is left out and counted, whatever their bodies hold. A listing that cannot be read, or a listed one
whose body this app could not have written, is a gap at its place, so one bad entry never blanks a
page. A listing's words are core's listing body
(`packages/core/src/listing_body.ts`), deflated when that makes it shorter, and it must fit the program's body.

The card is `kalux_cards_v1`'s one public entry per name key: the account that issued it, the
height and whether it is shown. A profile (`/profile/#name=`) draws it only when it is shown and
its issuer still holds the name; it shows the name, the kind of account, the block it was
issued in and, once that block's own timestamp is read from the explorer (`blockTime`), its date;
until then an estimate of how long ago from heights, never a date. Posted and listed times come
from block timestamps the same way (`app/src/components/when/`), each height read once and kept
for the tab. Block reads have two places of their own in the explorer client and never count
toward its pause, a read is stopped when the page that wanted it is left, and a block time later
than the device's clock (by more than 10 minutes) or earlier than the network's first block is
not kept: the page stays on the estimate. Issuing, showing and hiding are public and permanent, and the card page says so before
anything is signed. "Contact" on a listing calls the messages slice's `startConversation`. The
logic is in `app/src/directory/` (its README has the details).

## Customer requests

A request on the board is `kalux_requests_v1`'s: its words (title, area, description in core's
text format, deflated into the 1,488-byte body), its one field of work and a public answer key
made for it alone. Nothing names the customer: the request's id is the SHA3-256 of a 31-byte
secret the customer's vault keeps, `post` and `close` take the secret as a private input, and the
app sends both with a private fee only, with no fallback to a public one (`app/src/requests/port.ts`).
The vault keeps the secret and the answer key's private halves before Shield is asked.

The answer key is crypto's hybrid offer (P-256 and ML-KEM-768, 1,218 bytes; the program allows
1,612, room for ML-KEM-1024). A business answers by sealing with crypto's application exchange
under a context of its own (`kalux-request-answer`, a zero byte, the request id, the key of the
answering business's name), so the reply (the hybrid answer, then the sealed envelope, at most
2,976 bytes) opens only with the request's private halves, in the customer's vault, and only under
the business key the program stored beside it: a reply copied by another business does not open. The program checks the answering account holds a
business name in the request's field and has not answered it; the app checks the same before
signing. Which business answered is public, stored with the answer.

A private request does not use the requests program. It goes to each chosen business through the
messages flow, unchanged: a signed hello that says only that a request follows, then, once the
business answers it, the words as a message sealed under the conversation's hybrid key. The
details are in `app/src/requests/README.md`.

An application carries it as its body's `disclosure` (or null), inside the sealed parcel; the room
it takes in one hello record is counted before sealing (`app/src/apply/room.ts`).

## Job offers and reviews

Decisions 17, 18 and 23. The logic is in `app/src/reviews/`, the pages in
`app/src/components/reviews/`: the panel in each conversation, "Job offers" (`/offers/`),
"Reviews" (`/reviews/`) and the reviews on a business's profile. The program is
`kalux_reviews_v1`; its bindings are chain's. The hand-off to partner apps is specified in
`docs/architecture/HANDOFF.md`; slices H2 to H9 built Kalux's side of it, not deployed.

- **An offer.** "Make an offer" in a connected conversation opens the terms form
  (`app/src/components/reviews/OfferForm.tsx`, checked by `app/src/reviews/terms_form.ts`) for the
  kinds the other side's account takes (a job or customer work for a person's, business to
  business for a business's), with the terms of that kind, a letter, the deadline in whole days
  from 1 to 365 and the partner app: "No partner app", or a partner of core's table that `partners`
  on chain says is active, read for every id in the table whatever is picked. `sendOffer`
  (`app/src/reviews/service.ts`) sends the `offer` message that carries the terms, then the offer:
  two approvals. The deadline is the last block of a whole day. The offer carries `about`, 16
  random bytes and the first 16 bytes of an HMAC-SHA256 of them under the conversation's pair key
  (`KALUX::JOB_ABOUT::v1`), so the other side's app takes only offers that belong to one of its own
  conversations, and the kind, the terms hash and the partner id, all private. A new offer does not
  cancel an earlier one; once sent, an offer cannot be withdrawn or shortened on chain.
- **The terms** (decision 23). One byte string whose salted hash (the first 31 bytes of SHA3-256
  under `KALUX::TERMS::v1`, as a name's key is made) goes in the offer's private records. Core
  holds the format, its strict reader, the hash and the partner table of names
  (`packages/core/src/terms.ts`, `partners.ts`); the words travel sealed in the conversation's
  `offer` message (`message.ts`).
- **Accepting.** `findOffers` lists the account's JobOffer records through Shield, groups them by
  offer id and runs the acceptor's check of the hand-off's part 5 on each group (the business
  holds the conversation's name and is a business, the kind fits the account, the partner is
  active, words in the conversation hash to the offer's terms, a deadline that counts with more
  than `ACCEPT_WINDOW_BLOCKS` left: 1,200 blocks, about 45 minutes at the measured pace,
  `deadline.ts`). Accept appears only for an offer that passes; every other state has its own
  words. Accepting spends the offer (`accept`), or the offer and the latest extension slip
  (`accept_extended`), and names the onward account that takes the hand-off: this account by
  default, or another the acceptor types, shown again in full before signing, never the
  business. The same transaction gives the acceptor a one-use review ticket, the business a
  `JobAccepted` and the onward account an `Accepted`: the two hand-off records. A business accepts
  another business's offer of kind 3, and so may review it.
- **Extending.** The business moves an offer's deadline later with `extend` (`app/src/reviews/extend.ts`),
  to a whole day 1 to 365 days ahead and later than every copy's; it is not offered once a
  `JobAccepted` with the offer id is read. Copies of an offer are matched to the kept offer by
  `to` and `about`, never by the deadline, and then by the offer id.
- **The export.** "Export for the partner app" on an accepted job, on a side that holds a hand-off
  record (`app/src/reviews/export.ts`, `app/src/components/reviews/ExportPanel.tsx`): the words
  checked against the record's terms hash and kind, then sealed under the hand-off value and a code
  shown once (crypto's `packages/crypto/src/handoff_export.ts`, part 7 of the hand-off). Nothing
  for an offer that names no partner app. The export never touches the chain, and no export or
  code is kept. No partner app reads one yet: taking a hand-off to a partner app is being built.
  Kalux moves no money (decision 17).
- **A review.** One per accepted job, spending the ticket: stars, tags and words, checked by core's
  review rules (no street address, email address or phone number) and fitted to the program's 992
  bytes. It can be revised once and withdrawn, each spending the record the last change gave
  back. The business replies once to each version, spending nothing. A profile reads 12 reviews a
  page, newest first, leaves out withdrawn and removed ones, and shows the count and the average of
  those read so far.
- **The vault.** Core's `jobs`, version 2 (offers made, with the kind, the partner id, the terms
  bytes, the offer id once read, the deadline and its earlier ones and, once `JobAccepted` is
  read, the onward account and the hand-off value; offers received, with the kind, the partner id,
  the terms bytes, the slip used, the onward account and, when this account holds `Accepted`, the
  hand-off value; version 1 was never written on a real build and is not migrated), and `reviews`
  (reviews written, replies), and the app's `job_offer_sends` (offers, acceptances and extensions
  on their way) and `review_sends`: each change and how its last try ended, written before Shield
  is asked. One send per offer runs at a time across tabs (`kalux-offer-<ref>`, extensions too),
  per acceptance (`kalux-accept-<offer id>`) and per review (`kalux-review-<job>`,
  `kalux-reply-<job>-<revision>`).
- **Writes.** `offer`, `extend`, `accept`, `accept_extended`, `review`, `revise`, `withdraw` and
  `reply` go through `port.ts` to the wallet's one write path, always with a private fee and no
  public fallback (a public fee would name the customer, or count a business's offers). Six of
  them spend a record (The wallet, above), `accept_extended` two. Try again reads the chain first
  and sends the same inputs.
- **The words.** No page, note or document says the work is paid for anywhere today: the pages
  say what the hand-off's part 10 allows, and `scripts/words.test.mjs` (CI's check job, `pnpm exec
  vitest run --dir scripts`) reads the tree for the sentences slice H10 took out, a sentence
  wrapped across lines included, holds the published sentences of the hand-off's part 12 word for
  word in their files, and checks that each document that speaks of the hand-off says the partner
  side is being built.
- **Not deployed.** Every write stops before Shield is asked, and the pages say job offers and
  reviews open when the reviews program is live. Only the fake wallet has spent a record; the
  record probe is Joshua's.

## Credentials: work history

Decision 20 and the work-history design. The logic is in `app/src/credentials/`, the pages in
`app/src/components/credentials/`: "Vouch for someone" (`/credentials/vouch/`), "Credentials you
vouched" (`/credentials/vouched/`), "Your credentials" (`/credentials/`), "Show a credential"
(`/credentials/show/`) and "Check a credential" (`/credentials/check/`). Attaching credentials to a
job application is `app/src/apply/credentials.ts`. The program is `kalux_credentials_v1`.

- **Asking.** In a connected conversation, a worker asks an account holding a business name. The
  `vouch_request` message carries the lock of a 32-byte secret kept in the vault and a hybrid offer
  the seed will be sealed to; it is longer than one letter, so it goes as a page.
- **Vouching.** Only in answer to a request, and only to a person's account. Core makes the holder
  commitment, the root of the facts under a fresh seed, and the id; the entry and its seed are kept
  before Shield signs `issue(id)`. Once the chain shows it, the `credential` message goes, the seed
  sealed to the worker's offer (`seed_seal.ts`), so nothing the business holds opens it after the
  worker's `credential_kept` arrives and the seed is deleted from the business's list.
- **Keeping, showing, checking.** The worker keeps an arrival only when it opens with the ask's
  secret and the chain shows it active under that issuer. A presentation shows chosen facts, naming
  the worker's account only when the worker turns that on; up to four go with a job application,
  always bound to the applicant. A reader's check (`reader.ts`) checks every word against the root,
  then reads the credential's entry and the issuer's name from the chain; it says "Checked" only
  for an active credential within its expiry.
- **The vault.** Core's `credentials` (the worker's asks and kept credentials) and `vouched` (the
  business's), and the app's `credential_sends`. Stages: saved, issued, delivered, kept.
- **Writes.** `issue` and `revoke` (replaced or withdrawn) go through `port.ts` with a public fee:
  both store the issuing account in public anyway. The messages go through the messages' letters
  port. A retry reads the chain first and sends the same id.
- **Not deployed.** Every write is refused as not live before Shield is asked, and nothing is read.

## The business mark

Decision 19; the rules a marker follows are `docs/policy/MARKING_POLICY.md`. The logic is in `app/src/marks/`,
the pages in `app/src/components/marks/`. The program is `kalux_marks_v1`, with `kalux_names_v1`'s
`reserve_for` for a name kept for a business.

- **The label.** `MarkPanel` shows "Domain checked: <domain>" beside a business on a posting, a
  listing, a profile, an answer to a request and a conversation's header, and the label alone on
  the board's and the directory's cards, only when chain's `markStanding` says the mark shows for
  the account the page shows beside the name, and the viewer's app passes the marking rule again
  on the mark as stored. It loads its reading code only when the build's table holds the marks and
  names programs; it draws nothing otherwise, and never the word "Verified".
- **Asking and accepting.** "Your mark" (`/mark/`) and "Ask for your name" (`/mark/name/`) build the
  token after a note on what it makes public, and keep the request in the vault; nothing is sent,
  since there is no contact address or named marker yet. A business accepts a waiting mark with
  `accept_mark`, naming the checks, domain and evidence it read, and reads the mark again after.
- **The marker's page.** "Check a business" (`/mark/check/`) opens its form only for an account the
  `markers` mapping holds as trusted, and the admin's part (`add_marker`, `retire_marker`,
  `reserve_for`) only for the admin's account. The evidence record and its salt are kept before
  Shield is asked; on chain goes only their commitment. There is no page for `drop_mark`.
- **The vault.** The app's `mark_asks` (ten at most), `mark_accepts` (an accept whose end is not
  known) and `mark_evidence` (a marker's records, a hundred at most).
- **Writes.** `accept_mark`, `mark` and `unmark` go with a public fee (the mark names the holder
  and the marker anyway); the admin's calls go through the same write path, marked as the admin's.
- **Not deployed.** No page reads or sends anything, and the label draws nothing. Chain's mark rule
  and core's suffix list still load with every page that shows a business (about 52 KB gzipped;
  `docs/plan/PLAN.md`, Waiting on Joshua).

## Opportunities

Decision 20 and the opportunities design: a board where businesses post for other businesses. The
logic is in `app/src/opportunities/`, the pages in `app/src/components/opportunities/`, under one
nav entry, "Opportunities": the home with the board (`/opportunities/`), post (`/new/`), edit
(`/edit/`), close (`/close/`), "Your opportunities" (`/yours/`), "Your responses" (`/sent/`),
"Responses received" (`/responses/`) and "Send an opportunity privately" (`/private/`). The
program is `kalux_opportunities_v1`; responses and private opportunities go through
`kalux_letters_v1`.

- **Posting.** Only an account holding a business name posts, for 1 to 30 days, words of at most
  1,488 bytes packed. Each opportunity gets a fresh hybrid response key; its private halves are
  kept in core's `keys` before Shield is asked. An edit may add a new key and keeps every old one
  (16 at most), so a response sealed to an older key still opens. `post`, `update` and `close` each
  name the last block they may land in.
- **The board.** 12 at a time, newest first; a field's view merges that field's index with field 0
  (open to any field). Closed, ended, removed and hidden ones are left out (this app's hide list,
  `hide_list.ts`, is empty). It sits in the app's shell, so it needs an open account.
- **Responding.** A business seals its response to the opportunity's response key and sends it as
  one signed `hello`, with a private fee only. It refuses before sealing a second response, one to
  its own opportunity, to a closed, expired or removed one, or from a person's account.
- **Responses received.** Each hello under the poster's lookup id is opened with every key kept for
  any of its opportunities, its sender checked once against the names program, and the verdict
  kept; an admitted response becomes a connected conversation in Messages.
- **Sending privately.** A business picks up to ten businesses, by name or from the directory, and
  the opportunity goes to each through Messages (`private.ts`): kept in the vault first, then a
  signed hello with a fixed line that says only that an opportunity follows (if a hello the
  business wrote in Messages is still waiting to that business, that hello goes instead, with its
  own line), then the words as one message sealed in each conversation once the business
  answers. Nothing goes on the board and the opportunities program is not called.
- **The vault.** Core's `opportunities` (posted; responded, with the responded markers; received)
  and `keys`; the app's `opportunity_sends`, `opportunity_responding`, `opportunity_received` and
  `opportunity_private`.
- **Writes.** `post`, `update` and `close` through `port.ts` with a public fee (the opportunity names
  its poster); a response, and each hello and message of a private opportunity, through the letters
  port with a private fee.
- **Not deployed.** The board and the pages read and send nothing, and say they open when the
  programs are live.

## Identifiers in the address

A static host logs each request's path and query, with the visitor's IP address. So no link the
app builds carries an identifier there: a posting's poster and id, a listing's, a request's id, a
conversation's, a profile's name and the log-in page's way back all go after `#`
(`/jobs/posting/#poster=…&id=…`), which browsers never send. This keeps them from the site's host
only; the explorer sees each key a page reads. Every builder goes through
`app/src/components/address/fragment.ts`, and every page reads its identifiers back through
`useAddress` there: it follows the fragment when it is edited, on Back and Forward, and on the
app's own links to the same page, without a reload, and starts the page's body afresh for the new
item. No page reads an identifier from the query: a link with its identifiers after `?` names
nothing, and the page says so and reads nothing from the network. The skip link moves focus
without writing `#main` over the fragment. A test walks every builder and refuses any identifier
in a path or query, scans the app's source for anything that writes or reads before `#`, and each
page's test checks the links it renders. That `useAddress` follows the address is checked in a
browser by `scripts/check_fragment.mjs`, run in CI's site job against the stamped export.

## Hosting

The site is a static export (`output: "export"` in `app/next.config.ts`) served by a static host
from `vercel.json` at the repository root. Nothing runs on a server: `vercel.json` sets no
framework, functions, rewrites, redirects, routes or environment, and may hold no key but
`$schema`, `framework`, `installCommand`, `buildCommand`, `outputDirectory`, `cleanUrls`,
`trailingSlash` and `headers`. The repository root holds no `api/` folder, from which a host would
build server functions whatever `vercel.json` says.

**Two builds.** `vercel.json` builds one of exactly two pairs of build command and output folder
(`BUILDS` in `scripts/site_policy.mjs`):

- The landing-only site (decision D11 C), built now: `node scripts/build_landing.mjs` sets
  `KALUX_SITE=landing`, so `next.config.ts` writes into `app/out-landing` and the landing page
  leaves out its one link to the directory. Only the landing page, the page for a wrong address
  and the route group `(landing)` (for the legal pages, none yet) are built. The script then
  fails the build on any program id (`kalux_…_vN`) in any output file, any page of the signed-in
  app, any link to a file the build does not hold, and any file the build compiles that reaches
  `@kalux/chain`, `@kalux/wallet` or `components/app/` through its imports, however many files
  away (relative and `@/` imports are followed; the packages below the chain never import it, by
  its name or by a relative path, and never load a module by a computed name, which
  `scripts/check_boundaries.py` enforces).
- The whole site, once the programs are deployed: `pnpm build` into `app/out`.

**Two content security policies.** After either build, `scripts/stamp_csp.mjs` writes a policy
into each page, in a `<meta>` right after the charset, as the first policy in `<head>`: scripts
only from the site's own files or matching the SHA-256 of one of that page's inline scripts; no
`'unsafe-inline'`, `'unsafe-eval'` or `'wasm-unsafe-eval'`; `connect-src` the site and the
explorer origin read from `packages/chain/src/networks.ts`. It checks every page again after
stamping. The host also sends a policy as a header on every response, the outer of the two; the
browser enforces both, so its `script-src 'self' 'unsafe-inline'` grants nothing the page's own
policy does not. The header adds what a `<meta>` cannot carry: `frame-ancestors 'none'` and
`upgrade-insecure-requests`.

**Headers.** Exactly three rules, in order: every path gets the policy, `Referrer-Policy`,
`X-Content-Type-Options`, `X-Frame-Options`, `Cross-Origin-Opener-Policy`,
`Cross-Origin-Resource-Policy`, `Strict-Transport-Security` and `Permissions-Policy`; files under
`/_next/static/`, whose names carry their hash, are cached for good; everything else is
revalidated on every load. Each path gets each header once.

**What checks it.**

- `scripts/hosting.test.mjs` (CI's check job, `pnpm exec vitest run --dir scripts`): stamping,
  the policies, `vercel.json`, the export checks and the landing-only checks, each with inputs
  that must fail.
- `scripts/check_hosting.mjs`, after each build in CI: `vercel.json`, the root, the export's
  files, every page's stamped policy, each header once on every path the export serves, no dead
  link; with `--landing`, the landing-only checks above.
- `scripts/check_site.mjs`, in CI's site job: every page of both exports in headless Chromium at
  375 px (light) and 1440 px (dark), served with `vercel.json`'s headers. It fails on any policy
  violation, script error, unexpected status, file of the site answered with an error or not at
  all, and request to any host but the site and the explorer. The same job deletes a script of
  the landing page from a copy of the export and expects this check to fail.
- `scripts/check_fragment.mjs`, in the same job: identifiers stay after `#`.

Not done here: the host's project, its settings and the DNS record are Joshua's (`docs/plan/PLAN.md`,
"Waiting on Joshua"). The site job installs Playwright with npm outside the lockfile; whether
that stays, or Playwright becomes a root development dependency, is Joshua's ruling under K-13.
