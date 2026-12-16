# Job offers and reviews

A business sends a job offer from a conversation; the account it is made to finds it, checks it
and accepts it. Accepting is what will later let that account review the business
(`kalux_reviews_v1`, decision 18 in `docs/plan/PLAN.md`). Kalux never moves the money for a job:
accepting gives each side a private hand-off record, and making the agreement and paying, from
that record, in a partner app is being built (decision 17; the format is
`docs/architecture/HANDOFF.md`). The program is not deployed, so on the real build every page says
job offers are being built and nothing is sent.

The customer of an accepted job then reviews it, revises the review once and may withdraw it; the
business replies once to each version; a business's profile shows its reviews. That is below,
under "Reviews".

The pages are in `components/reviews`: the panel in each conversation (`OfferPanel.tsx`, with the
offer form in `OfferForm.tsx` and "Export for the partner app" in `ExportPanel.tsx`) and the "Job offers" page at `/offers/`, with their words in
`copy.ts`; the "Reviews" page at `/reviews/`
(`ReviewsPage.tsx`) and the reviews on a profile (`ProfileReviews.tsx`, drawn by
`components/directory/ProfilePage.tsx`), with their words in `review_copy.ts`.

| File | What |
|---|---|
| `service.ts` | `sendOffer`, `retryOffer`, `giveUpOffer`, `checkOffersSent` for the business; `findOffers` (the acceptor's check), `acceptOffer`, `giveUpAccept` for the account an offer was made to; every refusal (`OfferRefusal`, `AcceptRefusal`) and every state an offer is found in (`OfferState`) |
| `deadline.ts` | Check 7 of the hand-off's part 5 on numbers alone (`chooseDeadline`): the deadline of an offer from every copy and slip, and which copy and slip an acceptance sends |
| `extend.ts` | `extendOffer`, `retryExtend`, `giveUpExtend` for the business: the deadline moved later with `extend` |
| `export.ts` | `exportHandoff`: the terms of an accepted job sealed for the partner app its hand-off record names (the hand-off's part 7), on a side that holds the record; `businessCanExport` and `acceptorCanExport` for the pages; every refusal (`ExportRefusal`) and `accepted_twice` with the hand-offs to choose from. Writes nothing |
| `window.ts` | `ACCEPT_WINDOW_BLOCKS` (1,200) and `beforeBound`: the last stretch before a deadline in which this app sends nothing. No imports, so the pages' words load without the service; `service.ts` re-exports both |
| `port.ts` | The one door to the chain: an offer or an acceptance made into the wallet's write request, always with a private fee |
| `about.ts` | The `about` code that ties an offer to its conversation: 16 random bytes and the first 16 bytes of an HMAC-SHA256 of them under the conversation's pair key (`KALUX::JOB_ABOUT::v1`) |
| `terms_form.ts` | The offer form's fields as typed, checked by the limits core's strict reader takes and the writing rule of the hand-off's part 4, turned into terms without their salt (`checkTermsForm`); the salt drawn and the terms bytes written when the offer is sent (`termsBytesOf`) |
| `kept.ts` | The vault's `job_offer_sends` collection: one entry per offer or acceptance on its way, its stage, why it failed and the transaction ids Shield gave; an offer's entry also says whether its words (the `offer` message) or the offer itself is on its way, and which message carries the words |
| `writing.ts` | `writeReview`, `reviseReview`, `withdrawReview`, `retryReview`, `giveUpReview` for the customer; `replyToReview`, `retryReply`, `giveUpReply` for the business; `checkReviews`; every refusal (`ReviewRefusal`) |
| `review_sends.ts` | The vault's `review_sends` collection: one entry per review change or reply on its way, how its last try ended, and for a revision or a withdrawal the review as it was before |
| `profile.ts` | What a profile shows: `readProfileReviews` (who holds the name, whether it moved, a page of the account's reviews), `shownEntries` (withdrawn and removed left out), `summarize` (the count and the average) |
| `test_support.ts` | A scripted chain that runs the program's offer, extend, accept, accept_extended, review, revise, withdraw and reply checks, and a port over it, for the tests |
| `offers.test.ts` | Send, find, accept; whole-day deadlines of 1 to 365 days; the message then the offer, in two approvals, for each kind; the vault before Shield; the partner list read whole; every refusal; retry and give-up at either stage; the real write path through the fake Shield |
| `receiving.test.ts` | The acceptor's check, each failure beside a twin that passes; kind 3 for a business; extending and accepting with a slip; copies and slips in any order; `valid_until`; an offer extended on another device; the onward account |
| `export.test.ts` | Exports from either side opened by a test reader that runs the seven checks of part 7, each refusal beside a twin that opens; the vault unchanged and holding no file, text or code; two `JobAccepted` with one offer id; partner 0, on the kept job or on the record itself; another onward account; an offer whose id is read but not accepted; words whose kind byte is not the record's, or that hash to it but do not read strictly, never sealed; words kept from the conversation |
| `deadline.test.ts` | Check 7 on numbers: each deadline ignored or refused beside a twin that counts |
| `terms_form.test.ts` | The form for each kind gives core's terms byte for byte; each input the reader would not take refused on its field beside a twin that passes |
| `kept.test.ts` | An offer entry with its stage and message, and one kept before them |
| `reviews.test.ts` | Write, revise, withdraw, reply; core's word rules; the vault before Shield; every refusal; retry and give-up for each; the profile's reads and average; the real write path through the fake Shield |
| `window.test.ts` | `window.ts` imports nothing, `service.ts` hands on the same values, and the pages' words take them from `window.ts` |
| `fee_rule.test.ts` | Reads this folder's and the pages' sources and fails on any public fee |

## Sending an offer

"Make an offer" in a connected conversation (`components/reviews/OfferPanel.tsx`) opens the form
(`OfferForm.tsx`). Each time it opens it reads `partners` on chain for every id in core's partner
table, in the table's order, whatever is picked later (`readOfferPartners`), and the other side's
kind of account: the one its hello carried, which the messages flow checked on chain when the
hello came in, or, when none is kept, read on chain then. It offers the kinds that account takes
(a job or customer work for a person's account, business to business for a business's), the terms
of that kind with every field of the hand-off's part 4 (`terms_form.ts`), the deadline as a whole
number of days, 1 to 365 (14 to start with), and the partner: "No partner app", always, and each
partner of the table active on chain. A retired partner, or one never added, is not offered. While
an offer of this business is already in the conversation, the panel and the form say a new offer
does not cancel it. On the real build the reviews program is absent: nothing is read, and sending
stops before Shield with "Sending opens when the reviews program is live. Nothing was sent."

`sendOffer` takes the days, the kind (1 a job, 2 customer work, 3 business to business), the terms
bytes as core's `encodeTerms` writes them (the form draws a new 32-byte salt for each offer,
`termsBytesOf`) and the partner id. The deadline (`accept_by`) is the last block of a whole day
(core's `acceptByFor`, 28,800 blocks a day), so it says little about when the offer was made.
Before anything is made, `sendOffer` refuses:

- `bad_days`: not a whole number from 1 to 365.
- `bad_terms`: the terms do not read strictly (core's `decodeTerms`), are of another kind than the
  one given, or hash to 0 (core's `termsHash`; the caller draws another salt).
- `bad_partner`: not 0 and not an id in core's partner table.
- `not_a_business`, `no_name`: the account kept in the vault is not a business with a name.
- `not_live`: the reviews or names program is not in this network's table.
- `person_account`, `name_not_held`: read fresh from the chain, the account is a person's, or no
  longer holds its name.
- `offers_closed`: the program's setting says no new offers.
- `partner_retired`, `partner_not_listed`, `chain_unreadable`: `partners`, read fresh for every id
  in the table whatever is picked, says the partner is retired or was never added, or could not be
  read (then no offer is sent, with or without a partner).
- `no_conversation`, `not_connected`, `to_self`: the conversation is not in the book, is not
  connected (no pair key), or is with this account.
- `wrong_kind`, `kind_unknown`: the kind does not fit the other side's account, or no kind is kept
  for it and the chain holds none.

Then it sends the `offer` message that carries the terms through the messages flow
(`messages/service.ts`, `sendMessage`): in the vault transaction that writes that message to the
outbox, before Shield is asked, it also writes the offer to core's `jobs` collection, version 2
(`OfferedJob`: ref, conversation, the other side's account, the 31-byte nonce, `about`, the kind,
the partner id, the terms bytes, days, `accept_by`; the members later slices fill, the earlier
deadlines, the offer id, the onward account and the hand-off value, left empty) and an entry marked
"asking" to `job_offer_sends`, at the message's stage, naming the message. A message refused
before Shield is refused as `message_refused` (a full outbox among them), a full offers collection
as `full` and a vault that does not read as `damaged`; then nothing is kept. Only once the message is on chain does the entry move to the
offer's stage and Shield is asked for the offer: two approvals, and one more for each page of a
long letter. A message that did not go leaves the entry failed at the message's stage, and the
offer is never asked for. The offer carries the terms hash, the kind and the partner, all private;
Try again sends the same ones, so the same offer id. The random bytes are drawn outside the
transaction, which may run more than once.

## Accepting an offer

`findOffers` is the acceptor's check of the hand-off's part 5. It reads the account's letters
first when the page gives the messages flow (so the `offer` messages are in the conversations;
Shield asks for those records too), then its reviews records through Shield and the wallet's
`spendableRecords`. The unspent JobOffer records are grouped by offer id: the same offer can land
twice, and its copies differ only in their deadline. A group whose `about` checks against none of
the account's conversations is counted and left out (check 1). Each other group is one offer,
judged as one, never by the copy Shield lists first, and found in one state, each with its own
words on the page and no Accept but the first:

- `open`: every check below passed.
- `second_copy` (check 8, made first): the offer id already has a ReviewTicket here, spent or not,
  or its job is kept. Nothing is signed for it.
- `accepting`: an acceptance of it is with Shield, may have reached the chain, or did.
- `not_this_business`, `person_account` (check 2, read fresh): the sender does not hold the
  conversation's name now, or is a person's account.
- `unknown_kind` (check 3): a kind other than 1, 2 or 3, or an `ext` other than 0. Chain's
  `decodeJobOfferAnyKind` reads such a record so it can be named.
- `kind_mismatch` (check 4): business to business for a person's account, a job or customer work
  for a business's.
- `partner_gone`, `partner_unlisted`, `partner_unknown` (check 5): the partner is retired on
  chain, never added, or not in core's table. `partners` is read for every id of the table, once.
- `no_terms` (check 6): no `offer` message from the other side in that conversation reads
  strictly, carries the record's kind at offset 1 and hashes to its terms.
- `bad_offer`, `past_accept_by` (check 7, `deadline.ts`): no copy's own deadline counts, or the
  deadline check 7 gives leaves 1,200 blocks (about 45 minutes at the pace measured on testnet,
  `MEASURED_PACE` in `../components/when/days_copy.ts`) or fewer (`beforeBound`). A candidate
  counts when it is a whole day (core's `isAcceptBy`) less than 366 days ahead; a slip or a copy
  that does not count is ignored, and the latest that counts is the deadline. When it is a slip's,
  the acceptance is `accept_extended` with that slip and the copy whose own deadline is the latest
  that counts.
- `unchecked`: the height could not be read.

An open offer carries the terms read from its words, which the page draws with the kind in words,
the letter, the deadline and the partner app; the words of an `offer` message that hash to no
JobOffer of this account (nor to a job kept here) are listed apart as words without an offer.

`acceptOffer(deps, offerId, onward)` runs the same check again just before signing, and also
refuses `already_accepted`. `onward` is the account that gets the hand-off record (`Accepted`):
null for this account; another address only when the offer names a partner app
(`onward_no_partner`), never the business (`onward_business`), the zero address (`onward_zero`) or
something that is not an address, a typo among them since an address carries a checksum
(`bad_onward`); the accept form says each in its own words before its confirm step. While an earlier try may still land, a try again keeps its
onward account (`onward_changed`), its copy (by the record's `_nonce`) and its slip. The page shows
a typed address again in full before Accept is sent.
An offer shows as being accepted only while a try of it is with Shield, may have reached the chain,
or did; an acceptance that surely never reached it (declined in Shield, refused by the wallet,
Shield failed) leaves the offer open, checked again like any other, with why under it.
Before Shield is asked it writes an entry to `job_offer_sends` (offer id, conversation, sender,
`about`, the copy's deadline and `_nonce`, the slip's deadline, the onward account, the kind, the
partner, the terms bytes, the last block it may land in). Every vault write here is checked first: a
working copy that would not read back is refused as `damaged` and nothing is written. The public `valid_until` is always the
height read plus 1,200 blocks (about 45 minutes at the measured pace), for `accept` and for
`accept_extended`, sent only while that is below the deadline used (the copy's own, or the
slip's) and never shortened to fit: every
deadline is a whole multiple of a day's blocks, so naming it would give it away and could pair the
review with this acceptance. An acceptance the chain refuses, or one
refused for a passed deadline, shows "This offer can no longer be accepted; do not start work".

The accepted job (`ReceivedJob`) is kept only once the ticket is in its records, since the job id
exists only after acceptance, with the kind, the partner, the terms bytes, the slip, the onward
account and, when this account holds the Accepted record, the hand-off value. The business's
`OfferedJob` gets the job id, the onward account and the hand-off value when `checkOffersSent`
finds the JobAccepted record; when the onward account is not the account the offer was made to,
its page says so.

## Following and extending an offer

`checkOffersSent` matches the business's OfferCopy records to a kept offer by `to` and `about`
alone, never by the deadline, which `extend` changes; once read, the offer id is kept and later
copies and the JobAccepted are matched by it. A copy with a later deadline (an extension from this
device or another) becomes the offer's deadline, the one before kept in `earlier`. Two unspent
copies of one offer are reported (`twice`), and the page says the offer reached the chain twice.

`extendOffer(deps, ref, days)` moves the deadline later, to the first whole day at least `days`
(1 to 365) ahead, which must be later than every copy's (`not_later`), with one approval: it
spends the unspent copy with the latest deadline. It is refused once a JobAccepted with the offer
id is read (`already_accepted`), and before the offer is on chain (`not_on_chain`). Its entry in
`job_offer_sends` keeps the deadline, so Try again sends the same one; a late extension is
harmless (the network refuses a spent copy, and the new copy is read whenever it lands), so Give
up forgets the entry.

A device restored from a saved-account file made before accepting has no entry in
`job_offer_sends` for that acceptance, and the JobOffer is spent, so it is not listed. `findOffers`
still keeps the job, from every unspent ReviewTicket of this account whose job is not kept and
that has no acceptance entry (`restorable`): the job, the business and `accept_by` come from the
ticket. The conversation is the one the accepted offer's `about` checks against when Shield still
lists that spent JobOffer; otherwise the connected conversation with the ticket's business account,
with an `about` made on this device under that conversation's pair key (the ticket does not carry
the offer's). Nothing is signed for it and no line is added to the conversation. A ticket whose
business has no connected conversation on this device is not kept, since core's `ReceivedJob`
always names one; the review can then be written from a device that has the conversation. A spent
ticket (its review written) is never kept this way.

## When a send fails

As in `app/src/post`: the entry stays with why it failed. For an offer whose words did not go,
**Try again** sends them first (the same outbox entry, or a new `offer` message with the same
terms when that one was given up on the messages page) and the offer only once they are on chain;
**Give up** gives the waiting words up too, so they never go without the offer. Try again reads
`partners` again for every id in the table, and refuses a partner retired since. An acceptance Shield said is on chain,
or one the explorer reads a try of as accepted, is marked landed and is never signed again, even
while Shield's list still shows the offer unspent; it stays kept (and cannot be given up) until its
ticket is read. **Try again** reads the chain again,
looks for the offer (an OfferCopy with the same customer and `about`, whatever its deadline) or the acceptance
(its ticket) first, and sends the same inputs, never different ones; the same nonce gives the same
offer id. **Give up** removes the entry, unless the last try may still land. One send per offer or
acceptance runs at a time (`kalux-offer-<ref>`, `kalux-accept-<offer id>`, through
`locks/hold.ts`).

## Exporting for the partner app

The hand-off record holds only the hash of the terms; the export carries the words to the partner
app (the hand-off's part 7). "Export for the partner app" shows on an accepted job on a side that
holds its hand-off record: the business always (its `JobAccepted`), the acceptor when the onward
account it named is its own (its `Accepted`). When it named another account, that account holds
the hand-off and the business gives it the terms in the partner app, so the acceptor's page says so
and exports nothing. An offer that names no partner app (partner 0) has nothing to export.

Each export reads this account's records through Shield (Shield asks before it shows them, as for any read; nothing is signed), takes the hand-off value
from its own record, and seals only words that read strictly, carry the record's kind and hash to
its terms: checks 6 and 7 of part 7, made here first so a file the partner app would refuse is
never made. The words come from the job kept in the vault, or, for an acceptor whose job was kept
from its ticket alone, from the other side's `offer` messages in the conversation. Crypto's
`sealHandoffExport` draws a new code, salt and nonce each time.

The page shows the code once, as `XXXX-XXXX-XXXX-XXXX`, with the file to save and its text form to
copy. They live only in the open panel: nothing is written to the vault, and closing the panel or
leaving the page forgets them. A lost file or code is exported again. When the account holds two
`JobAccepted` records with one offer id, the offer was accepted twice: the page says "This offer
was sent twice and accepted twice. One agreement is enough; a second is your choice." before
anything is sealed, and exports each hand-off on its own. The partner app is named in words from
core's table, never linked; no partner app reads an export yet, and the page says so.

## What is public

For an offer and for an extension, only that the function was called. For an acceptance,
`valid_until` and which of the two acceptances it was. Before an offer, that a message was sent in
the letters program (a long letter as several, so their number shows its size roughly). An export is made in the browser and sends nothing; reading the records goes through Shield as any read does. The fee is
always private; if Shield cannot pay it privately, nothing is sent. Shield's proving service sees
the inputs while it proves.

## Reviews

### Writing, revising and withdrawing

The customer writes one review per accepted job (`writeReview`): stars 1 to 5, tags from core's
list, and words, which may be left out. Before anything is kept, the words go through core's
review rules, not their shape alone: `validateReview` (stars, tags, at most 1,500 bytes, and the
personal-detail check: no street address, email address or phone number), then `packReviewWords`,
which runs the check again and fits them to the program's 992 bytes (`bad_words` with the form's
problems, `personal_detail`, `too_long`). Then, read fresh, it refuses:

- `not_live`; `no_job` (no accepted job with that id in this account); `already_reviewed` (kept
  here, or a review of the job on chain, shown, withdrawn or removed); `in_progress` (a change of
  this job is on its way).
- `records_unreadable`, `no_record`: Shield did not show the records, or the job's ReviewTicket is
  not among the account's unspent ones (the wallet's `spendableRecords`). A ticket for another
  business or deadline than the kept job's is refused as `bad_input`.
- `person_account`, `not_a_business`: the job's business account is not a business on chain.
- `past_window`: 1,200 blocks (about 45 minutes at the measured pace) or fewer are left before the
  window closes (core's `reviewOpenUntil`, 365 days of 28,800 blocks after the offer's deadline,
  about 265 days at the measured pace; `beforeBound`). `valid_until` is always the
  height read plus 1,200 blocks, so it never names the window's end, from which the offer's
  deadline could be worked out.

`reviseReview` (once) and `withdrawReview` spend the Authored record the last change gave back
(the highest revision unspent). They refuse a review that is not written here, not yet seen on
chain, or with a change on its way, and, read fresh, `removed`, `already_withdrawn` and
`already_revised`. A withdrawal clears the words, stars and tags on chain and hides the reply;
the chain keeps that a review of the job was withdrawn.

In every case one vault transaction writes the change to core's `reviews` collection
(`WrittenReview`, `onChain` false) and an entry marked "asking" to `review_sends` (with the review
as it was before, for a revision or a withdrawal) before Shield is asked.

### Replying

The business replies once to each revision of a review about it (`replyToReview`): the words go
through `validateReply` and `packReplyWords`; read fresh, it refuses `not_a_business`,
`no_review`, `not_yours` (the review is about another account), `not_shown` (withdrawn or
removed) and `already_replied` (a reply to this revision on chain). The reply (`SentReply`) and its
entry are kept before Shield is asked. A reply spends no record.

### When a change fails

As for offers. **Try again** reads the chain first: the change itself (the review, its revision,
its withdrawal, the reply) and each transaction id Shield gave; one found there is finished and
never sent again. Then it sends the same words, never different ones. **Give up** forgets a change
that surely never went (a revision or a withdrawal puts the review back as it was; a review is
removed), and one that can no longer land (a review past the last block any try named, a revision
or a reply whose review moved on, or a change or reply whose every try has a transaction id the
chain holds as rejected). Any other is marked given up, never sent again, and finished by
`checkReviews` once the chain shows it, or forgotten there once it can no longer land by the same
rules. A revision, a withdrawal and a reply name no last block, so one given up while it may still
land is kept until the chain answers; spending the same record twice is refused, so at most one of
a job's changes lands. For that reason a revision given up never holds up a withdrawal:
`withdrawReview` goes ahead from the review before the revision (a revision the chain shows by then
is finished first, and the withdrawal spends the record it gave back). One change per job, and
one reply per job and revision, runs at a time (`kalux-review-<job>`, `kalux-reply-<job>-<revision>`).

### What a profile shows

`readProfileReviews` reads who holds the name now (`owner_of`), whether that account is a
business (a person's account is never reviewed), and whether another account released the name
before (`released`: the moved-name mark, since reviews follow the account, not the name). Then a
page of 12 of the account's reviews, newest first. Withdrawn and removed reviews, with their
replies, are left out and counted; a review whose words do not read is a gap; a reply that does
not read is left out under its review, which says so.

The count is the number of shown reviews read so far. The average is their stars added up and
divided by that count, to one decimal place (`summarize`); withdrawn, removed and unread reviews
never count toward it. While more pages remain, the page says the figures are of the reviews read
so far.

Each review carries "From an account that accepted a job offer from this business". The profile
shows the limits (a business can still review itself through accounts it controls) and the notice
that a review shows the block it was written in, so someone who knows when a customer hired the
business may work out who wrote it, and that Shield's proving service sees the writer's account
while it proves. Nothing here reads, keeps or shows who wrote a review.

### What is public

For a review: the stars, the tags, the words, the business account it is about, the job id,
`valid_until`, and the blocks it was written and changed in. Never the customer's account, and
never the offer's deadline. Before a review is sent, the app asks the public explorer whether the
job already has one (`reviews` at the job id), so the explorer's operator sees that job id before
it is public. For a reply: its words and its block. Every call pays a private fee; if Shield cannot pay it privately,
nothing is sent.

## Open

- Core's `jobs` collection keys a received job by its job id, which exists only after acceptance,
  so an offer on its way to acceptance lives only in `job_offer_sends`.
- An acceptance try Shield gave no transaction id for, which landed while Shield's list still shows
  the offer unspent, is sent again after the wait; the chain refuses the second, and the page then
  says not to start work for an offer that was accepted. The ticket shows on the next look.
- Linked from each door's Your side (`SIDE_PLACES`, `components/app/SidePage.tsx`) and from the
  panel's "All job offers" link; not in the top bar.
- Seen only against the fake Shield; the record probe (`docs/operations/RECORD_PROBE.md`) is still
  to be run.
- `/reviews/` is linked from each door's Your side too, and from the "Review this job" links
  beside accepted offers.
- The page offers no "Tell the business first" step of its own: it links to the conversation.
- A device restored from a file saved before accepting keeps the job from its ticket only once it
  holds a connected conversation with that business (core's `ReceivedJob` names one); until then
  the review can be written only from a device that has it.
- A business reads the reviews of its own account a page at a time on `/reviews/`; a revision of a
  review it replied to shows the reply form again for the new version.
