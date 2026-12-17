# The hand-off

**Status: designed 2026-12-13; slice H2 built in the program, H3 and H4 in core, H5 in
crypto, H7, H8 and H9 in the app, H10 in the words; nothing deployed.** Slice H2 built the program of part 3 (`programs/kalux_reviews_v1`, tested
with `leo test` and `leo run` only, not deployed), chain's bindings for it and the app's existing
offer and accept path. Slice H7 built sending from the conversation page: the terms form for each
kind, the partner choice read on chain, the deadline in whole days, the `offer` message then the
offer (`app/src/reviews/service.ts`, `terms_form.ts`, `app/src/components/reviews/OfferForm.tsx`),
tested over the scripted chain only; on the real build the send stops before Shield. Slice H8
built receiving: the acceptor's check of part 5, each failure with its own words and no Accept;
the onward choice with its notice and a typed address shown again before signing; kind 3 accepted
by a business; `accept` and `accept_extended` with the slip and copy check 7 gives; Extend for the
business; copies matched by `to` and `about` (`app/src/reviews/service.ts`, `deadline.ts`,
`extend.ts`, `app/src/components/reviews/OfferPanel.tsx`), tested over the scripted chain only; on
the real build every write stops before Shield. Slice H9 built the export of part 7 on a side that
holds a hand-off record (`app/src/reviews/export.ts`, `app/src/components/reviews/ExportPanel.tsx`):
the business always, the acceptor when the onward account is its own, nothing for partner 0; the
words checked against the record's terms hash and kind before they are sealed, the code shown
once and kept nowhere, and the warning of this part before an offer accepted twice is exported.
It also built the interview message of part 6 (`app/src/apply/interview.ts`,
`app/src/components/apply/Interview.tsx`): the business's form in a conversation an application
began, one approval for a message that fits one letter, and `where` shown as text to copy, never
as a link. Both are tested over the scripted chain only, with a test reader that runs the seven
checks of part 7 on the file; on the real build the export reads nothing, since the program is not
deployed, and the interview stops before Shield. Slice H10 brought the words of the pages, the
two conversation notes and the documents to what part 10 allows and part 12 publishes: none says the
work is paid for anywhere today, and the partner side reads "being built". Core holds
the terms format of part 4 with its hash, the partner table of part 9 and the deadlines of part 5
(`packages/core/src/terms.ts`, `partners.ts`, `review.ts`), and the `offer` message of part 5
with the `accept` message deleted and "accepted" read from the chain (`message.ts`,
`application_flow.ts`, `conversation.ts`). Crypto holds the three tags of part 12 and the export
of part 7 (`packages/crypto/src/handoff_export.ts`), which the export uses. Every slice of part 13 is built
and no program is deployed. The partner side (Hewn is the first
partner) is not started; until it exists, Kalux's pages say "being built" about it (K-04).

This is the specification of how an accepted job offer in Kalux becomes a private hand-off that a
partner app makes an agreement from. It is written for two readers: the person changing
`kalux_reviews_v1` and Kalux's packages, and an outside partner building its own side from this
document alone. Kalux publishes this format; other apps may read it; Kalux reads, links and calls
nothing of theirs.

Building a partner app? Read parts 1, 3 ("Records" only), 4, 7, 8 and 9. The rest is Kalux's own
work.

Words used here:

- The **business** is the account that makes an offer. The **acceptor** is the account the offer
  is made to. The **onward account** is the account the acceptor names to take the hand-off to the
  partner app. A **partner app** is an app on Kalux's partner list. A **slip** is an `Extension`
  record.
- **Sealed** means encrypted so that only the two accounts of a conversation can read it.
- The **proving service** is Shield's: it sees the private inputs and outputs of what it proves.
- **In the circuit** means proved privately. **On chain** means run in public when the transaction
  lands.
- An **edition** is a program's upgrade count on chain, 0 at first. A partner **pins** the edition
  and the text it has read.
- A **day** is 28,800 blocks, as everywhere in Kalux. At testnet's pace in December 2026 that is
  about 17 hours, not 24. Every "day" in this document is a count of blocks, and the block numbers
  given beside it are the rule (`docs/plan/PLAN.md`, "Waiting on Joshua": the length of a day).

Contents: 1 what it is, 2 the three journeys, 3 the on-chain shape, 4 the terms, 5 the offer
message, 6 the interview message, 7 the export, 8 the partner contract, 9 the partner list,
10 privacy, 11 forgery and misuse, 12 what changes in Kalux, 13 the order to build, 14 open
questions.

**The eight decisions.** Joshua settled the design on 2026-12-13 in eight decisions, which
decision 23 of `docs/plan/PLAN.md` records. In this document "decision 1" to "decision 8" mean
these eight, and "the brief" means the note the design was written from, which listed them; it is
not in the repository. Decisions 17, 18, 21 and 23 are the plan's.

1. Private hand-off records. Offers are made and accepted in Kalux. Accepting mints a private
   record to each side; a partner app checks its own user's record and makes the agreement from
   it. Nothing new is public: no public anchor, no public acceptance.
2. The onward account. The acceptor names the account that takes the hand-off to the partner app:
   its own by default, another allowed, never the zero address or the business.
3. Upgradable for now. `kalux_reviews_v1` stays `@admin`, and a partner app refuses hand-offs
   when the edition on chain differs from the one it pinned.
4. The offer carries terms. The words travel sealed in the conversation; the on-chain offer
   carries only a salted hash of them, in a private record.
