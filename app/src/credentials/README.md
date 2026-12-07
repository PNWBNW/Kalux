# Credentials: asking and vouching

A worker asks a business it worked with for a credential, and the business vouches in answer
(slice C4; PLAN.md decision 20; the design in work-history.md). These are functions over the vault,
the messages flow, a credentials port and chain's `kalux_credentials_v1` and names bindings. The
pages are in `components/credentials`; the words in `components/credentials/copy.ts`. Reading and
showing kept credentials to someone else is a later slice.

| File | What |
|---|---|
| `service.ts` | Asking, vouching, issuing and retrying, giving up, delivering the words, settling what arrived, the list with each status read from the chain, replacing and withdrawing, and the worker's checking and keeping |
| `sends.ts` | The vault collection `credential_sends`: each issue or revoke handed to Shield and not yet seen on chain, and the `credential` message followed until it is seen delivered |
| `port.ts` | The one way a credentials write leaves: the wallet's write path, with a public fee |
| `test_support.ts` | Tests only: a fake credentials program and names program behind a scripted explorer, and a port that asks wallet's fake Shield before the fake applies the call |
| `credentials.test.ts` | The logic over the fake chain, between a worker and a business connected in messages |

`../messages/own_sent.ts` records a message this side sent by its kind: a `credential` through
core's `recordCredentialSent` (a note under the same id, never the seed), anything else through
`recordSent`. The outbox and the reading of this side's own slots both record through it.
`../messages/service.ts` gains `sendMessage`, which sends any message kind and lets the caller
write to the vault in the same transaction that puts the message in the outbox.

## The worker asks

Only in a connected conversation, only of an account the names program shows holding a business
name (read when asking). `askForCredential` makes a 32-byte secret, keeps it in the `credentials`
collection as a pending ask, and puts a `vouch_request` carrying the secret's lock (core's
`holderLock`) in the outbox, in one vault transaction: the secret is in the vault before Shield is
asked, and it never leaves the account. One approval in Shield.

## The business vouches

`vouchRoom` makes every refusal before anything is signed, in this order: not live, not a business
account, the conversation missing or not connected, no such request from the other side, an
address that is not one (chain's `isAddress` on both), the list full or the request already
answered, then reads: this account must hold its business name now, the other side must hold a
name, and it must be a person's (no vouching a business account for now).

`vouch` checks the words with core's `validateCredentialFacts` for the kind asked, then core's
`prepareCredential` makes the holder commitment in two steps (the lock from the request, then the
holder from the conversation's own account), the root under a fresh seed and the id. The entry,
with its seed, and a send entry are written in one vault transaction; only then is Shield asked to
sign `issue(id)` (chain's `issueCredentialInputs`, through the wallet's executor after the
pinned-edition check). A retry (`sendIssue`) reads the chain first: an issue that landed while its
answer was lost is marked issued and never sent twice, and while a try may still be on its way
(Shield asked less than 15 minutes ago, its end not known) nothing is signed. Every retry sends the
same id. `giveUp` drops an issue Shield surely did not send, with its entry and seed; one that may
have landed stays listed.

Once the chain shows it, `deliverCredential` writes the stage `delivered` and the message id to
follow, and puts the `credential` message (the name it was issued under, the seed, the 8 records)
in the outbox, in one vault transaction, before Shield is asked. When it lands it is recorded as
core's note, never with its seed. `settle` (run when the conversation or the list opens) marks
issued what the chain now shows, stops following deliveries seen in their conversation, and on each
`credential_kept` from that worker deletes the seed (core's `vouchedAfterKept`, which changes only a
delivered entry of that worker and that id).

Stages, in order: `saved` (kept, not on chain), `issued`, `delivered` (written before the opening
is sent), `kept` (the seed deleted).

`readVouched` lists every entry, newest first, with its status read by chain's `readCredential`.
`revokeCredential` marks one replaced or withdrawn (`revoke(id, why)`, one approval, public fee),
refused before Shield is asked when the entry is not this account's, is not on chain or is no
longer active; a retry reads the chain first. A replaced credential is answered again with the
same request and the same lock (`vouch` with `replaces`), and the worker keeps the new one in place
of the old. `clearEntry` removes a replaced or withdrawn entry from the list only.

## The worker keeps

`arrivals` checks each `credential` message the other side sent: it must answer an ask kept here,
come from the account the ask went to, open with the ask's secret (core's `openDelivery`), and be
on chain under that issuer with the key of the name it gives. `keepCredential` keeps only a ready
one: the opening replaces the ask (or the credential it replaces) in the `credentials` collection
and `credential_kept` goes in the outbox, in one vault transaction. One approval in Shield.

## What is left open

- The outbox entry of a `credential` message holds the message, seed included, until it lands; one
  given up while it may have landed keeps it until the outbox is tidied. The worker's received
  `credential` message stays in the worker's own conversation with its seed (their own vault).
- Setting aside, listing, showing and checking kept credentials is the reader's slice (C5).
- Nothing here is live: until `kalux_credentials_v1` is deployed, every write is refused as not live
  before Shield is asked, and nothing is read.
