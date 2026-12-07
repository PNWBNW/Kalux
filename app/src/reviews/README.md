# Job offers

A business sends a job offer from a conversation; the customer finds it, checks it and accepts
it. Accepting is what will later let the customer review the business (`kalux_reviews_v1`,
decision 18 in `PLAN.md`). Kalux never moves the money for a job: once an offer is accepted,
paying for the work happens in Hewn (decision 17). The program is not deployed, so on the real
build every page says job offers are being built and nothing is sent.

The pages are in `components/reviews` (the panel in each conversation, `OfferPanel.tsx`, and the
"Job offers" page at `/offers/`), their words in `components/reviews/copy.ts`.

| File | What |
|---|---|
| `service.ts` | `sendOffer`, `retryOffer`, `giveUpOffer`, `checkOffersSent` for the business; `findOffers`, `acceptOffer`, `giveUpAccept` for the customer; every refusal (`OfferRefusal`, `AcceptRefusal`) |
| `port.ts` | The one door to the chain: an offer or an acceptance made into the wallet's write request, always with a private fee |
| `about.ts` | The `about` code that ties an offer to its conversation: 16 random bytes and the first 16 bytes of an HMAC-SHA256 of them under the conversation's pair key (`KALUX::JOB_ABOUT::v1`) |
| `kept.ts` | The vault's `job_offer_sends` collection: one entry per offer or acceptance on its way, its stage, why it failed and the transaction ids Shield gave |
| `test_support.ts` | A scripted chain that runs the program's offer and accept checks, and a port over it, for the tests |
| `offers.test.ts` | Send, find, accept; whole-day deadlines; the vault before Shield; every refusal; retry and give-up; the real write path through the fake Shield |
| `fee_rule.test.ts` | Reads this folder's and the pages' sources and fails on any public fee |

## Sending an offer

The business picks 7, 14 or 30 days (14 by default). The deadline (`accept_by`) is the last block
of a whole day (core's `acceptByFor`, 28,800 blocks a day), so it says little about when the offer
was made. Before anything is made, `sendOffer` refuses:

- `bad_days`: not 7, 14 or 30.
- `not_a_business`, `no_name`: the account kept in the vault is not a business with a name.
- `not_live`: the reviews or names program is not in this network's table.
- `person_account`, `name_not_held`: read fresh from the chain, the account is a person's, or no
  longer holds its name.
- `offers_closed`: the program's setting says no new offers.
- `no_conversation`, `not_connected`, `to_self`: the conversation is not in the book, is not
  connected (no pair key), or is with this account.

Then, in one vault transaction and before Shield is asked, it writes the offer to core's `jobs`
collection (`OfferedJob`: ref, conversation, customer account, the 31-byte nonce, `about`, days,
`accept_by`) and an entry marked "asking" to `job_offer_sends`. The random bytes are drawn outside
the transaction, which may run more than once.

## Accepting an offer

`findOffers` reads the account's records through Shield and the wallet's `spendableRecords`, keeps
only the JobOffer records whose `about` checks against one of the account's conversations (the
rest are counted and left out), and checks each one against the chain, read fresh:

- `bad_offer`: its `accept_by` is not the last block of a whole day (core's `isAcceptBy`). The
  program takes any height, but this app only ever sets whole days, so such an offer was not made
  here; it is refused before anything is kept or signed.
- `not_this_business`: the offer's sender is not the conversation's account, or that account does
  not hold the conversation's name now (its current key is not the conversation's).
- `person_account`: the sender is a person's account.
- `past_accept_by`: the deadline is passed, or less than 100 blocks away.
- An offer with no conversation is never listed; accepting it is refused as `no_offer`.

`acceptOffer` runs the same checks again just before signing, and also refuses `already_accepted`.
An offer shows as being accepted only while a try of it is with Shield, may have reached the chain,
or did; an acceptance that surely never reached it (declined in Shield, refused by the wallet,
Shield failed) leaves the offer open, checked again like any other, with why under it.
Before Shield is asked it writes an entry to `job_offer_sends` (offer id, conversation, sender,
`about`, `accept_by`, the last block it may land in). Every vault write here is checked first: a
working copy that would not read back is refused as `damaged` and nothing is written. The public `valid_until` is at most 1,200
blocks (about an hour) ahead and never past the deadline. An acceptance the chain refuses, or one
refused for a passed deadline, shows "This offer can no longer be accepted; do not start work".

The customer's accepted job (`ReceivedJob`) is kept only once the ticket is in its records, since
the job id exists only after acceptance. The business's `OfferedJob` gets the job id when
`checkOffersSent` finds the JobAccepted record.

## When a send fails

As in `app/src/post`: the entry stays with why it failed. An acceptance Shield said is on chain,
or one the explorer reads a try of as accepted, is marked landed and is never signed again, even
while Shield's list still shows the offer unspent; it stays kept (and cannot be given up) until its
ticket is read. **Try again** reads the chain again,
looks for the offer (an OfferCopy with the same customer, deadline and `about`) or the acceptance
(its ticket) first, and sends the same inputs, never different ones; the same nonce gives the same
offer id. **Give up** removes the entry, unless the last try may still land. One send per offer or
acceptance runs at a time (`kalux-offer-<ref>`, `kalux-accept-<offer id>`, through
`locks/hold.ts`).

## What is public

For an offer, only that the function was called. For an acceptance, `valid_until`. The fee is
always private; if Shield cannot pay it privately, nothing is sent. Shield's proving service sees
the inputs while it proves.

## Open

- Core's `jobs` collection keys a received job by its job id, which exists only after acceptance,
  so an offer on its way to acceptance lives only in `job_offer_sends`.
- An acceptance try Shield gave no transaction id for, which landed while Shield's list still shows
  the offer unspent, is sent again after the wait; the chain refuses the second, and the page then
  says not to start work for an offer that was accepted. The ticket shows on the next look.
- No nav entry: the page is reached from the panel's "All job offers" link.
- Seen only against the fake Shield; the record probe (`packages/wallet/RECORD_PROBE.md`) is still
  to be run.
- No review words are written or kept yet; those come with writing reviews.