5. A spare private field, `ext`, which must be zero for now.
6. Deadlines. The business sets the deadline freely. Once the offer is sent it cannot withdraw it
   or shorten the deadline; it can extend it, any number of times, each time with a private slip.
   The acceptor accepts with the offer alone (the first deadline) or with the offer and a slip
   (the slip's). There is one `JobOffer`, spendable once.
7. Partners. The business picks the partner app when it makes the offer, and the partner's id is
   in the private records. The list is on chain (the admin's) and in the app (the names). `offer`
   does not check it on chain. Kalux publishes the format and names a partner in words only.
8. The partner side is not built now. It starts after Kalux is deployed.

## 1. What the hand-off is, and is not

A job offer is made and accepted in Kalux. There are three kinds:

| kind | Who offers | Who accepts | What it is |
|---|---|---|---|
| 1 | a business | a worker (a person's account) | a job |
| 2 | a business | a customer (a person's account) | customer work: a service job |
| 3 | a business | another business | business to business: a subcontract, a supply |

What happens in Kalux:

- The business writes the terms, picks a deadline and picks a partner app (or none), and signs
  the offer. The words of the terms go sealed into the two parties' conversation. The chain gets
  a private record that holds a salted hash of the words and nothing readable.
- The business may move the deadline later, any number of times. It cannot withdraw the offer or
  shorten the deadline.
- The acceptor's app checks that the words it was sent hash to the offer's hash. Only then does
  Accept appear. The acceptor names the onward account and signs the acceptance once.
- Accepting mints three private records: the review ticket to the acceptor (as today), a
  hand-off record to the business (`JobAccepted`) and a hand-off record to the onward account
  (`Accepted`).
- A side that holds a hand-off record in its Kalux account can export the words of the terms as
  a small encrypted file, to carry to the partner app. The business always can.

What a partner app does, in its own code, from its own origin: it reads its user's own hand-off
record through that user's wallet, checks it (part 8), opens the export, checks the words against
the record, and makes its own agreement, signed by both sides in the partner app. Payment and
everything after it happen there.

What the hand-off is not:

- Not an agreement. It is the proof, held privately by each side, that this business offered
  these terms and this account accepted them. The agreement is the partner's.
- Not public. No mapping, no anchor and no on-chain argument says an offer was made, extended,
  accepted or handed off, beyond the fact that a function was called.
- Not a payment. Kalux moves no money for a job (decision 17).
- Not a link between the apps. Kalux names a partner in words only ("Take this to Hewn"). It does
  not link to it, call it, import from it or read anything of its.
- Not a promise that a partner will take it. The partner decides (part 8), and the partner side
  is not built.

## 2. The three journeys

Wallet approvals are counted for Kalux only. An approval is one signature in Shield. Reading
records is not an approval: the person gave Kalux that permission when they connected.

### Journey 1: a business hires a worker (kind 1)

In Kalux, the business:

1. Has a conversation with the worker (an application, or a hello). The conversation is connected:
   both sides hold its pair key.
2. When the conversation began with an application, may send an interview message (part 6): when,
   where, a note. **One approval.** Kalux hosts nothing: no call, no calendar, no reminder.
3. Opens "Make an offer" in the conversation. Kalux uses the worker's account kind as it was
   read on chain when the conversation was connected: a kind never changes, so it is kept with
   the conversation and read from the chain again only when none is kept. A person's account gets
   the choice of kind 1 or 2. The business picks 1.
4. Fills in the terms of part 4 (title, employment type, pay, pay frequency, start date, hours,
   work week) and may write a letter of up to 16,000 bytes.
5. Picks the deadline: a whole number of days, 1 to 365 (14 by default).
6. Picks the partner app from the partners active on chain (part 9), or "No partner app".
7. Sends. Kalux refuses first, as today (`app/src/reviews/README.md`), and also when: the terms do
   not pass part 4, the partner is not both known to the app and active on chain, or the kind does
   not fit the recipient's account kind.
8. Kalux draws the 32-byte `terms_salt`, the 31-byte nonce and the `about` code, builds the terms
   bytes and their hash, and writes the offer and an entry marked "asking" to the vault, in one
   vault transaction, before Shield is asked.
9. Kalux sends the sealed `offer` message (part 5). **One approval** when the packed message fits
   a short letter (963 bytes; a short offer does). A longer one goes as pages, one approval a
   page.
10. Kalux sends the on-chain `offer` (part 3). **One approval.**

So an offer is two approvals, more only for a long letter. The message goes first: an offer never
reaches the acceptor without words it can read.

In Kalux, the worker:

11. Opens the conversation. Kalux finds the `JobOffer` record, the `offer` message and any slips,
    and runs the check of part 5. If it fails, the page says why and shows no Accept.
12. Reads every term, the letter, the deadline and the partner's name and one line.
13. Chooses the onward account: this account (the default), or another address typed in. The page
    says what each choice makes visible (part 10). A typed address is shown again in full before
    signing, with: "This cannot be changed. If the address is wrong the hand-off is lost; only a
    new offer replaces it." When the offer names no partner app, the page does not ask: the
    onward account is this account.
14. Accepts. Kalux writes the acceptance to the vault first, then sends `accept`, or
    `accept_extended` when a slip is used. **One approval.**
15. Now holds the review ticket and, when the onward account is this account, the `Accepted`
    record.

Later, in Kalux:

16. The business sees "accepted" when its app reads the `JobAccepted` record. When `onward` in it
    is not the account the offer was made to, the page says: "The other side named another
    account for the partner app: <address>. Kalux cannot tell whose it is. Confirm it in the
    conversation before you sign anything there."
17. The business may export the terms (part 7), and so may the worker when the onward account is
    this one. No approval: nothing goes on chain.
18. The worker may review the business with the ticket, as today. One approval.
19. Before acceptance, the business may extend the deadline (`extend`). **One approval** each time.
    Once the app has read a `JobAccepted` for the offer, it no longer offers Extend.

What a partner app must do: let each side connect the wallet that holds its hand-off record
(the business's own account; the onward account), run the checks of part 8, take the export file
or text and its code, show the terms it decoded, and make its own agreement that both sides sign
there. It must not ask Kalux for anything.

### Journey 2: a business offers work to a customer (kind 2)

The same steps, with these differences:

- Step 2: a customer's conversation does not begin with an application, so no interview message
  is offered (part 6).
- Step 3: the business picks kind 2. Step 4: the terms are kind 2's (title, scope, price, dates,
  how the work closes).
- The partner app's agreement is a customer job, not employment. What it makes of it is its own.

Approvals: business two (more for a long letter), customer one.

### Journey 3: a business offers to another business (kind 3)

The same steps, with these differences:

- Step 3: the recipient's account is a business, so the kind is 3 and there is no choice.
- Step 4: the terms are kind 3's (relationship, which side provides and which pays, scope, price,
  dates, payment days).
- Step 11: Accept is shown to a business account. Today it is shown only to a person's account
  (`OfferPanel.tsx`).
- Step 13: the default onward account is the accepting business's own account, where it keeps its
  books in the partner app.
- Step 18: the accepting business may review the offering business (decision 18, as reworded in
  part 12). Only the offering business is reviewed, whichever side provides.

Approvals: offering business two (more for a long letter), accepting business one.

## 3. The on-chain shape

All of it is in `kalux_reviews_v1`, which stays one program, `@admin`, importing only
`kalux_names_v1`, moving no money. The program is not deployed, so this is a change to its source,
not a new version (K-11). Record shapes and function inputs freeze at its one deployment.

The shape below was built, tested and measured on a scratch copy on 2026-12-13 with Leo 4.4.6. The
program's own 107 tests were not changed. 36 scratch tests of the new parts ran with `leo test` (16
called directly, 20 in an extension pass, part 13), 34 cases with `leo run` on hand-written records
and 12 more on two copies of one offer, and one offer, extension and acceptance with a full proof
("What was tried"). Slice H2 does the change properly and measures again. Which Leo deploys is open
for every Kalux program (`docs/plan/PLAN.md`, "Waiting on Joshua"); the shape will be built and
measured again with that Leo.

### Constants

Kept as they are: `NOBODY` (the zero address), `KIND_BUSINESS`, `REVIEW_WINDOW = 10_512_000u32`
(365 days), `MAX_ACCEPT_BY = 4_284_455_295u32` (4,294,967,295 − `REVIEW_WINDOW`),
`OFFER_ID_TAG`, `JOB_ID_TAG`, `OFFER_FEE = 0u8`.

New:

```leo
// "KALUX::HANDOFF::v1" read as a little-endian number: the domain tag of a hand-off value.
const HANDOFF_TAG: field = 4308732727755235320037776036807495142621515field;

// The kinds of offer.
const OFFER_JOB: u8 = 1u8;            // a business to a worker
const OFFER_CUSTOMER_WORK: u8 = 2u8;  // a business to a customer
const OFFER_BUSINESS: u8 = 3u8;       // a business to another business

// A partner's status in `partners`.
const PARTNER_ACTIVE: u8 = 1u8;
const PARTNER_RETIRED: u8 = 2u8;
```

In Leo 4.4.6 constants, structs and helper functions stand above `program { }`, as they do in
`main.leo` today; records, mappings and the functions people call stand inside it.

A domain tag in this program is the tag's ASCII bytes read as one little-endian unsigned number:
byte `i` is multiplied by 256 to the power `i`. Written as hex, that is the bytes in reverse order.

| Tag | Bytes | ASCII bytes, in order (hex) | The number |
|---|---|---|---|
| `KALUX::OFFER_ID::v1` | 19 | `4b414c55583a3a4f464645525f49443a3a7631` | `0x31763a3a44495f524546464f3a3a58554c414b` = 1103035578295017767413945574980733105175544139 |
| `KALUX::JOB_ID::v1` | 17 | `4b414c55583a3a4a4f425f49443a3a7631` | `0x31763a3a44495f424f4a3a3a58554c414b` = 16830987217636379432285970194025044263243 |
| `KALUX::HANDOFF::v1` | 18 | `4b414c55583a3a48414e444f46463a3a7631` | `0x31763a3a46464f444e41483a3a58554c414b` = 4308732727755235320037776036807495142621515 |

The first two are the constants already in `main.leo`. The script that computes all three
reproduces them, which is the check that the third is computed the same way; it lands in
`programs/` with slice H2. All three are far below the field's modulus.

### The offer id

```leo
struct OfferSeed {
    tag: field,         // OFFER_ID_TAG
    nonce: field,       // 31 random bytes from the business's app, never 0
    to: address,        // the acceptor
    business: address,  // the caller of `offer`
    about: [field; 2],
    kind: u8,
    terms: field,
    partner: u16,
    ext: field,
}
// offer id = Poseidon2::hash_to_field(OfferSeed { ... })
```

An offer id is the hash of everything an offer says except its deadline. Today it is the hash of
the first four members only; the other five are new. So two `JobOffer` records with one offer id
say the same thing to the same account, except perhaps the deadline: they are one offer, sent
twice, and part 5 says which deadline the acceptor's app takes. The same nonce with other terms,
another kind, another partner or another conversation gives another offer id, and a slip made for
one does not fit the other.

The deadline is left out because `extend` moves it. So a business can also sign the same offer
again with another deadline. On chain that is a second copy with the same offer id: each copy can
be accepted until its own deadline, and a slip fits any copy whose deadline is earlier than the
slip's. Nothing on chain can tell which copy came first, and nothing needs to: the acceptor's app
takes the latest deadline that counts (part 5), so a second copy can lengthen an offer, as a slip
does, and can never shorten it or close it.

Why it matters: the business's app sends a failed offer again with the same nonce, on purpose
(`app/src/reviews/service.ts`, "Try again"), so one nonce can reach the chain twice. With the
old id, a slip signed for one offer would also fit any later offer that repeated its nonce with
other terms.

Vector (Leo 4.4.6, `leo run`; the business is the account of Leo's documented development key):
business `aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px`, to
`aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e`, nonce 1, about `[5, 6]`, kind 1,
terms 7, partner 1, ext 0: offer id
4789406928350222026576190517900899091729473532562865541202801203123680007546. The same with kind
3 and partner 0: 6214954155848722596794230187838650348808838216177528721872684698236008541910.
The deadline does not enter: `accept_by` 28,800, 864,000, 12,345 and `MAX_ACCEPT_BY` all give the
first id.

### The hand-off value

```leo
struct HandoffSeed {
    tag: field,       // HANDOFF_TAG
    offer_id: field,  // the offer accepted
    salt: field,      // the acceptor's salt, the same one the job id takes
    partner: u16,     // the partner id in the offer
}

fn handoff_of(offer_id: field, salt: field, partner: u16) -> field {
    return Poseidon2::hash_to_field(HandoffSeed { tag: HANDOFF_TAG, offer_id: offer_id, salt: salt, partner: partner });
}
```

That struct, with its members in that order, is exactly what is hashed. The job id stays
`Poseidon2::hash_to_field(JobSeed { tag: JOB_ID_TAG, offer_id, salt })`. The two share the offer
id and the acceptor's salt and differ in the tag, so a review, which makes the job id public,
cannot be matched to a hand-off value: that would take the offer id and the acceptor's salt, which
are never public.

The partner id is bound in, though the offer id now binds it too. Reason: a hand-off value then
names its partner on its own, whatever a later upgrade does to the offer id. Nothing is lost.

Vector (Leo 4.4.6, `leo run`): offer id 42, the acceptor's salt 11. Job id
1007147596968686612292308277191498622892254344920810329600999833975213885214. Hand-off value with
partner 1: 1504842731326826015442021835462365573717257937773414786561182812262553851474; with
partner 2: 5525852553302835511858454873586227058816930020962469411524814897197025870503. `accept`
and `accept_extended` give the same values.

### Records

Every member is private (Leo's default for a record). "As today" means the member is in the
program now.

**`JobOffer`**, to the acceptor, from `offer`. Spent by `accept` or `accept_extended`.

| Member | Type | Meaning |
|---|---|---|
| `owner` | `address` | The acceptor |
| `business` | `address` | The account that made the offer. No input chooses it (as today) |
| `offer_id` | `field` | The offer id, computed in the circuit |
| `accept_by` | `u32` | The last height the offer can be accepted at without a slip (as today) |
| `about` | `[field; 2]` | 32 bytes that tie the offer to the conversation (as today) |
| `kind` | `u8` | 1, 2 or 3 |
| `terms` | `field` | The terms hash (part 4). Never 0 |
| `partner` | `u16` | The partner id the business picked. 0: no hand-off |
| `ext` | `field` | Spare. Must be 0 |

**`OfferCopy`**, to the business, from `offer` and from `extend`. Spent by `extend`.

| Member | Type | Meaning |
|---|---|---|
| `owner` | `address` | The business |
| `to` | `address` | The acceptor (as today) |
| `offer_id` | `field` | As in the `JobOffer` |
| `accept_by` | `u32` | The offer's latest deadline: the original, or the last extension's |
| `about` | `[field; 2]` | As today |
| `kind`, `terms`, `partner`, `ext` | `u8`, `field`, `u16`, `field` | The same values as in the `JobOffer` |

**`Extension`** (new), to the acceptor, from `extend`. Spent by `accept_extended`.

| Member | Type | Meaning |
|---|---|---|
| `owner` | `address` | The acceptor: the `to` of the `OfferCopy` spent |
| `business` | `address` | The business: the owner of the `OfferCopy` spent |
| `offer_id` | `field` | The offer this slip extends |
| `accept_by` | `u32` | The offer now closes at this height |

**`ReviewTicket`**, to the acceptor, from an acceptance. Unchanged: `owner`, `business: address`,
`offer_id: field`, `job: field`, `accept_by: u32`. Its `accept_by` is the deadline the acceptance
used (see "The review window").

**`JobAccepted`** (wider), to the business, from an acceptance. Never spent: no function takes it.

| Member | Type | Meaning |
|---|---|---|
| `owner` | `address` | The business |
| `offer_id` | `field` | As today |
| `job` | `field` | The job id: where a review would be stored (as today) |
| `onward` | `address` | The account the acceptor named. It holds the `Accepted` record |
| `kind` | `u8` | From the offer |
| `terms` | `field` | From the offer |
| `partner` | `u16` | From the offer |
| `handoff` | `field` | The hand-off value, computed in the circuit |
| `accept_by` | `u32` | The deadline the acceptance used: the offer's, or the slip's |
| `ext` | `field` | From the offer: 0 |

**`Accepted`** (new), to the onward account, from an acceptance. Never spent.

| Member | Type | Meaning |
|---|---|---|
| `owner` | `address` | The onward account |
| `business` | `address` | The business that made the offer |
| `offer_id` | `field` | The offer accepted |
| `kind`, `terms`, `partner` | `u8`, `field`, `u16` | From the offer |
| `handoff` | `field` | The same value as in `JobAccepted` |
| `accept_by` | `u32` | The same value as in `JobAccepted` |
| `ext` | `field` | From the offer: 0 |

`Accepted` carries no job id and has no member naming the acceptor's account. It is its own record
so that writing a review, which spends the ticket, does not use up the hand-off.

The network adds what no program can leave out. Since consensus V8 every record a transaction
makes carries the signer's address, sealed so that the record's owner reads it with its view key
(snarkVM's sender ciphertext). The signer of an acceptance is the acceptor. So whoever holds the
onward account's view key can learn the acceptor's Kalux account, and so can a partner app if
Shield hands it a record's sender. Whether Shield does has not been seen (part 14).

**`Authored`**, unchanged: `owner`, `job: field`, `revision: u8`.

### Functions

Every function a person signs keeps, as its first line,
`assert_eq(std::ctx::caller(), std::ctx::signer());`. So no program can stand between the person
and these functions. After this change the line appears eight times: `offer`, `accept`,
`accept_extended`, `extend`, `review`, `revise`, `withdraw`, `reply`.

"Circuit" checks are proved privately; a failed one means no transaction. "On chain" is the code
that runs in public when the transaction lands, with only the arguments listed.

**`offer`**

```leo
fn offer(private to: address, private nonce: field, private accept_by: u32, private about: [field; 2],
         private kind: u8, private terms: field, private partner: u16, private ext: field)
    -> (JobOffer, OfferCopy, Final)
```

| | |
|---|---|
| Signed by | The business (`business` is the caller) |
| Circuit | caller is signer; `to != NOBODY`; `to != business`; `accept_by <= MAX_ACCEPT_BY`; `kind >= 1 && kind <= 3`; `terms != 0field`; `ext == 0field`; the offer id is the hash of `OfferSeed` (nonce not 0, nothing set above its 31 bytes) |
| Outputs | `JobOffer` to `to`, `OfferCopy` to the business, with the same `offer_id`, `accept_by`, `about`, `kind`, `terms`, `partner`, `ext` |
| On chain | No arguments. `settings[OFFER_FEE]`, read as 0 when unset, must be 0 |

`partner` is not checked, in the circuit or on chain (part 9 says why). `terms` is checked only
for not being 0; that it is below 2^248 is the app's rule (part 4), since nothing in the program
depends on it. The program checks no account kinds: a check would put an account into on-chain
code. Kalux's app checks them on both sides, the business's before it sends and the acceptor's
before Accept (part 5). A partner app is not asked to.

**`extend`** (new)

```leo
fn extend(copy: OfferCopy, private accept_by: u32) -> (Extension, OfferCopy)
```

| | |
|---|---|
| Signed by | The business (it owns the `OfferCopy`) |
| Circuit | caller is signer; `accept_by > copy.accept_by`; `accept_by <= MAX_ACCEPT_BY` |
| Outputs | `Extension { owner: copy.to, business: copy.owner, offer_id: copy.offer_id, accept_by }`; a new `OfferCopy` equal to the one spent but for `accept_by` |
| On chain | Nothing. The function has no on-chain code |

`extend` does not read the block height, so it also runs after the deadline has passed. Reason: a
height check would need on-chain code and a public argument, and reviving an offer harms nobody:
the acceptor still chooses. It does not read the offer fee setting either: the stop switch (the
admin's `set_offer_fee`) stops new offers, not the keeping of offers already made. Nothing on
chain stops `extend` after the offer was accepted: an acceptance does not spend the `OfferCopy`.
Such a slip fits nothing unless the same offer landed twice (part 11); the app does not make one.

**`accept`**

```leo
fn accept(offer: JobOffer, private salt: field, private onward: address, public valid_until: u32)
    -> (ReviewTicket, JobAccepted, Accepted, Final)
```

| | |
|---|---|
| Signed by | The acceptor (it owns the `JobOffer`) |
| Circuit | caller is signer; `onward != NOBODY`; `onward != offer.business`; `valid_until <= offer.accept_by`; `job = job_id(offer.offer_id, salt)`; `handoff = handoff_of(offer.offer_id, salt, offer.partner)` |
| Outputs | `ReviewTicket` to `offer.owner`; `JobAccepted` to `offer.business`; `Accepted` to `onward`; each carrying `offer.accept_by` |
| On chain | One argument, `valid_until`. The block height must be at most `valid_until` |

**`accept_extended`** (new)

```leo
fn accept_extended(offer: JobOffer, slip: Extension, private salt: field, private onward: address,
                   public valid_until: u32) -> (ReviewTicket, JobAccepted, Accepted, Final)
```

| | |
|---|---|
| Signed by | The acceptor (it owns both records) |
| Circuit | caller is signer; `slip.offer_id == offer.offer_id`; `slip.business == offer.business`; `slip.accept_by > offer.accept_by`; `onward != NOBODY`; `onward != offer.business`; `valid_until <= slip.accept_by`; `job` and `handoff` as in `accept` |
| Outputs | The same three records as `accept`, each carrying `slip.accept_by` |
| On chain | One argument, `valid_until`. The block height must be at most `valid_until` |

`onward` may be the acceptor's own account: that is the default. An acceptance mints all three
records whatever the partner id is, 0 included, so the chain shows no difference between an offer
with a partner and one without.

Kalux's app always sets `valid_until` to the height it read plus 1,200 blocks, never to a
deadline (part 5). So the public number says roughly when the acceptance was sent and nothing
about the deadline.

**`add_partner`** and **`retire_partner`** (new, admin)

```leo
fn add_partner(public id: u16) -> Final      // on chain: caller is the program's owner; id != 0;
                                             // partners has no entry for id; then partners[id] = 1
fn retire_partner(public id: u16) -> Final   // on chain: caller is the program's owner;
                                             // partners[id] == 1; then partners[id] = 2
```

Both follow the program's other admin functions: the caller is captured in the circuit and compared
with `std::ctx::program_owner()` on chain. An id is added once, ever. Retiring is final: a
retired id never becomes active again, and a partner that comes back gets a new id.

**Unchanged:** `review`, `revise`, `withdraw`, `reply`, `remove`, `remove_reply`, `set_offer_fee`.

### The decisions the brief left open

| Question | Decision | Reason |
|---|---|---|
| Does partner 0 mean "no hand-off"? | Yes. 0 is allowed in `offer` and can never be added to the list | A job offer and its review must not depend on a partner app, and no partner side exists yet |
| What does an offer id bind? | Everything the offer says but its deadline: the nonce, both accounts, `about`, `kind`, `terms`, `partner`, `ext` | The app sends a failed offer again with the same nonce. Two records with one id must be one offer, or a slip for one fits another |
| What if the same offer is signed again with another deadline? | On chain each copy stands until its own deadline. The acceptor's app takes the latest deadline that counts among every copy and every slip, and ignores a copy whose deadline does not count (part 5) | The deadline stays out of the id so that `extend` and a retry keep it. A second copy may then lengthen an offer, as a slip does; it must never shorten it or take Accept away (decision 6) |
| Is the partner id bound into the hand-off hash? | Yes | The value then names its partner on its own; nothing is lost |
| Types | `kind: u8`, `partner: u16`, `ext: field`, partner status `u8` | The smallest that fit; a field for `ext` leaves a later upgrade the most room |
| Where is `ext`? | In `JobOffer`, `OfferCopy`, `JobAccepted` and `Accepted`, and in the offer id; not in the ticket; not in the hand-off hash | A later upgrade can then reach both hand-off records; partners refuse a nonzero one until they know what it means |
| What does "freely" mean for a deadline? | In the app, a whole number of days, 1 to 365. The program takes any height up to `MAX_ACCEPT_BY` | One number to type; a year is the review window |
| May `extend` run after the deadline passed? | Yes | No on-chain code, nothing public; the acceptor still chooses |
| How many slips, and which does an acceptance take? | Any number exist; `accept_extended` takes exactly one, any unspent slip for this offer from this business. The app picks the latest that counts (part 5) | Taking one slip is the smallest change. An older slip still works until its own, earlier deadline; the business signed that deadline too |
| Does a slip carry the previous deadline? | No | The acceptance does not need it; one value fewer in a record |
| Must a slip's deadline be later than the offer's? | Yes, checked in `accept_extended` | A slip can only lengthen an offer |
| One accept function or two? | Two, as decision 6 describes: the offer alone, or the offer and a slip | Leo refuses an optional input of any type (tried: `slip: Extension?`). The only one-function shape always takes a slip, with `offer` minting a first one. It was not chosen: decision 6 has the acceptor accept "with the offer alone", and every acceptance would then spend two records in one call, which Shield has not been seen to do. The cost of two is one public fact, and it is permanent (part 14) |
| What is the offer fee setting now? | Unchanged: `offer` runs only while it is 0. `extend` and the acceptances do not read it | It is a stop switch for new offers; offers already made stay acceptable and extendable |

### The review window

`review` is unchanged: `valid_until <= ticket.accept_by + REVIEW_WINDOW`. The ticket's `accept_by`
is the deadline the acceptance used: the offer's own after `accept`, the slip's after
`accept_extended`. So once extended and accepted with the slip, the window is 365 days from the
slip's deadline. A ticket's `accept_by` comes only from `offer` or from a slip, which only
`extend` mints, and both assert it is at most `MAX_ACCEPT_BY`. So the sum cannot overflow (tried
at the edge: a ticket at `MAX_ACCEPT_BY` with `valid_until` 4,294,967,295 runs).

### The partner list

```leo
// partner id => 1 active, 2 retired. Unset: never added.
mapping partners: u16 => u8;
```

One entry per partner app, written only by the admin. Nothing per offer, per acceptance or per
account. Part 9 says how it is used.

### What is public

Every transaction shows, to everyone and for good: the program and function called, the block,
each public input and each argument handed to on-chain code, one serial number and one tag for
each record spent, one ciphertext for each private input and each record made (its size is fixed
by its type), and the fee.

| Call | Public | What a reader can work out |
|---|---|---|
| `offer` | The name; the block; 8 input ciphertexts; 2 records made. No public input, no on-chain argument | That some business made some offer then. Not its kind, partner, deadline or parties; offers with and without a partner look the same. The sealed `offer` message goes in the transaction or transactions just before, so the two can be paired by time: one `send`, or a run of `send_page` that shows the terms' size to within 7,936 bytes |
| `extend` | The name; the block; 1 record spent; 1 input ciphertext; 2 records made. No on-chain code | That some offer's deadline was moved later then. Not which offer, to what height, or whether the old deadline had passed. Not how many times one offer was extended: each call spends a different record |
| `accept` | The name; the block; `valid_until`; 1 record spent; 2 input ciphertexts; 3 records made | That some offer was accepted then by an account that used no slip. `valid_until` is the height the app read plus 1,200: when the app read the chain, not the deadline. Not the onward account, nor whether it is the acceptor's own |
| `accept_extended` | The same, with its own name and 2 records spent | The same, and that the offer had been extended at least once. Not whether its first deadline had passed |
| `add_partner`, `retire_partner` | The id, the admin's account (caller and fee payer), the block, `partners[id]` | Which partner apps are listed and since when. Nothing about any offer |

Sizes are fixed by type, so nothing in a transaction varies with the kind, the partner (0
included) or the onward account.

Counting gives, across all of Kalux and never per account: offers, extensions and acceptances in
any stretch of time, the share of acceptances that used an extension, and roughly the share of
offers accepted. While few accounts use Kalux this can still point: a business whose job posting
is public and that is the only one hiring that week is the likely maker of that week's offers. No
mapping holds any of these numbers (K-03). A call the chain refuses may still be listed with the
same public parts.

**Fees.** Every call a person signs goes with a private fee, and the app never falls back to a
public one. The wallet refuses a public fee on any call that spends a record (`extend`, both
acceptances; `private_fee_only` in `packages/wallet/src/send.ts`). `offer`, which spends none, is
marked private fee only in chain's function table (`privateFeeOnly`), so the wallet refuses a
public fee for it too (slice H6); the app's rule, which `app/src/reviews/fee_rule.test.ts` holds,
stays beside it. A public fee would name the business beside each offer, or the acceptor beside the
acceptance. A private fee needs private credits already in the account: moving public credits to
private is a public transfer that names the account, so doing it just before a call points at
that call. The admin's two functions pay a public fee: they name the admin anyway.

### Aleo's limits

Each limit of a function, record, struct and program below was tried with Leo 4.4.6 on
2026-12-13, at the limit and one past it; the deployment limits are `programs/measure.py`'s.

| Limit | Allowed | This shape |
|---|---|---|
| Inputs of a function | 16 (17 is refused); records count like any input | `offer` 8, `accept_extended` 5, `accept` 4, `extend` 2 |
| Outputs of a function | 16, the on-chain code counting as one (15 records and on-chain code build and run; 16 and on-chain code is refused) | 4 at most: three records and the on-chain code |
| Entries in a record | 32 beside the owner (33 is refused) | `JobAccepted` 9; `JobOffer`, `OfferCopy`, `Accepted` 8; `ReviewTicket` 4; `Extension` 3 |
| Entries in a struct | 32 (33 is refused) | `OfferSeed` 9, `HandoffSeed` 4 |
| Functions in a program | 31 (32 is refused) | 13 (was 9) |
| Mappings in a program | 128 in Leo 4.4.6 (129 is refused); 31 before consensus V22 | 7 (was 6) |
| A name | 31 bytes | The longest is `accept_extended`, 15 |
| Record names | None may be the start of another (`Accepted` beside `AcceptedLater` is refused; `JobAccepted` beside `Accepted` builds) | Holds. A later upgrade cannot add a record whose name starts with `JobOffer`, `OfferCopy`, `Extension`, `ReviewTicket`, `JobAccepted`, `Accepted` or `Authored`, or is the start of one of them |
| Program size | 2,048,000 bytes | 15,343 bytes (was 10,622) |
| Deployment transaction | 2,304,000 bytes | about 32,330 by the estimate 2,367 + size + 731 × (13 functions + 7 records) |
| Constraints of a deployment | 4,194,304 | 948,268, 22.6% (was 509,740) |
| Variables of a deployment | 4,194,304 | 1,161,703, 27.7% (was 634,534) |

Constraints by function: `offer` 103,427 (was 78,303), `accept` 143,642 (was 84,790),
`accept_extended` 164,501, `extend` 96,614, `add_partner` and `retire_partner` 11,265 each; the
rest as measured before. Not tried: the size of an execution transaction on a real network, and
fees.

One thing is not known: `accept_extended` spends two records in one call. Kalux's wallet path
sends up to two since slice H6, tested with the fake Shield only; Shield has not been seen to
spend one record from it, or two (the record probe, `docs/operations/RECORD_PROBE.md`). The
probe's step 9 is the two-record step, to run before the program is deployed (part 14): `join` of
`credits.aleo`, two records of the account in one call, with a private fee from a third record. If Shield cannot do it, no offer can be accepted past its first deadline, so
the probe has to pass before the shape freezes. Outside Shield the call is sound: an offer, an
`extend` and an `accept_extended` were proven and accepted in one test on Leo's own ledger
(`leo test --prove`, 2026-12-13).

### What was tried

On the scratch copy, 2026-12-13, all as expected:

- **Called directly (`leo test`, 16).** An acceptance mints the three records with the offer's
  values; the hand-off value differs from the job id and the offer id; kind 0 and 4, terms 0,
  ext 1, onward zero and onward the business are refused; `add_partner` then `retire_partner`;
  `add_partner` with 0, twice, after retiring and through a program is refused; `retire_partner`
  of an unknown or a retired id is refused.
- **The extension pass (`leo test`, 20; part 13 says what it is).** A slip gives a later deadline
  and all three records carry it; an old slip is taken while a newer one exists; `extend` after
  the deadline; `extend` to `MAX_ACCEPT_BY`; the same offer sent twice has one offer id, and a
  slip of one copy fits the other; the same nonce with other terms, another kind, another partner
  or another `about` is another offer id, and another deadline alone is not. Refused: a slip for
  another offer; a slip of an offer that repeats the nonce with other terms; a slip whose deadline
  is not later; a slip used twice; an `OfferCopy` extended twice; `extend` to an equal height, an
  earlier one, or one past `MAX_ACCEPT_BY`; `extend` and `accept_extended` through a program in
  the middle.
- **Hand-written records (`leo run`, 34 cases), each refusal by the instruction it should be.** A
  slip from another business (`assert.eq r1.business r0.business`); someone else's `JobOffer`,
  slip or `OfferCopy` ("must belong to the signer"); `valid_until` past the deadline or past the
  slip; the vectors of this part; `review` with a ticket at `MAX_ACCEPT_BY`.
- **Two copies of one offer (`leo run`, 12 cases).** `offer` with the same eight
  inputs and `accept_by` 28,800, 864,000, 12,345 and `MAX_ACCEPT_BY` gives one offer id. With
  hand-written copies of one offer at 57,600, 864,000 and 12,345: `accept` takes each, to its own
  deadline. A slip at 1,152,000 is taken with the copy at 57,600 and with the copy at 864,000. A
  slip at 864,000 or at 576,000 is refused with the copy at 864,000 (the slip must be later than
  the copy it goes with), and the slip at 576,000 is taken with the copy at 57,600.
- **Read from the built program:** `offer` hands nothing to on-chain code, `extend` has none, and
  each acceptance hands exactly `[valid_until]`; none of the four has a public input but
  `valid_until`; no function calls another program.

`leo run` runs circuits only: it shows neither that a record is spent once nor any on-chain code.
The two `leo test` passes show both.

## 4. The terms

The terms of an offer are one byte string. Its hash goes into the offer's records. The format is
Kalux's own, with Kalux's own code tables; a table changes only with a new format byte.

### Encodings

- Offsets count from 0.
- Integers are big-endian. `u8` is 1 byte, `u16` 2, `u64` 8.
- **Text** is `u16` length in bytes, then that many bytes of UTF-8. A **line** holds no line
  break. A **block** may hold line breaks, each the single byte `0a`.
- A **date** is 4 bytes: `u16` year (2000 to 2199), `u8` month (1 to 12), `u8` day (1 to the
  month's last day, in the Gregorian calendar). It is a calendar date with no time zone. Where a
  field may be unset, unset is `00000000`.
- An **amount** is a `u64` of the currency's smallest unit, from 1 to 9,007,199,254,740,991
  (2^53 − 1, core's `MAX_PAY_CENTS`).

Text has two rules.

The **format rule** is the reading rule. Every reader applies it, Kalux's acceptor and every
partner app alike, by this list of code points alone. The bytes are well-formed UTF-8. The text
does not start or end with U+0020, U+00A0, U+1680, U+2000 to U+200A, U+202F, U+205F, U+3000 or,
in a block, U+000A. And it holds none of: U+0000 to U+001F (but U+000A in a block), U+007F to
U+009F, U+00AD, U+034F, U+061C, U+115F, U+1160, U+17B4, U+17B5, U+180B to U+180F, U+200B, U+200E,
U+200F, U+2028 to U+202E, U+2060 to U+206F, U+3164, U+FEFF, U+FFA0, U+FFF0 to U+FFFB, U+1BCA0 to
U+1BCA3, U+1D173 to U+1D17A, and all of U+E0000 to U+E0FFF except U+E0100 to U+E01EF.

What the rule stops is bytes that draw nothing, turn the direction of text, or carry hidden words
(the tag characters, U+E0020 to U+E007F, can spell a whole sentence nobody sees). Two byte
strings can still look alike: a Cyrillic letter for a Latin one, a no-break space for a space, a
joiner or a variation selector where it changes nothing. That harms nobody: the hash binds one
of them and both sides are shown that one.

A reader does not test for Unicode normalisation, and uses no table of its Unicode library: not
its normaliser, not its white-space list, not its character classes. The writer normalises to
form C. A test on reading would depend on the reader's Unicode version, and two honest readers
could then disagree about the same bytes.

A partner applies the format rule exactly as written here: not looser, and not stricter. Looser,
and it reads bytes Kalux refuses. Stricter, and it refuses a hand-off the acceptor already
accepted: the `JobOffer` is spent by then, and words a partner will not read can only be replaced
by a new offer, which gives a second review ticket.

The **writing rule** is applied where the terms are typed, in the business's form: core's text
rule (`packages/core/src/text.ts`: form C, and no joiner, variation selector or tag character
where it changes nothing a person can see) and the format rule on top. Core's rule lets three
flags through that the format rule refuses (England, Scotland, Wales: they are made of tag
characters), so those cannot be in an offer's terms. The writing rule may lean on the engine's
Unicode tables; nothing a reader decides depends on it.

### The layout

`terms bytes = header ‖ body ‖ letter`. There is no padding and no optional field: every field is
present, in this order.

**Header** (34 bytes, every kind)

| Field | Size | Value |
|---|---|---|
| `format` | 1 | `01` |
| `kind` | 1 | `01`, `02` or `03`: the same number as the record's `kind` |
| `terms_salt` | 32 | Random bytes, drawn for this offer by the business's app |

So the kind byte is at offset 1 and `terms_salt` at offsets 2 to 33.

**Body, kind 1: a job**

| Field | Encoding | Values |
|---|---|---|
| `title` | text, a line, 1 to 120 bytes | The job's title |
| `employment_type` | `u8` | 1 full-time, 2 part-time, 3 seasonal, 4 contract, 5 temporary, 6 apprenticeship (core's `JOB_KINDS`) |
| `pay_type` | `u8` | 1 an hour, 2 a day, 3 a week, 4 a month, 5 a year, 6 for the whole job (core's `PAY_TYPES` without 0, "not shown") |
| `currency` | `u8` | 1 US dollars, in cents. Format `01` has no other value: a reader refuses 2 |
| `rate` | amount | The pay for one unit of `pay_type` |
| `pay_frequency` | `u8` | 1 weekly, 2 every two weeks, 3 twice a month, 4 monthly, 5 once, when the job ends |
| `start_date` | date | Set |
| `minutes_a_week` | `u16` | Minutes of work a week, 1 to 10,080; 0: not fixed |
| `week_start` | `u8` | The day the pay week starts: 1 Monday to 7 Sunday |
| `work_days` | `u8` | A bit for each work day: bit 0 Monday to bit 6 Sunday; bit 7 is 0; 0: not fixed |

**Body, kind 2: customer work**

| Field | Encoding | Values |
|---|---|---|
| `title` | text, a line, 1 to 120 bytes | |
| `scope` | text, a block, 1 to 4,000 bytes | What will be done |
| `price_type` | `u8` | 1 fixed price, 2 by the hour, 3 an estimate |
| `currency` | `u8` | As kind 1 |
| `amount` | amount | The price, the hourly rate or the estimate |
| `start_date` | date | Set or unset |
| `end_date` | date | Set or unset; when both are set, not before `start_date` |
| `closes` | `u8` | 1 when the customer signs off, 2 when the final invoice is paid, 3 on the end date (then `end_date` is set), 4 when a warranty ends |
| `warranty_days` | `u16` | 1 to 3,650 when `closes` is 4; otherwise 0 |

**Body, kind 3: business to business**

| Field | Encoding | Values |
|---|---|---|
| `title` | text, a line, 1 to 120 bytes | |
| `relationship` | `u8` | 1 subcontractor, 2 supplier of goods, 3 service provider, 4 other |
| `provider` | `u8` | 1: the business that offers provides, the business that accepts pays. 2: the reverse |
| `scope` | text, a block, 1 to 4,000 bytes | |
| `price_type` | `u8` | 1 fixed price, 2 by the hour, 3 an estimate, 4 a price per unit |
| `currency` | `u8` | As kind 1 |
| `amount` | amount | |
| `start_date` | date | Set or unset |
| `end_date` | date | Set or unset; when both are set, not before `start_date` |
| `net_days` | `u16` | Days to pay an invoice, 0 to 365; 0: due on receipt |

**Letter** (every kind, last): text, a block, 0 to 16,000 bytes. The long letter is part of the
hashed bytes, so it is bound into the hash. It travels as pages only in transport (part 5).

The header and the body together are the **fields**: the bytes before the letter's length. They
are 57 to 176 bytes for kind 1, at most 4,179 for kind 2 and 4,180 for kind 3. The whole string is
at most 20,182 bytes.

USDCx (code 2 in core's `CURRENCIES`, held for later by decision 21) comes with a format `02`.
A page built for cents would show an amount in millionths wrongly, so format `01` does not carry
it.

### Reading is strict

A reader refuses: a `format` other than `01`; a `kind` other than 1 to 3; a code outside its
table; a number outside its range; a date that is not a real date or is unset where it must be
set; a rule between fields that does not hold (`end_date` before `start_date`, `closes` 3 without
an end date, `warranty_days` not matching `closes`, bit 7 of `work_days`); text that breaks the
format rule or its size; a string that ends early; any byte after the letter. It refuses nothing
else. So one byte string has exactly one reading, and every honest reader gives the same answer
for the same bytes.

### The hash

```
terms hash = the first 31 bytes of SHA3-256( utf8("KALUX::TERMS::v1") ‖ terms bytes ),
             read as a little-endian number, as a field
```

This is the construction Kalux already uses for name keys: `packages/chain/src/programs/name_key.ts`
(`sha3_256` from `packages/crypto/src/sha3.ts`, the first `FIELD_BYTES` = 31 bytes through
`bytesToBigintLE` in `packages/chain/src/field.ts`), described in `programs/README.md`,
"Encodings". The result is below 2^248, so it is always a valid field. If it is 0, the app draws
another salt (the program refuses 0).

The salt is what stops someone who sees only the hash from guessing the pay: without the 32
random bytes, a few thousand guesses at a wage would find it. Shield's proving service sees the
hash and never the salt. The salt is the business's app's to draw: the acceptor cannot check
that it is random, and a business whose changed app drew a weak one exposes its own offer's pay
to whoever sees the hash.

### Test vectors

Computed with SHA3-256, read back through a strict reader written apart from the writer, and
re-derived on 2026-12-13 by a second implementation written from this text alone. The script that
makes them is `packages/core/scripts/terms_vectors.py`: it writes them as core's test fixtures
(`packages/core/src/terms.vectors.json`) and checks them against the bytes printed here, which
stay the reference.

**Kind 1.** Salt `00 01 … 1f`; title "Finish carpenter"; full-time (1); by the hour (1); US
dollars (1); rate 3250 ($32.50); every two weeks (2); starts 2027-01-04; 2,400 minutes a week;
week starts Monday (1); work days Monday to Friday (`1f`); letter "Welcome to the crew." and, on
a second line, "Bring your own hand tools."

```
terms bytes (121; the fields are the first 72):
0101000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d
1e1f001046696e6973682063617270656e7465720101010000000000000cb202
07eb01040960011f002f57656c636f6d6520746f2074686520637265772e0a42
72696e6720796f7572206f776e2068616e6420746f6f6c732e
SHA3-256: 9be8e8074712eff41b917b23d087b44e766f401585119a1421ff242653684405
terms hash: 120865623717656327820523058817543481527400023203589551368693387221558421659field
```

**Kind 2.** Salt `20 21 … 3f`; title "Kitchen repaint"; scope "Café walls and ceiling, two coats.
Paint included." (the é is `c3a9`); fixed price (1); US dollars (1); amount 185000 ($1,850.00);
2027-02-01 to 2027-02-05; closes when the final invoice is paid (2); no warranty (0); no letter.

```
terms bytes (127; the fields are the first 125):
0102202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d
3e3f000f4b69746368656e2072657061696e740033436166c3a92077616c6c73
20616e64206365696c696e672c2074776f20636f6174732e205061696e742069
6e636c756465642e0101000000000002d2a807eb020107eb02050200000000
SHA3-256: 02f3670250df27195c4cf1161910289ef8e8aef55b0ceb36e708abe5c4a1079c
terms hash: 13484418951703151388781391001676097476854824112394492474434430697529144066field
```

**Kind 3.** Salt `40 41 … 5f`; title "Framing subcontract"; subcontractor (1); the accepting
business provides, the offering business pays (2); scope "Frame two houses on Alder Street to the
drawings of 3 March."; fixed price (1); US dollars (1); amount 4200000 ($42,000.00); 2027-03-15
to 2027-05-28; net 30; letter "Insurance certificate before the first day."

```
terms bytes (184; the fields are the first 139):
0103404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d
5e5f00134672616d696e6720737562636f6e74726163740102003c4672616d65
2074776f20686f75736573206f6e20416c6465722053747265657420746f2074
68652064726177696e6773206f662033204d617263682e010100000000004016
4007eb030f07eb051c001e002b496e737572616e636520636572746966696361
7465206265666f726520746865206669727374206461792e
SHA3-256: a941a8ec81825e311dadb8c9f192b4672ef955438fe4df989f9da95b5487cb53
terms hash: 359603964195543186136579195761958221602732731367199147580948405978195837353field
```

**Must be refused.** Each is one change to a vector above. The script builds every one, 34 in
all, and its strict reader refuses it; so does the second implementation's.

- Every kind, each made from that kind's vector: `format` `02`; `kind` `04`; one byte `00` after
  the letter; the last byte dropped.
- Kind 1: `work_days` `9f`; `start_date` `00000000`; `start_date` 2027-02-30; `currency` `02`;
  `rate` 0; the title "Finish carpenter " (a space at the end); the title starting with U+00A0;
  the title "Finish", `0a`, "carpenter"; the title "Finish", U+200B, "carpenter"; the title
  ending in the lone byte `c3`; the letter with the words " for the first week only" hidden in
  tag characters (each letter's code point plus U+E0000) before its last full stop.
- Kind 2: `warranty_days` 5 with `closes` 2; `closes` 4 with `warranty_days` 0; `closes` 3 with
  the end date unset; the end date 2027-02-01 with the start date 2027-02-05; `price_type` `04`.
- Kind 3: `relationship` `05`; `provider` `03`; `price_type` `05`; `net_days` 366; the end date
  2027-03-14 with the start date 2027-03-15; a scope of no bytes.

**Must be read.** A reader that refuses either of these is stricter than the format rule.

- Kind 2 with the title "Cafe", U+0301, " repaint" (`43616665cc812072657061696e74`, not in form
  C): terms hash 17444068315778669902689927283839048811011663265500507669135169459122495397.
- Kind 1 with the title "Fin", U+200D, "ish carpenter" (a joiner that changes nothing; Kalux's
  form does not write it): terms hash
  27148514529746178058043889032637037772379408603492214929160942501850180468.

## 5. The message that carries the terms

Core already defines an `offer` message kind that no page sends (`packages/core/src/message.ts`).
It is reshaped. The message keeps core's frame, `{ v: 1, id, kind, body }`; `v` stays 1 because no
`offer` message was ever sent.

```
kind: "offer"
body: {
  postingId: PostingId | null,   // the posting this offer answers, or null
  fields: string,                // base64url, no padding, of the fields (part 4); at most 5,574 characters
  letter: string                 // the letter as text; at most 16,000 bytes of UTF-8
}
```

The reader rebuilds `terms bytes = fields ‖ u16(length of letter in bytes) ‖ utf8(letter)`. The
letter travels as text because the message is deflated before it is sealed and text deflates well;
base64 of it would not.

Core reads an `offer` message only when its rebuilt bytes read strictly by part 4 (the format
rule, not core's writing rule) and read back to the same letter: `fields` in canonical base64url
(no padding, spare bits zero), a letter that is well-formed text, and no split but the one the
bytes give, so one byte string has one message body. Any other `offer` message is refused as a
bad body. In a conversation that began with an application the offer names that posting; in one
that began with a hello, `postingId` is null and the message moves no application.

It is sent as every message is: sealed under the conversation's key, as one `send` of
`kalux_letters_v1` when the packed message is at most 963 bytes, and otherwise as pages of 7,936
bytes with `send_page`, one approval a page. Measured in slice H4 (`message.test.ts`): the
largest terms (20,182 bytes) of random text sealed to at most 19,481 bytes, which is three pages;
a short offer of each kind (the vectors' fields with a random salt), with no letter, packs to at
most 250 bytes, one `send`.

The `accept` message kind is deleted (`MESSAGE_KINDS`, `MessageBody`, its body check, `offerOf`).
The on-chain acceptance is the acceptance. Core's application flow moves to "accepted" when the
app reads the ticket (the acceptor) or the `JobAccepted` record (the business), from any state
but the draft: an offer cannot be withdrawn, so a decline, a withdrawal or a close sent before
does not undo it. `decline` keeps its `offerId`, which names an `offer` message.

### The acceptor's check

Accept appears only when all of this holds. Each failure has its own words on the page.

1. The `JobOffer` record's `about` checks against one of the account's conversations (as today).
2. The business's account, read fresh, is a business that holds its name (as today).
3. `ext` is 0 and `kind` is 1, 2 or 3.
4. The kind fits this account: 1 or 2 for a person's account, 3 for a business. The account
   knows its own kind; nothing is read for this.
5. `partner` is 0, or it is both in the app's table and active on chain (part 9).
6. That conversation holds an `offer` message, sent by the other side, whose rebuilt bytes read
   strictly (part 4: the format rule, exactly as a partner app will apply it), carry the record's
   `kind` at offset 1, and hash to the record's `terms`.
7. The deadline. Candidates: the `accept_by` of every unspent `JobOffer` this account owns with
   this offer id (its copies: the same offer can land twice, and an offer id does not bind the
   deadline; most offers have one copy), and the `accept_by` of each unspent `Extension` this
   account owns with this offer id and this business. A candidate counts when it is a multiple
   of 28,800 (core's `isAcceptBy`) and less than 366 days (10,540,800 blocks) ahead of the height
   read. The deadline is the latest candidate that counts. When that is a copy's own (a tie
   between a copy and a slip goes to the copy), the acceptance is `accept` with that copy. When
   it is a slip's, the acceptance is `accept_extended` with that slip and the copy whose own
   `accept_by` is the latest that counts, which is earlier than the slip's. Copies with one
   `accept_by` differ in nothing a person signed, and either does. A slip that does not count is
   ignored: it never hides Accept and never makes the offer `bad_offer`. A copy whose own
   `accept_by` does not count is ignored in the same way while another copy's counts. The offer
   is `bad_offer` only when no copy's own `accept_by` counts. It is `past_accept_by` when no
   candidate that counts is more than 1,200 blocks ahead (`ACCEPT_WINDOW_BLOCKS`, as today).
8. The offer is not a second copy (below).

The acceptor's check applies the format rule and not core's writing rule. Kalux must never accept
what a partner app will refuse, nor refuse what it will read, so both read by the one rule.

What the page then shows comes from the decoded bytes and the record, never from anything else in
the message: the kind in words above the terms ("Offered as customer work, not as a job": a
person's account cannot tell kind 1 from kind 2 by itself; the business picked), every term, the
letter, the deadline, the partner's name and line (or "No partner app"), and the onward choice.
The form's fields govern; the letter cannot change them, and the page says so.

**The deadlines the app writes.** An offer's deadline is a multiple of 28,800: the first one at
least N days of blocks after the height the app read, N from 1 to 365 (core's `acceptByFor` and
`isAcceptBy`, widened from 7, 14 or 30). So it is N days ahead and up to one day less one block
more: at most 10,540,799 blocks for N = 365. An extension's is made the same way and is later
than the current one. A failed offer is sent again with the deadline that was kept, not a new
one (as today, `retryOffer`), so the copies an unchanged app makes of one offer carry one
deadline. The program itself takes any height up to `MAX_ACCEPT_BY`, which is why the check
above ignores a slip or a copy the app would never have written: a business cannot take Accept
away by signing a slip to an odd height or a far one, or by sending the same offer again with
another deadline. Nor can it shorten an offer that way: the latest deadline that counts governs,
whichever record carries it.

**`valid_until`.** For both acceptances the app names the height it read plus 1,200 blocks and
nothing else, and sends only while that height is below the deadline it uses (the copy's own
for `accept`, the slip's for `accept_extended`); otherwise it refuses before Shield is asked. It
never names a deadline, never shortens the 1,200 to fit under one, and never names the offer's
first deadline when it holds a slip. Every deadline is a whole multiple of 28,800, so a
`valid_until` equal to one would give it away and could pair a review with its acceptance. When
a slip's deadline is the one check 7 gives, the app uses that slip also while the copy's own
deadline has not passed, so `accept_extended` says only that the offer was extended. A retry
sends the same copy, the same slip and a fresh `valid_until`.

**A second copy.** An unspent `JobOffer` whose offer id already has a `ReviewTicket` in this
account, spent or not, or a job kept in the vault, is a second copy of an accepted offer: the
same offer landed twice (part 11). It is never shown as accepted and never as open, and nothing
is signed for it. The page says: "A second copy of an offer you already accepted. Nothing new was
accepted. For a new job, ask the business for a new offer." Two unspent `JobOffer` records with
one offer id and no ticket are shown as one offer, with the deadline check 7 gives; the order of
records never decides. Before slice H8, `findOffers` kept the first copy Shield listed and judged
the offer by that copy alone (`app/src/reviews/service.ts`); it no longer does.

The business's side of the same case is two unspent `OfferCopy` records with one offer id. Its
page says: "This offer reached the chain twice. One acceptance is enough; a changed app on the
other side could accept both." It shows the latest deadline that counts among the copies, and
Extend spends the copy with the latest `accept_by`, so a new slip is later than every copy.

**Words without an offer.** An `offer` message whose bytes hash to no `JobOffer` record of this
account is shown as "The words of an offer arrived; the offer itself has not", with no terms and
no button. Terms are drawn only in the panel of the record they hash to.

## 6. The interview message

Core's existing `interview` kind is sent as it is:

```
kind: "interview"
body: { postingId: PostingId, when: string, where: string, note: string }
```

`when` and `where` are lines of at most 200 bytes; `note` is at most 2,000 bytes. The business
sends it from a conversation that began with an application: one sealed message, one approval
when it fits one letter of 992 bytes, as a time and a place of 200 bytes each with a note of up
to about 350 bytes do. A longer note may not fit one letter: it then goes as pages, one approval
each, as a long text message does, and the form says so before it is sent (corrected in slice H9).
The other side sees the three texts. `where` is shown as text to copy, never as a link, whatever
it holds.

Kalux hosts nothing: no call, no calendar entry, no reminder, no reply button beyond the
conversation itself. An interview outside a job posting is left for later (part 12).

## 7. The export

The hand-off record holds the hash of the terms. The words are in Kalux's vault and in the sealed
conversation, which a partner app cannot and must not read. The export carries the words.

Who can export: an account whose Kalux holds a hand-off record for the job. The business always
does (`JobAccepted`). The acceptor does when the onward account is the account it uses in Kalux
(`Accepted`). When the onward account is another one, the words reach that side inside the
partner app, from the business, and the partner app checks them against that account's own
`Accepted` record.

Nothing is exported when the partner id is 0.

When the business's account holds two `JobAccepted` records with one offer id, the same offer
was accepted twice (part 11). The page says so before it exports: "This offer was sent twice and
accepted twice. One agreement is enough; a second is your choice."

### The code

Sixteen characters drawn at random from `0123456789ABCDEFGHJKMNPQRSTVWXYZ` (the alphabet of the
recovery key, `packages/vault/src/recovery_code.ts`): 32^16 = 2^80 codes. Kalux shows it once, as
`XXXX-XXXX-XXXX-XXXX`, and never stores it.

A reader first makes the typed code canonical: upper case; white space and dashes removed; I and
L become 1, O becomes 0; then it must be exactly sixteen characters of the alphabet (U is
refused). That is what the recovery key forgives.

The brief for this document said ten characters. Sixteen is chosen here, and it is Joshua's to
confirm (part 14): against the one outsider that knows the hand-off value, the code is the whole
lock, and ten characters would be about 14 months of work for a thousand graphics cards.

### The key

```
password = hand-off value as 32 bytes, little-endian  ‖  the canonical code as 16 ASCII bytes
kdf salt = utf8("KALUX::HANDOFF_EXPORT::v1") ‖ one byte 0x00 ‖ file_salt (16 bytes)
key      = PBKDF2-HMAC-SHA256(password, kdf salt, 600,000 rounds, 32 bytes)
```

600,000 rounds is the vault's own cost (`KDF_ITERATIONS`, `packages/vault/src/sealed.ts`). The
rounds are fixed by the file's version; they are not in the file.

### The file

| Offset | Size | Field | Value |
|---|---|---|---|
| 0 | 8 | `magic` | ASCII `KALUX-HO` (`4b414c55582d484f`) |
| 8 | 1 | `version` | `01` |
| 9 | 8 | `locator` | The first 8 bytes of SHA3-256( utf8("KALUX::HANDOFF_LOCATOR::v1") ‖ hand-off value as 32 bytes, little-endian ‖ `file_salt` ) |
| 17 | 16 | `file_salt` | Random |
| 33 | 12 | `file_nonce` | Random |
| 45 | n | `sealed` | AES-256-GCM of the padded terms, under the key and `file_nonce`, with offsets 0 to 44 as associated data |
| 45 + n | 16 | `tag` | The GCM tag |

The padded terms are: `u16` length of the terms bytes, the terms bytes, then zero bytes up to the
smallest of 1,024, 4,096, 8,192 or 20,480 bytes that holds both: the smallest that is at least
the terms' length plus 2. So terms of 1,022 bytes go in the first size and terms of 1,023 bytes
in the second. n is one of those four and a file is 1,085, 4,157, 8,253 or 20,541 bytes. Its size
says which of four ranges the terms are in, and nothing finer. The file's name is not part of the
format.

The locator lets a partner app find which of its user's records a file belongs to before asking
for the code. It says nothing to someone who does not know the hand-off value, and because the
file's own salt is in it, two exports of one hand-off carry different locators: stray files
cannot be matched to each other.

**As text:** `kalux-handoff:` followed by the file in base64url without padding (1,461, 5,557,
11,018 or 27,402 characters in all). A reader drops white space and line breaks first.

Every export draws a new code, `file_salt` and `file_nonce`. Kalux keeps no export and no code.

### Test vector

Terms: the kind 2 vector of part 4 (127 bytes, padded to 1,024). Hand-off value
1504842731326826015442021835462365573717257937773414786561182812262553851474 (part 3's vector).
Code `7K3M-9QWX-YZ8P-2R4T`, `file_salt` `a0a1…af`, `file_nonce` `b0b1…bb`.

```
hand-off value, 32 bytes little-endian:
  52967f41f1279cb2668ea2174fe97fbd64409da0747d4be2c2300726f7b55303
locator: e700e92f7e022504
key:     00237e6093542336ca6566e92c9acc6819218c4d56ac22f9b625c4a309a66a94
file: 1,085 bytes. Offsets 0 to 44:
  4b414c55582d484f01e700e92f7e022504a0a1a2a3a4a5a6a7a8a9aaabacadae
  afb0b1b2b3b4b5b6b7b8b9babb
the first 32 bytes of sealed:
  30aae17c6f1f360decb8542b6a3655958a40111da785546c5795421e05408592
tag: d8ad49b6e1ebfbdebda47c3208f33323
SHA-256 of the file: 35aa87c81443ff452eae6fe9a90ec32a48e312e3e778f043534d04db06e5d196
as text: 1,461 characters, from "kalux-handoff:S0FMVVgtSE8B5wDpL34CJQSgoa" to "evaR8MgjzMyM"
SHA-256 of the text: f1a7c4f30f2f8a0b7df80afdb07b08667b474d9c7f509a682ef7b78963a0920f
```

AES-256-GCM gives one output for one key, nonce, associated data and plaintext, so a reader
builds the file from these inputs and compares its SHA-256; the whole file is in the fixtures
that landed with slice H5 (`packages/crypto/src/handoff_export.vectors.json`). The script also
checks: the code typed as `7k3m-9qwx-yz8p-2r4t` and with spaces opens the file;
`7K3M-9QWX-YZ8P-2R40` does not; a code with a U is not a code; another hand-off value, or one
changed byte of `file_salt`, fails at the locator; one changed byte of `file_nonce` or of `sealed`
fails to open; a file one byte short is refused by its size.

The padding at its boundaries, each file opened again: terms of 1,022 bytes give a 1,085-byte
file and terms of 1,023 bytes a 4,157-byte one; 4,094 and 4,095 give 4,157 and 8,253; 8,190 and
8,191 give 8,253 and 20,541; the longest terms there are, 20,182 bytes, give 20,541. Refused at
check 5, though sealed under the right key: terms of 1,022 bytes padded to 4,096; a length of
1,023 written into the 1,024 size; a last byte of padding that is `01`. The boundary terms are
the kind 2 vector with a letter of `x` repeated to the length wanted (895 times for 1,022 bytes);
the longest are the kind 3 vector with a title of 120 `t`, a scope of 4,000 `s` and a letter of
16,000 `x`. Their files are in the fixtures, each with a `file_nonce` of its own.

A second implementation, in another language, reproduced the locator, the key, the file, the
padding and the seven boundary files.

### What an attacker must still guess

The export is locked by two things: the hand-off value and the code.

- Someone with the file and nothing else must guess the hand-off value, a hash of secrets nearly
  as wide as the field. That is not possible.
- Who knows the hand-off value: the business, the onward account's holder, Shield's proving
  service (it proved the acceptance), the partner app once either side opens its account in it,
  and any other site the account's wallet gave this program's records to. The first two are
  meant to read the words, and the partner app is where the words are going.
- Whoever knows the value must still guess the code: 2^80 codes, 2^79 tries on average, each one
  a 600,000-round derivation. The proving service never sees the code, and the file never passes
  through it.
- How long: one derivation took about 80 ms on one core of the machine that made the vectors
  (measured, 2026-12-13), about 12 tries a second. A fast graphics card is far quicker. From
  published figures for PBKDF2-SHA256, not measured here, a high-end card makes about 15,000
  tries a second: about 1.3 × 10^12 years on average for one card, about 1.3 billion years for a
  thousand of them.

The code is what keeps the terms from Shield's proving service, the one outsider that knows the
hand-off value, and only if it also gets the file. Sixteen characters put that out of reach.
Still, the file goes to the partner app and nowhere else.

### What the partner app checks before trusting the content

In this order. Any failure: show nothing from the file.

1. Its user's own record passed checks 1 to 7 of part 8.
2. `magic` and `version` are as above, and the file's size is one of the four.
3. `locator` equals the locator made from that record's `handoff` and the file's `file_salt`.
4. The file opens under the key made from that record's `handoff` and the code typed in.
5. The padding: the first two bytes give a length L; the size opened is the smallest of the four
   that is at least L + 2; every byte after the L bytes of terms is 0.
6. The terms bytes hash to the record's `terms`.
7. They read strictly (part 4) and the byte at offset 1 equals the record's `kind`.

Check 6 is what makes the content trustworthy, and it comes before the bytes are parsed: anyone
who knows the hand-off value can make a file that opens under a code of their own. The encryption
only keeps the words private on the way.

### When the file or the code is lost

Export again: a new file and a new code. Nothing on chain depends on either. If Kalux's vault is
gone too, the words are still in the sealed conversation, which Kalux reads back from the chain.
The hand-off record itself is in the wallet for as long as the account exists.

## 8. The partner contract

This is what a partner app does with a hand-off, and what it must never do. It is a contract in
words: Kalux cannot enforce it in code, and the people who use a partner app trust that app for
it.

### What it reads

One record of `kalux_reviews_v1.aleo`, from the wallet its user connected, and only by asking that
wallet for it:

- on the business's side, a `JobAccepted` record;
- on the other side, an `Accepted` record, in the onward account.

And the export, from its user. Nothing else.

A partner app asks the wallet for the least it can. The adapter Kalux pins
(`@provablehq/aleo-wallet-standard` 1.6.0) lets an app ask at connect for named records and named
members of a program. A partner asks for exactly this and nothing wider:

```
recordAccess: { level: "byProgram", programs: [{ program: "kalux_reviews_v1.aleo", records: [
  { recordname: "JobAccepted", fields: ["$owner", "onward", "kind", "terms", "partner", "handoff", "accept_by", "ext"] },
  { recordname: "Accepted",    fields: ["$owner", "business", "kind", "terms", "partner", "handoff", "accept_by", "ext"] } ] }] }
```

(each name as `{ name }`). So not `job`, not `offer_id`, not `$sender`, not `$transactionId`, and
no other record. It asks for decryption upon request, never `ON_CHAIN_HISTORY`.

Whether the released Shield keeps an app to such a grant has not been seen (part 14). Where it
does not, the app is given every record of the program in that account: other offers, copies and
slips, review tickets and review records, and so which reviews the account wrote. That is why the
acceptor may name another onward account, and why Kalux's page says so before Accept (part 10).

### The checks, in order

Reads of the chain go to the explorer Kalux itself reads:
`https://api.explorer.provable.com/v2/testnet` or `/v2/mainnet`, then the path given.

1. **The record.** It came from the connected wallet, not from pasted text, a file or the other
   party. Its program is exactly `kalux_reviews_v1.aleo` on the network the app runs on. Its name
   is `JobAccepted` or `Accepted`. Its owner is the connected account. It has the members the
   grant asks for, with the types of part 3.
2. **The pinned edition.** `/program/kalux_reviews_v1.aleo/latest_edition` answers a number, which
   must equal the pinned edition. `/program/kalux_reviews_v1.aleo` answers a JSON string; decode
   it, and the SHA-256 of the UTF-8 bytes of the decoded text (the program as written, with real
   line breaks, not the quoted answer) must equal the pinned hash, 64 lower-case hex characters.
   Both are read fresh, after the record was read, and again just before the user signs the
   agreement: editions only go up, so an edition read after a record covers every edition that
   could have made it. If either differs or cannot be read, refuse every hand-off and say why.
   Kalux publishes the edition and the hash in "Published pins" below when the program is
   deployed. A record does not say which edition made it, so a partner that moves its pin reads
   every edition between the old pin and the new one first. A first pin counts as a move from
   before edition 0: the partner reads every edition from 0 to the one it pins. If one of them
   could mint or change a `JobAccepted` or an `Accepted` other than through an acceptance, the
   partner does not move or set its pin: from that edition on no record of this program can be
   told from a forged one, and the hand-off continues only under a new program id.
3. **Its own id.** `partner` equals the partner's id. A record with 0 was made without a partner
   app. A record with another id is another app's.
4. **Its own status.** `/program/kalux_reviews_v1.aleo/mapping/partners/<id>u16` answers the JSON
   string `"1u8"`. With `"2u8"` (retired), `null` (never added) or no answer, take no new
   hand-off.
5. **`ext` is 0.**
6. **The kind** is one the app handles: 1, 2 or 3.
7. **Staleness.** With `h` the number `/block/height/latest` answers: refuse when `h` is more than
   the partner's limit past `accept_by`, and refuse when `accept_by` is 366 days (10,540,800
   blocks) or more ahead of `h`, which Kalux's app never makes. The limit is the partner's to
   choose and to publish, with the moment it is measured at (each side's app reads its own `h`,
   so a hand-off near the limit can pass for one side and not the other). This document suggests
   90 days (2,592,000 blocks), measured when the first of the two signs, and asks that it not
   pass 365. `accept_by` is the deadline the acceptance used; the acceptance landed at or before
   it.
8. **The words.** Brought by the export (part 7) or, on the side that has no export, by the
   partner's own private channel from the other side. They hash to the record's `terms`, they
   read strictly, and their kind byte equals the record's `kind`. Each side's app checks the
   words against its own user's record, whatever the other side's app said.
9. **The parties.** On the business's side the other party is `onward`. On the other side it is
   `business`. The agreement is made between those two accounts and no others.
10. **Once.** The agreement id is derived as below, and the partner's own program refuses an id
    that was used. Kalux's records are never spent by a hand-off, so "one acceptance, one
    agreement" is the partner's program's rule. Two records of one account with the same `terms`
    are the same offer accepted twice (it was sent twice, part 11): the terms salt is drawn for
    each offer, so two different offers never share a terms hash. The app says so before its user
    signs a second agreement.

**An `Accepted` record is not its owner's consent.** Any account can be named as onward by
someone it never dealt with: anyone can make a business account, offer to a second account of
their own and put an `Accepted` naming this partner into any wallet, for the fees. So a partner
app shows such a record as "An account named this account to take a hand-off from <business>",
starts nothing from it, lets the user dismiss it, and treats only the user's signature on the
agreement as consent.

A record's text names each member as below, in this order. `_nonce` and `_version` are the
network's and are ignored. This is the form Leo 4.4.6 prints; the form Shield returns is fixed by
the record probe (part 14) and written here then. The fixture that goes with part 7's vector:

```
Accepted:
{ owner: <the onward account>.private, business: <the business>.private, offer_id: 42field.private,
  kind: 2u8.private,
  terms: 13484418951703151388781391001676097476854824112394492474434430697529144066field.private,
  partner: 1u16.private,
  handoff: 1504842731326826015442021835462365573717257937773414786561182812262553851474field.private,
  accept_by: 28800000u32.private, ext: 0field.private, _nonce: <group>.public, _version: 1u8.public }

JobAccepted:
{ owner: <the business>.private, offer_id: 42field.private,
  job: 1007147596968686612292308277191498622892254344920810329600999833975213885214field.private,
  onward: <the onward account>.private, kind: 2u8.private, terms: (as above), partner: 1u16.private,
  handoff: (as above), accept_by: 28800000u32.private, ext: 0field.private,
  _nonce: <group>.public, _version: 1u8.public }
```

With either record, the file of part 7 and the code `7K3M-9QWX-YZ8P-2R4T`, checks 2 to 7 of part 7
pass. Under the grant above a partner app is not given `offer_id` or `job` at all.

### When a check fails

| What failed | What the app does | What it says |
|---|---|---|
| The record is not from the wallet, or lacks a member | Does not use it | "This app reads a hand-off only from your connected wallet." |
| The edition or the text differs, or cannot be read | Refuses every hand-off until its own release moves the pin | "Kalux's program has changed. Hand-offs are paused." |
| `partner` is 0 or another id | Passes over the record without a message; if none is left: | "No hand-off for this app in this account." |
| Its status is not 1 or cannot be read | Takes no new hand-off | "This app is not on Kalux's list now." |
| `ext` is not 0, or a kind the app does not handle | Refuses this hand-off | "This hand-off was made by a newer Kalux than this app knows." |
| Stale | Refuses this hand-off | "This hand-off is too old. Ask for a new offer in Kalux." |
| The file's magic, version or size | Refuses the file | "This is not a Kalux hand-off file." |
| The locator matches none of the user's records | Refuses the file | "This file belongs to another hand-off." |
| The file does not open (the locator matched, so the code is wrong) | Lets the person type the code again | "The code does not match." |
| The padding, the terms hash, strict reading or the kind byte | Refuses the file and shows nothing from it | "This file does not match your record." |
| The agreement id was used | Refuses | "An agreement was already made from this hand-off." |

### The agreement id

Both sides must be able to compute it on their own, each from its own record and the words. Both
hold: `kind`, `handoff`, `business` and `onward` (one from the record's member, one as the
record's owner), and `terms_salt`, offsets 2 to 33 of the terms bytes.

The first partner's choice, as an example. It is Hewn's, not part of Kalux, and its exact byte
encoding is Hewn's to publish:

```
agreement id = BLAKE3("PNW::KALUX_AGREEMENT", kind, handoff, terms_salt, business, onward, rev)
```

Whatever a partner chooses:

- It mixes in `terms_salt`. The salt never reaches the chain or the proving service, so nobody
  can compute the id from what those saw, and nothing on chain ties it to a Kalux acceptance. A
  proving service that proves for both apps is the exception: it sees the same two accounts in
  the acceptance and in the partner's agreement, without needing the id.
- It mixes in `handoff`, which is what makes the id one per acceptance.
- The id does not change with anything the partner can change later: no format number that
  moves, no program version. `rev` above is a constant fixed for good. One hand-off value gives
  one id for good, and a partner that changes its program still refuses ids its old one used.
- An id is used up only by an agreement both accounts signed. Nothing one side does alone (a
  proposal, a draft, a cancellation) may use it up: that side would burn the other's hand-off,
  and the only way on would be a new offer and a second review ticket.

### What a partner must never do

- Ask for a private key, a view key or a seed phrase. Records come through the wallet.
- Ask the wallet for the account's transaction history, transition view keys or decryption for
  `kalux_reviews_v1.aleo`, or for any record or member beyond the grant above.
- Read Kalux's vault, its saved-account file or anything else in Kalux's web origin, or ask the
  person to export anything from Kalux but the hand-off export.
- Ask the person to paste a record.
- Read, keep or use any other record of the program: `JobOffer`, `OfferCopy`, `Extension`,
  `ReviewTicket`, `Authored`. Nor the `job` id in `JobAccepted`: it is where a public review
  would be, and keeping it would tie the agreement, and the onward account, to that review. Nor
  a record's sender, where the wallet offers it.
- Put the hand-off value, the offer id or the terms hash in public state, or send them to a
  server. Each party and the proving service know them; the agreement id is what may be public.
- Mark in public which of its agreements came from a Kalux hand-off (a function, a mapping or a
  public argument of their own), or name a party beside one in public. Its chain would then count
  Kalux's hand-offs.
- Tell its user that Kalux checked, endorsed or guarantees anything.

### How a partner gets on the list

Kalux chooses its partners; there is no open sign-up. Hewn is the only partner chosen, and nobody
else is being added. Nothing is on the on-chain list yet, because nothing is deployed (part 14,
question 1).

1. The partner builds its side from this document and its test vectors.
2. Kalux's admin signs `add_partner(id)` with the next free id. Hewn's will be 1.
3. A release of Kalux's app adds the partner's name and one line to core's partner table.

There is no API, no key and no callback. To leave, the admin signs `retire_partner(id)`.

A partner learns of an upgrade of `kalux_reviews_v1` when check 2 fails, and from the table
below, which changes in the same pull request as `packages/chain/src/deployments.ts`. Whether
Kalux also promises to publish the new edition and hash here before it upgrades is Joshua's to
say (part 14).

### Published pins

| Network | Edition | SHA-256 of the program's text |
|---|---|---|
| testnet | none: nothing is deployed | |
| mainnet | none: nothing is deployed | |

## 9. The partner list

**On chain**, the truth: `partners` in `kalux_reviews_v1`, id to 1 (active) or 2 (retired),
written only by the admin (part 3).

**In the app**, the words: a table in `packages/core`, each entry an id, a name and one line. The
first: id 1, "Hewn", "Bookkeeping and payroll". The app names a partner in words only. There is no
link, no logo and no address of the partner anywhere in Kalux.

The app reads `partners` for every id in its table, in the table's order, each time the offer
form opens and each time a received offer is checked, whatever partner the offer names and also
for "No partner app". So the read never tells the explorer's operator which partner an offer
uses, or whether it uses one. The app never reads an id that is not in its table.

| The id is | Making an offer | A received offer that names it |
|---|---|---|
| In the app's table, active on chain | Offered by name | Accept can appear; the name and line are shown |
| In the app's table, retired on chain | Not offered | No Accept: "The partner app this offer names is no longer on Kalux's list. Ask for a new offer." |
| In the app's table, never added on chain | Not offered | No Accept: "This offer names a partner app that is not on Kalux's list." |
| Not in the app's table | Cannot be picked | No Accept: "This offer names a partner app this version of Kalux does not know." |
| In the app's table, and the chain cannot be read | No offer is sent | No Accept until it can be read |

"No partner app" (0) is always offered and always acceptable.

A new offer does not cancel the old one. The old offer stays acceptable on chain until its
deadline, and a changed app can accept both: two tickets. The business's page says so before a
second offer is sent in the same conversation.

A hand-off already made stays what it is when a partner is retired afterwards: the records
exist. But the partner's own check 4 takes no new hand-off while its status is not 1, so
retiring strands the hand-offs that were accepted and not yet taken. The only way on is a new
offer, with another partner or none.

Hiding Accept for a retired partner is this document's choice, and it means the admin's
retirement closes, in every honest app, an offer its business cannot withdraw. The other way is
in part 14.

**Why `offer` does not check the list on chain.** The check would run in on-chain code, so the
partner id would be a public argument of every offer. That would publish which app each business
keeps its books in, offer by offer, and a running count per partner (K-03). So the id stays a
private input. Three checks stand in for the one on chain: the business's app offers only active
partners; the acceptor's app shows Accept only for an active, known partner; and the partner app
accepts only its own id.

## 10. Privacy

### Who sees what

"Other party" is the other account of the offer. Kalux's admin sees only the public chain, and
signs `add_partner` and `retire_partner`. A partner app sees nothing until its user opens an
export in it or connects a wallet; then it sees the words, or the records of
`kalux_reviews_v1` its grant gives it (part 8).

| Step | The public chain | The other party | The proving service |
|---|---|---|---|
| The interview message | That a letter was sent (as every message) | The three texts | The sealed text, and what it sees of every letter |
| The `offer` message (the words) | That a letter was sent, or its pages | Every term and the letter | The sealed text only: never the terms, never `terms_salt` |
| `offer` | That it was called, when | The `JobOffer`: business, deadline, kind, terms hash, partner id | Both accounts, the nonce, the offer id, the deadline, `about`, the kind, the terms hash, the partner id |
| `extend` | That it was called, when | The slip: the new deadline | Both accounts, the offer id, both deadlines, the copy's other members |
| `accept`, `accept_extended` | Which of the two was called, when, `valid_until` | The business gets `JobAccepted`: the job id, the onward account, the hand-off value. Whoever holds the onward account gets `Accepted`, and the address that signed the acceptance | The offer, the slip, the acceptor's salt, the onward account, the job id and the hand-off value: so the acceptor's account, the onward account and the future review together. The credits record that pays the fee |
| The export | Nothing: it never touches the chain | Nothing | Nothing: it never passes through the wallet |
| `add_partner`, `retire_partner` | The id and its status | Nothing more | Nothing private: every input is public |
| `review` (unchanged) | The review and the job id, as today | As today | As today |

Part 3, "What is public", has the full list of what each call shows and what counting gives.

Five things follow.

- **The onward account.** If the acceptor uses one account in Kalux and in the partner app, that
  app can see that account's other job offers, slips, review tickets and review records, and so
  which public reviews are this account's, unless Shield keeps it to the narrow grant of part 8.
  If the acceptor names another account as onward, the partner app is given that account's
  records only, and the business learns that second account (it is in `JobAccepted`). That
  account's `Accepted` record still carries, sealed to it by the network, the address that signed
  the acceptance: the Kalux account. A partner app learns it if Shield hands it over with the
  record. The page says all of this before Accept.
- **The business's account.** The business opens its own account in the partner app, so that app
  can see the business's offer copies and acceptances: to which accounts, with which hashes. Not
  the words.
- **The review.** `JobAccepted` holds the job id beside the onward account, so a partner app the
  business opens its account in can tell which public review belongs to which hand-off and which
  partner-app account. The acceptor cannot prevent it. The partner contract forbids reading
  `job`, and the grant of part 8 leaves it out; Kalux cannot enforce either. The business can
  already do this; the partner app would be one more.
- **The function name.** `accept_extended` says publicly that some offer had been extended. It
  says nothing about which, or whose. This cannot change after the one deployment (part 14).
- **The explorer's operator** (today the company that also runs Shield's default proving service)
  sees, from the browser's address: the edition check before every write, and the transaction id
  while it is followed; before an offer, the read of `partners`; before Accept, the reads of the
  business's name and kind and of `partners`. So it can pair an address on the internet with an
  offer or an acceptance and the business looked up for it. It does not learn the partner (the
  app reads every id it knows, part 9), nor the recipient's kind once it is kept with the
  conversation (part 2). A partner app's reads of the edition and of `partners[id]` show it that
  a hand-off is being taken.

What the proving service keeps after it has proved is not known to Kalux. This document says
what it sees "when it proves" and promises nothing about afterwards.

### What Kalux's pages and documents may now say

Each of these is true once the slices that build it have landed, and only then (K-04):

- "A job offer, its terms, its deadline and its acceptance are private. The chain shows which
  step was taken and when (an offer made, a deadline moved later, an acceptance, an acceptance
  of an offer whose deadline was moved) and, for an acceptance, the last block it may land in."
- "The terms go sealed to the other side. The chain holds only a salted hash of them, in private
  records."
- "Accept appears only when the terms you were sent match the offer."
- "Once sent, an offer cannot be withdrawn or shortened on chain. The business can move its
  deadline later. This app stops showing Accept while the business does not hold its name, or
  while the partner app the offer names is not on Kalux's list."
- "Accepting gives each side a private hand-off record. Kalux moves no money. The agreement and
  the payment are for a partner app to make from that record; taking a hand-off to Hewn is being
  built."
- "You choose the account that takes the hand-off to the partner app. If it is the account you
  use here, that app can see this account's other job offers and review tickets, and so which
  reviews you wrote. If it is another account, the app sees only the hand-offs sent there; it may
  still learn this account's address, because the network gives every record the address that
  signed for it."
- "Kalux hosts no interview: it sends your time and place to the other side, sealed."
- "Shield's proving service sees both accounts, the account you name for the hand-off, the kind,
  the deadline, the terms hash, the partner and the hand-off value when it proves, and can tell
  which review is yours. It never sees the terms or the export code."
- "Move credits to private ahead of time. Doing it just before you send points at what you send."

What they may not say: that a partner app is checked or endorsed by Kalux; that the partner app
sees only one record; that naming another account hides your Kalux account from the partner app;
that an offer cannot be closed (this app closes one when the business gives up its name or the
partner is retired); that the export code cannot be guessed (part 7 gives the numbers).

### The rules

- **K-01** holds. Everything tied to a person here (who offered what to whom, the pay, the dates,
  the letter, the onward account, the acceptance) is in private records, in the sealed
  conversation or in the vault. The program enforces it: no function takes any of it as a public
  input, and `offer`, `extend` and both acceptances pass nothing to on-chain code but
  `valid_until`. `programs/run_tests.py` checks that for `accept` today; slice H2 makes it check
  all four, from the built program. What the program cannot enforce, and the pages say: the
  network seals the acceptor's address into `Accepted` for the onward account.
- **K-03** holds. The one new mapping, `partners`, holds a partner app's id and status: meant to
  be public, about an app, written by the admin. No counter, nothing per offer or per account.
- **K-04** holds if the pages follow the list above. The partner side is "being built" until a
  partner has built it and been added; this document carries its status in its first lines.

## 11. Forgery and misuse

| The attempt | What stops it |
|---|---|
| A business invents an acceptance | The other side's partner app starts only from its own user's `Accepted` record, which only an acceptance mints, signed by the acceptor |
| An acceptor invents one | The business's side starts only from its own `JobAccepted`, minted the same way, from a `JobOffer` only `offer` mints with the business's signature |
| A changed page or wallet | It fools only its owner. Each side checks its own record, and the agreement needs both to sign |
| A nonce reused with other terms, kind, partner or conversation | Another offer id; its slips fit only that offer |
| The same offer lands twice (the business's app sends a failed offer again with the same nonce, or a business repeats everything) | Two `JobOffer` records with one id. Kalux's acceptor accepts one and shows the other as a second copy (part 5). A changed app can accept both: two tickets, two hand-off values. The business signed both sends; the program cannot stop it without a public entry per offer, which decision 1 rules out. The business's app says so when it reads two `OfferCopy` records (part 5) or two `JobAccepted` records (part 7) with one offer id, and a partner app when it reads two records with one terms hash (part 8) |
| A business repeats an accepted offer to make the acceptor's page say "accepted" for a new job | The page shows a second copy, never "accepted" (part 5). A new job with other terms has another offer id |
| A business and an acceptor repeat nonce and salt together | The job id and hand-off value repeat. `review` refuses a job id that has a review; the partner's program refuses a used agreement id. One review, one agreement: nothing gained |
| Accepting twice | An acceptance spends the `JobOffer`. A record is spent once; both accept functions take it |
| A slip for another offer | `slip.offer_id == offer.offer_id`, and an offer id binds what the offer says |
| A slip from another business | `slip.business == offer.business`; and an offer id is a hash that binds its business |
| A slip used twice | A slip is a record, spent once; so is the offer it goes with |
| An old slip after a newer one | Allowed, to the old slip's own deadline, which is earlier. Each slip is a promise the business signed and cannot take back, the same as the offer |
| A slip to an odd height, or to one far ahead, to take Accept away | The acceptor's app ignores a slip that does not count and keeps the earlier deadline (part 5). On chain such a slip works, and a changed app can use it; the business signed it |
| The same offer sent again with an earlier or an odd deadline, to shorten it or take Accept away | An offer id does not bind the deadline, so the business can sign it. The acceptor's app takes the latest deadline that counts among all copies and slips, whatever order the records come in (part 5). On chain the first copy stays acceptable until its own deadline |
| Extending someone else's offer | `extend` spends an `OfferCopy`, which only its owner can spend. The slip's `business` and owner come from that record; no input chooses them |
| Onward is the business, or zero | Refused in the circuit by both accept functions |
| Onward is an account that is not the acceptor's | Allowed: it is the acceptor's choice and signature. Whoever holds that account can take the hand-off to the partner app, and the agreement still needs the business. The business's page shows the address and says to confirm it (part 2) |
| An `Accepted` record put into the wallet of someone who never asked | It is not consent. The partner app starts nothing from it (part 8) |
| A mistyped onward address | The hand-off is lost: the `JobOffer` is spent. The page shows the address again and says so before signing (part 2) |
| Terms that hash the same but read differently | One byte string has one reading, and every reader reads by the same list of code points (part 4). The format rule refuses characters that draw nothing, turn direction or hide words. Both apps show what they decoded from the hashed bytes. Finding two byte strings with one hash means breaking SHA3-256 cut to 248 bits |
| A second `offer` message with better terms beside a record with worse ones | Terms are drawn only in the panel of the record they hash to (part 5) |
| Guessing the pay from the hash | The 32-byte salt |
| A record taken to the wrong partner | The partner id is in the record and in the hand-off value. Each partner refuses an id that is not its own |
| An offer with a partner id that is not on the list | The acceptor's app shows no Accept (part 9). The program does not check, on purpose |
| An upgrade that mints records | The admin key can change the program. A partner refuses every hand-off while the edition or the text on chain differs from its pin, reads both fresh after the record and again before signing, and reads every edition in between before moving the pin (from edition 0 for a first pin). If one of them could mint or change a hand-off record, the pin does not move and the hand-off continues only under a new program id. The agreement still needs both to sign in the partner app. This is the cost of decision 3 |
| The admin's other powers | Public, and no upgrade is needed: `add_partner`, `retire_partner` (final, at once) and `set_offer_fee` (stops new offers only). None touches an offer already made, on chain |
| A program in the middle | Every signed function requires the caller to be the signer |
| A replayed or swapped export | The export is only the words. It opens only with the code and the hand-off value, it is trusted only against the user's own record, and a used agreement id is refused |
| A stolen export file | Part 7: the hand-off value and the code are both needed |
| A hand-off taken up long after | The partner's staleness check (part 8) |
| One side uses up the agreement id alone | The contract forbids it: only an agreement both signed uses an id up (part 8) |
| A business that never takes the hand-off anywhere | Nothing forces it. The acceptor keeps the review ticket and can say so in a review. Kalux's page says that the agreement is made in the partner app and is not made by accepting |
| A lookalike of the partner's site | Kalux gives no link, so the person finds the partner's address alone. A site that gets the wallet connection, the file and the code gets everything. The partner's name in Kalux is words, and the pages say Kalux does not vouch for any site |
| A partner app that breaks the contract | Kalux cannot stop it. The admin can retire it, which stops new offers naming it. The onward account and the grant limit what it could see |

No withdrawal has a cost, said plainly: every re-offer (changed terms, a retired partner, a wrong
onward address, a hand-off the partner refuses) leaves the old offer acceptable on chain until
its deadline, and so two possible tickets for one job.

## 12. What changes in Kalux, and what stays

### The program

`programs/kalux_reviews_v1`: everything in part 3. Its README; the reviews section of
`programs/README.md` (interface, "What is public", the `@admin` line, "Deployment sizes" through
`measure.py --write-readme`); `programs/run_tests.py` (`DIRECT_FUNCTIONS` 8, not 6;
`ADMIN_FUNCTIONS` 5, not 3; `DIRECT_RUN`'s `offer` with eight inputs; `PUBLIC_OFFER` with `kind`,
`terms`, `partner`, `ext`; `accept` with `onward`, and `accept_extended` with a hand-written slip,
in `DIRECT_PUBLIC`; the extension pass and the `leo run` refusals of part 13; the public shape of
all four functions read from the built program). `programs/testing/kalux_party_reviews` and
`kalux_relay_reviews`: the `offer` and `accept` wrappers rewritten, `extend` and
`accept_extended` added to both, `add_partner` and `retire_partner` to the party. The program's
own tests: 95 of the 107 call `offer` or `accept` and gain the new arguments and outputs; the new
cases go in files of their own. `review`, `revise`, `withdraw`, `reply`, the admin's removals,
the mappings of reviews and the job id stay as they are.

### Crypto

`packages/crypto`: three tags in the registry, `KALUX::TERMS::v1`, `KALUX::HANDOFF_EXPORT::v1`,
`KALUX::HANDOFF_LOCATOR::v1`, and the export's seal and open over what the package already has
(SHA3-256, PBKDF2, AES-256-GCM). `KALUX::HANDOFF::v1` is the program's, listed in
`docs/architecture/ARCHITECTURE.md` beside the offer id and job id tags.

### Core

- New `terms.ts`: the three forms, encode, strict decode by the format rule's code points alone,
  the hash, the test vectors with their must-refuse and must-read cases.
- New partner table: id, name, one line.
- `message.ts`: `offer` reshaped, `accept` deleted (part 5). `interview` unchanged.
- `application_flow.ts`: "accepted" comes from the chain, not from a message.
- `review.ts`: `acceptByFor` and `isAcceptBy` for any whole number of days, 1 to 365, and the
  test of a deadline that counts (part 5).
- The `jobs` collection goes to version 2, in slice H2 with the app's writers of it (part 13),
  not with the rest of core. An offered job gains the kind, the partner id, the
  terms bytes, the offer id once read, the current deadline and its earlier ones and, once
  `JobAccepted` is read, the onward account and the hand-off value. A received job gains the
  kind, the partner id, the terms bytes, the slip used, the onward account and, when this account
  holds `Accepted`, the hand-off value. Version 1 was never written on a real build (sends stop as
  "not live" before the vault), so nothing is migrated.

### Chain

`packages/chain/src/programs/reviews.ts`: the record tables of part 3, `OFFER_SEED_STRUCT` with
its nine members, `HANDOFF_SEED_STRUCT`, the inputs of `offer` (eight), `extend`, `accept` (with
`onward`), `accept_extended`, the two admin functions, reading `partners`, the function table,
and the contract tests that hold them against the program's source and `programs/README.md`
(`reviews.test.ts`, `readme_contract.test.ts`). These land with the Leo change, in slice H2: the
contract tests fail the moment `main.leo` changes without them.

### Wallet

`send.ts` takes up to two records of the called program in one call, where it refuses more than
one today (`more_than_one_record`; its words in `record_words.ts`), each checked as one is now,
with a private fee only. `offer` is marked private fee only in chain's function table, so the
wallet refuses a public fee for it too. The record probe gains the two-record step and the other
steps of part 14.

### The app

- `app/src/reviews`: sending with terms, kind and partner; the message before the offer; the
  acceptor's check; the onward account; both acceptances; extending; the export. The
  `job_offer_sends` collection gains extension entries, and an acceptance entry gains the onward
  account and the slip. Exports and codes are never kept.
- The other side's account kind is kept with the conversation once it has been read on chain,
  and an offer uses the kept kind: one read fewer for the explorer's operator to see.
- `findOffers` groups the unspent `JobOffer` records by offer id and judges each group by check
  7 of part 5. It no longer keeps the first copy Shield lists (`seen`) and judges by that one
  (built in slice H8).
- An `OfferCopy` is matched to a kept offer by `to` and `about` alone, never by `accept_by`,
  which `extend` changes (`copyOf` matched by all three before slice H8; `copiesOf` now). The offer id is kept once read;
  `JobAccepted`, slips and later copies are matched by it. Extend is not offered once a
  `JobAccepted` with the offer id is read.
- Pages: the terms form for each kind, the partner choice, the deadline in days, the kind 3
  Accept for a business (`OfferPanel.tsx`), the onward choice with its notice, "Extend", "Export
  for the partner app" with the code shown once, the interview form.
- Words: `NOTE_OFFER_SENT`, `NOTE_OFFER_ACCEPTED` and `components/reviews/copy.ts` stop saying
  "paying for the work happens in Hewn" and say what part 10 allows.

### Documents

`docs/architecture/ARCHITECTURE.md`: "Job offers and reviews", the tags, the storage names, and "The
wallet" (one record becomes up to two; six functions take a record: `accept`, `accept_extended`,
`extend`, `review`, `revise`, `withdraw`). `README.md`. `docs/product/PRODUCT.md` where it speaks of
payment. `programs/kalux_reviews_v1/program.json`, the description. And these published sentences,
named by their row, since line numbers move:

- `docs/product/PRIVACY_MODEL.md`, row "A job offer and its acceptance", the notes: "A business
  sends an offer from a conversation, and the other side finds, checks and accepts it. The words of
  the terms go sealed in the conversation; the offer's records hold a salted hash of them, the kind,
  the deadline and the partner app the business picked, all private. Public is which step was taken
  and when (an offer made, a deadline moved later, an acceptance, an acceptance of an offer whose
  deadline was moved), and for an acceptance the last block it may land in, always 1,200 blocks
  after the block the app read. A long offer's sealed words go as pages just before it, so their
  number shows its size to within 7,936 bytes. Every call pays a private fee. Shield's proving
  service sees both accounts, the account named for the hand-off, the deadline, the terms hash and
  the partner, never the terms. Accepting gives each side a private hand-off record. Kalux moves no
  money; making the agreement and paying, from that record, in a partner app is being built
  (decision 17)."
- `docs/product/PRIVACY_MODEL.md`, row "Reviews of a business", after "and so does Shield's proving
  service while it proves": "A partner app can too: one the business opens its account in can read
  the job id beside the hand-off, and one the writer opens their Kalux account in can read their
  tickets. The partner contract forbids it (`docs/architecture/HANDOFF.md`, part 8); nothing in
  Kalux can stop it."
- `programs/README.md`, `kalux_reviews_v1`, "What is public":
  - "How many reviews a business account has", last clause: "No mapping counts offers, extensions
    or accepted jobs, for a business or for anyone; the calls themselves can be counted across
    all of Kalux, never per account (the rows below)."
  - "The last block an acceptance or a review may land in": "`accept`'s one on-chain argument"
    becomes "The one on-chain argument of `accept` and of `accept_extended`", and the bound is
    "the deadline the acceptance uses, which is the slip's when a slip is used, or the end of the
    review window".
  - "The offer's deadline" becomes: "An offer's deadlines (`accept_by`): its first and each
    extension's | Nowhere on chain: a private member of the offer, its copy, each slip, the
    ticket and the two hand-off records | Nothing from the chain, since the app never names one
    as a `valid_until` | The two parties, whoever holds the onward account, a partner app either
    side opens its account in, and Shield's proving service".
  - "That an `offer` or `accept` happened" becomes: "That an `offer`, an `extend`, an `accept` or
    an `accept_extended` happened | The function name | That some offer was made, had its
    deadline moved later, or was accepted, and whether the accepted offer had been extended. Not
    who or to whom, when the fee is private. Anyone can count each across all of Kalux; while few
    accounts use it, the time of a call can point to a business known to be hiring | Everyone".
  - "The customer's account", who knows: "The business (it made the offer), Shield's proving
    service while it proves, a partner app either side opens its account in (the business's
    `JobAccepted` holds the onward account, the acceptor's own unless it names another, beside
    the job id), and whoever holds the onward account: the network seals the signer's address
    into every record for its owner. Someone who knows when the customer hired the business may
    match the review's height".
  - "That two reviews share a customer", who knows: "The business, Shield's proving service, and
    a partner app either side opens its account in: the business's `JobAccepted` pairs each job
    id with an onward account, and the acceptor's tickets carry their job ids".
  - "Offers, tickets, authored records" becomes: "Offers, copies, slips, tickets, hand-off
    records, authored records | Private records | Nothing | Their owners, through their view
    keys, and any app an owner connects with a grant on this program's records, a partner app
    included".
- `programs/README.md`, "The customer is not named": "The business knows it, Shield's proving
  service sees it when it proves, a partner app either side opens its account in can work it out
  from the records".
- `programs/README.md`, the sentence "Nobody else can test … that takes the offer id" becomes:
  "Nobody else can test "was this review written by account X": that takes the offer id and the
  acceptor's salt. The offer id is also in the hand-off records, so a partner app may hold it;
  the salt is in no record."
- `main.leo`, the header: "`accept` and `accept_extended` publish only the height they are good
  until; which of the two was called says whether the offer had been extended." And an offer id
  is "a hash of everything the offer says but its deadline".
- `app/src/reviews/README.md`, "What is public": "For an offer and for an extension, only that
  the function was called. For an acceptance, `valid_until` and which of the two acceptances it
  was." And its account of sending, finding and accepting, as parts 2 and 5 have them.

Found on the way and not part of the hand-off: the network's sealed sender also touches what
`docs/product/PRIVACY_MODEL.md` says of messages ("Messages after the hello do not name their
sender") and the letters rows of `programs/README.md`. That needs its own check and its own pull
request.

### `docs/plan/PLAN.md` and `CLAUDE.md`

`docs/plan/PLAN.md` is where a session reads what is built, and `CLAUDE.md` says to stop when the
code contradicts it. So each decision says what is designed and what is built, and nothing goes
under a "Built" heading before the slice that builds it.

- **Decision 17**, new wording, in H1, marked "Settled by Joshua, 2026-12-04; reworded
  2026-12-13": "Kalux never moves money for a job. Accepting a job offer in Kalux gives each side
  a private hand-off record; the agreement, payment and the channels after it are made in a
  partner app (Hewn is the first) from that record." It replaces the decision's first two
  sentences; "No Kalux program or page has a payment path" and the sentence on fees stay. After
  it, also in H1: "**Designed, not built:** the hand-off records
  (`docs/architecture/HANDOFF.md`, slices H2 to H10). No partner app can take a hand-off yet."
- **Decision 18**: unchanged in meaning. In H1 it gains, after its settled sentence and before
  "Built, not deployed": "**Decided 2026-12-13. Designed, not built**
  (`docs/architecture/HANDOFF.md`): a business may accept another business's offer of kind 3,
  and so review it." Also in H1, "which is the hand-off to Hewn (Kalux moves no money, decision
  17)" becomes "(Kalux moves no money, decision 17)": what is built today hands nothing to
  anyone. Nothing else under "Built, not deployed" changes in H1. Its sentence on which calls
  spend a record gains `extend` and `accept_extended` in slice H2, when the program has them; H2
  also writes there that no page sends an offer until H7. "Designed, not built" comes off the
  kind 3 sentence in H8.
- **Decision 23** (new), the hand-off to partner apps, in H1: settled by Joshua, 2026-12-13. One
  paragraph that names the eight decisions at the head of this document, each in a sentence, and
  says "Nothing new is public beyond the fact that a function was called". It ends: "The format
  is `docs/architecture/HANDOFF.md`. **Designed, not built:** the slices are in part 13 of that
  document; the partner side is not started."
- A row for the hand-off in the plan's "Now" table, in H1: designed 2026-12-13, not built, with
  the Leo change as its next step. Part 14's questions go under "Waiting on Joshua", one row
  each, but the length of a day, which has its row already.
- **K-10** gains one sentence, also in H1: "Kalux publishes its hand-off format; other apps may
  read it; Kalux reads, links and calls nothing of theirs." Nothing else in the rule changes.

Each later slice changes the plan's lines in its own pull request, to what that slice built and
no more.

### Left for later

- The partner side. It is Hewn's, starts after Kalux is deployed, each screen on Joshua's
  greenlight, and is not part of Kalux.
- An interview outside a job posting.
- Changing terms after sending, or a counter-offer: today that is a new offer.
- A second source for the explorer's answers.
- USDCx in the terms: it comes with a format `02` (part 4).
- Kalux's own reads of reviews do not check the program's edition; only writes do. Existing
  code, outside the hand-off.

Not for later, because they freeze at the one deployment: the two accept functions and where the
hand-off records live. Both are in part 14.

## 13. The order to build

Each slice is one pull request. Its row in `docs/plan/PLAN.md` changes in the same pull request. The
slices keep the names of the first draft; the rows are in the order to build. H3, H4 and H5 need
nothing of the program and land before H2, so that H2's change to the app hashes real terms and not
a placeholder.

| Slice | What | Done when |
|---|---|---|
| H1 | This document at `docs/architecture/HANDOFF.md`, with its rows in `docs/README.md` and `CLAUDE.md`; decisions 17, 18 and 23 and the hand-off's row in `docs/plan/PLAN.md` | Every path this document cites exists in the tree or is named in parts 12 and 13 as new (`scripts/check_docs.py` holds the links and the paths that end in `.md`; the other paths are checked by hand or by a script in the pull request); CI is green; the three decisions read as in part 12, each with its "Designed, not built" line, and nothing new stands under "Built" |
| H1b | K-10's sentence in `CLAUDE.md` | In H1's pull request, which is about the design the sentence states; nothing else in the rule changes |
| H3 | Core: the terms format, its hash, the partner table | The three vectors of part 4 reproduce byte for byte; every must-refuse case is refused and both must-read cases are read; every refusal of "Reading is strict" has a test; the reader's code uses no `normalize`, no `trim` and no Unicode property escape; `acceptByFor` gives a multiple of 28,800 for 1 to 365 days, never 366 days or more ahead |
| H4 | Core: the `offer` message reshaped, `accept` deleted. The `jobs` collection is not touched here: the app writes it, so it moves in H2 with its writers | A message round-trips to the same terms bytes; an `accept` message no longer parses; the application flow reaches "accepted" from a record; the whole workspace still typechecks |
| H5 | Crypto: the three tags, the export | The vector of part 7 reproduces (key, locator, the file's SHA-256); terms of 1,022 bytes give a 1,085-byte file and terms of 1,023 bytes a 4,157-byte one, and so at the other boundaries of part 7; a wrong code, a wrong hand-off value, a changed header byte, each bad padding of part 7 and a size that is not one of the four are each refused |
| H2 | The Leo change (say so first, K-12): the program, its tests, the two testing programs, `run_tests.py`, measured again. In the same pull request, because chain's tests hold the bindings against `main.leo` and `programs/README.md`: chain's bindings (`packages/chain/src/programs/reviews.ts`, the function table, their tests), and the app's existing offer and accept path changed only as far as its callers and fixtures need (`app/src/reviews/service.ts`, `test_support.ts`): `sendOffer` takes the kind, the terms and the partner id from its caller and hashes the terms with core; `acceptOffer` names this account as onward; the `jobs` collection goes to version 2 here (`packages/core/src/review_vault.ts`), with the members a later slice fills left empty. The conversation page shows no "Make an offer" from this slice until H7 ("Job offers are being rebuilt"): it has no terms form yet | See below |
| H6 | The wallet's two-record write; `offer` private fee only | The fake Shield spends an offer and a slip in one call; a function listed with three records is still refused; a public fee for `offer` is refused |
| H7 | App: sending. The terms forms, the partner choice, the deadline, the message then the offer | Over the scripted chain: an offer of each kind is sent in two approvals, the vault is written before Shield, a retired or unknown partner is refused, a failed offer after a sent message can be retried and has the same offer id and the same deadline; `partners` is read for every id in the table whatever is picked; the page says a new offer does not cancel the old one |
| H8 | App: receiving. The acceptor's check, the onward choice, kind 3, both acceptances, extending | Over the scripted chain: each failure of part 5's check hides Accept with its own words; a business accepts a kind 3 offer and holds a ticket; an extended offer is accepted with the latest slip after the first deadline; a slip to a height that is not a multiple of 28,800, or 366 days or more ahead, is ignored and Accept stays with the earlier deadline; two unspent copies with one offer id and different deadlines show the later one that counts, whatever order Shield lists them in; a copy whose deadline does not count never hides Accept while another copy's counts; a slip is sent with the copy whose own deadline is the latest that counts; `valid_until` is the height read plus 1,200 in both acceptances and is refused, not clamped, within 1,200 blocks of the deadline used; an unspent `JobOffer` whose offer id has a ticket shows as a second copy and nothing is signed; words that hash to no record show no terms; onward as the business is refused before Shield; a typed onward address is shown again before signing; an offer extended on another device is still found, not sent again, and shows as accepted |
| H9 | App: the export and the interview message | An export made on one side opens with its code in a test reader that runs the seven checks of part 7; no export or code is in the vault afterwards; two `JobAccepted` with one offer id show the warning; an interview message is sent in one approval and `where` is never a link |
| H10 | The words: pages, notes, `docs/product/PRIVACY_MODEL.md`, `docs/architecture/ARCHITECTURE.md`, the READMEs | No page or document says paying happens "in Hewn" as a fact about today; each sentence of part 10 appears only where its slice has landed; the published sentences of part 12 read as written there; the partner side reads "being built" |

**H2 is done when** `run_tests.py` passes: the direct-call pass with every case that needs no slip;
the extension pass with every case that needs `extend`, each `@should_fail` beside a twin that
passes; and `leo run` on the committed program, which refuses each hand-written-record case with the
instruction named below and reads part 3's vectors (the offer id, the job id, the hand-off value for
partner 1). The runner counts the signer line eight times and the admin check five, and fails unless
`offer`'s on-chain arguments are exactly `[]`, `extend` has no on-chain code, each acceptance's are
exactly `[valid_until]`, no input of the four is public but `valid_until`, and each makes the same
records whatever the partner id (2, 2, 3, 3). The tags script is in `programs/` and reproduces the
three tag constants. `programs/README.md` carries the new interface and sizes. `docs/plan/PLAN.md`
says, in decision 18 and in the row of slice 15, that job offers are being rebuilt and no page sends
one until H7. `pnpm test` passes.

The must-fail tests of H2:

- `offer`: kind 0; kind 4; terms 0; ext not 0; to oneself; to the zero address; a deadline past
  `MAX_ACCEPT_BY`; a nonce of 0 or wider than 31 bytes; a program in the middle; the offer fee
  not 0.
- `accept`: onward the zero address; onward the business; `valid_until` past the deadline; a
  height past `valid_until`; someone else's `JobOffer`; the same `JobOffer` twice; a program in
  the middle.
- `accept_extended`: all of `accept`'s, and a slip for another offer; a slip of an offer that
  repeats the nonce, the acceptor and the business with other terms (or kind, partner, `about`);
  a slip from another business; a slip whose deadline is equal or earlier; `valid_until` past the
  slip; a slip used twice; someone else's slip.
- `extend`: an equal height; an earlier height; a height past `MAX_ACCEPT_BY`; someone else's
  `OfferCopy`; an `OfferCopy` already spent by an earlier `extend`; a program in the middle.
- `add_partner`: not the admin; id 0; an id already added; an id that was retired.
- `retire_partner`: not the admin; an id never added; an id already retired.

And that must pass: the same offer sent twice has one offer id, and the same salt then gives the
same job id and hand-off value through either acceptance; two salts give different ones; the
same nonce with other terms, kind, partner or `about` gives another offer id, and another
deadline alone does not; the same offer sent again with another deadline is two copies, each
accepted alone to its own deadline; a slip later than both is taken with either, and a slip that
is not later than one copy is refused with that copy and taken with the earlier one; a slip of
one copy of an offer fits its other copy; an old slip is
accepted while a newer one exists; `extend` after the deadline (an offer whose `accept_by` is
0); after `accept_extended` the ticket, `JobAccepted` and `Accepted` carry the slip's deadline
(the review window is then the ticket's, tested as today).

**How these are run.** In `leo test` a test is one transaction signed by one account, and a
record input must belong to the signer. In the direct-call pass the business is the test
program, so its `OfferCopy` cannot be spent there, and `offer` refuses an offer to oneself. On
the scratch copy, every test with `extend` stopped at "must belong to the signer" before its
first line, and each `@should_fail` among them passed for that wrong reason. So H2 adds:

1. An extension pass (`extension_tests/`): the direct-call copy with two more lines changed, in
   `offer` only, each found exactly once: `let business: address = std::ctx::caller();` reads
   `std::ctx::signer()`, and `assert_neq(to, business);` is removed. The signer is then business
   and acceptor, and one test offers, extends and accepts.
2. `leo run` on the committed program, no line changed, with hand-written records, as
   `DIRECT_PUBLIC` does today, each refusal matched to its instruction: a slip from another
   business (`assert.eq r1.business r0.business`: it cannot be made from minted records at all,
   since an offer id binds its business); someone else's `JobOffer`, slip or `OfferCopy` ("must
   belong to the signer": the network's rule, not a line of the program); `extend` and
   `accept_extended` through `kalux_relay_reviews` (`assert.eq self.caller self.signer`); and
   `review` with a ticket at `MAX_ACCEPT_BY` and `valid_until` 4,294,967,295, which must run.
3. A retire pass (`admin_retire_tests/`, added in H2's review): `retire_partner` needs an id that
   was added, and only the owner can add one, so "not the admin" would otherwise be refused for
   want of an id whatever the admin check did. The admin pass's copy with `add_partner`'s admin
   check removed, found exactly once there: a signer who is not the owner adds an id, and
   `retire_partner`'s admin check alone refuses its retiring it, beside the same two calls signed
   by the owner. A program in the middle is refused in the admin pass, whose admin check reads
   the signer only for its own test programs, with the id active.

A review after `accept_extended` cannot land in any pass where the business is the signer:
`kalux_names_v1`'s `register` names its caller, which in `leo test` is a program. So the
acceptance is tested to the three records, and the review from a ticket as today. A test program
holds at most 31 tests and a test's name at most 31 bytes, so the new cases go in files of their
own. Both passes and the `leo run` cases exist and pass on the scratch copy.

## 14. Open questions for Joshua

The eight decisions of 2026-12-13 are settled and are not asked again. These are his:

1. **When does Hewn go on the on-chain list?** At the one deployment, so offers can name it from
   the first day and their hand-offs wait until Hewn's side exists (the pages say "being built").
   With the 90 days of part 8, a hand-off made long before Hewn's side exists would be refused as
   too old, so Hewn's limit (question 3) has to allow for it. Or only once Hewn can take one;
   until then every offer is "No partner app", and an offer made without a partner can never be
   handed off later.
2. **The terms fields.** This document adds, beyond the lists in the brief: a title in every
   kind; the day the pay week starts and the work days (kind 1); warranty days (kind 2); payment
   days and a price per unit (kind 3); and a letter of at most 16,000 bytes. It takes US dollars
   only; USDCx waits for a format `02`. Slice H3 built part 4 as written, with its vectors, before
   this read; a change after it means new vectors, which is free until an offer is sent on a live
   build.
   The program sees only the hash.
3. **How long Hewn takes a hand-off after the deadline.** It is the partner's choice; this
   document suggests 90 days. Kalux's pages need the true number to say it.
4. **The record probe**, before `kalux_reviews_v1` is deployed, now has four more things to show.
   (a) Shield spends two records in one call: `credits.aleo`'s `join` with a private fee, so three
   unspent private credits records. If it cannot, no offer can be accepted past its first deadline.
   (b) Whether a record Shield lists carries its sender, a transaction id or a transition id, for a
   record received from another account (step 2 of `docs/operations/RECORD_PROBE.md` already prints
   the member names). (c) Whether Shield keeps an app to a `recordAccess` grant that names records
   and members and leaves `$sender` out (part 8). (d) The form of a record as Shield returns it, for
   part 8's example.
5. **The length of a day**, already waiting on him, also decides what "1 to 365 days" for a
   deadline and a partner's "90 days" mean on a clock: about 17 hours a day today.
6. **The export code: 16 characters, where the brief said 10.** Ten is 2^50: about 14 months for
   a thousand graphics cards, against the one outsider that knows the hand-off value. Sixteen is
   2^80 and one more group to type. Ten can be put back by changing one number and the vector.
7. **A partner retired while an offer is open.** This document hides Accept, so the offer closes
   in every honest app though its business cannot withdraw it, and the acceptor loses the
   acceptance and the review ticket. The other way: Accept stays, with "The partner app this
   offer names is no longer on Kalux's list. You can still accept and review; the hand-off cannot
   be taken there."
8. **Telling partners before an upgrade.** Does Kalux promise to publish the new edition and
   hash in part 8's table before it upgrades `kalux_reviews_v1`, so a partner can read the change
   first? Without the promise a partner learns of an upgrade when its check fails, and every
   hand-off pauses until it has read the new edition.
9. **Where the hand-off records live.** In `kalux_reviews_v1` (this document): a partner app is
   granted the reviews program, and what it can see beyond its two records depends on Shield keeping
   it to the grant of part 8 (question 4c). The structural answer would be a second program holding
   only the hand-off records, which the acceptances call, so a partner app is never granted the
   reviews program. It is not available today: it takes a call from one program into another inside
   one proof, which Shield does not do (`docs/architecture/ARCHITECTURE.md`, "The wallet"), and
   after the one deployment it could only be added beside the records of part 3, which stay. If the
   probe shows Shield does not keep to the grant, deploying as written means accepting what part 10
   says a partner app can see.

One consequence of decision 6, said here so that it is seen before the one deployment. It is not
reopened: this document builds the decision as made.

- Decision 6 has two ways to accept, with the offer alone or with a slip. On chain they are two
  functions, so every acceptance says in public whether its offer had been extended. That is the
  one new fact per acceptance this design publishes, and it cannot be removed later: an upgrade
  cannot take a function away or change `offer`'s outputs. The only shape without it has `offer`
  mint a first slip and one `accept` always take the offer and a slip; every acceptance then
  spends two records in one call, so probe step 4a would gate all acceptances and not only
  extended ones. If he wants that shape, it has to be said before slice H2.
