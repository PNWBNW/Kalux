# Credentials: asking, vouching, keeping and showing

A worker asks a business it worked with for a credential, and the business vouches in answer
(slice C4; docs/plan/PLAN.md decision 20; the design in work-history.md). The worker then lists what it
keeps, shows chosen facts to a reader, and anyone checks a credential they were given (slice C5).
These are functions over the vault, the messages flow, a credentials port and chain's
`kalux_credentials_v1` and names bindings. The pages are in `components/credentials`; the words in
`components/credentials/copy.ts` (asking and vouching) and `held_copy.ts` (keeping, showing,
checking).

| File | What |
|---|---|
| `service.ts` | Asking, vouching, issuing and retrying, giving up, delivering the words, settling what arrived, the list with each status read from the chain, replacing and withdrawing, and the worker's checking and keeping |
| `sends.ts` | The vault collection `credential_sends`: each issue or revoke handed to Shield and not yet seen on chain, and the `credential` message followed until it is seen delivered |
| `port.ts` | The one way a credentials write leaves: the wallet's write path, with a public fee |
| `seed_seal.ts` | The worker's offer in a `vouch_request`, and the seed sealed to it in the `credential` message, so only the worker's account opens it |
| `held.ts` | The worker's side after keeping: the list (kept, asked, arrived) with each status read from the chain, one kept credential, and its presentation with the facts chosen, bound or not |
| `reader.ts` | A reader's check of a pasted presentation: core's checks, chain's `isAddress` on the issuer and the bound subject, the chain reads, then core's judgement and words |
| `test_support.ts` | Tests only: a fake credentials program and names program behind a scripted explorer, and a port that asks wallet's fake Shield before the fake applies the call |
| `credentials.test.ts` | The logic over the fake chain, between a worker and a business connected in messages |
| `reader.test.ts` | The reader's every report and refusal over a scripted chain |

`../messages/own_sent.ts` records a message this side sent by its kind: a `credential` through
core's `recordCredentialSent` (a note under the same id, never the seed), anything else through
`recordSent`. The outbox and the reading of this side's own slots both record through it.
`../messages/service.ts` gains `sendMessage`, which sends any message kind and lets the caller
write to the vault in the same transaction that puts the message in the outbox.

## The worker asks

Only in a connected conversation, only of an account the names program shows holding a business
name (read when asking). `askForCredential` makes a 32-byte secret, keeps it in the `credentials`
collection as a pending ask, and puts a `vouch_request` carrying the secret's lock (core's
`holderLock`) and an offer to seal the seed to (`seed_seal.ts`, below) in the outbox, in one vault
transaction: the secret is in the vault before Shield is asked, and it never leaves the account.
The offer makes the request longer than one letter, so it goes as a page. One approval in Shield.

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
same id. `giveUp` waits the same 15 minutes; then it drops an issue Shield surely did not send
(never handed to it, or it ended without landing), with its entry and seed. When its end was not
known, it reads the chain first: an entry the chain holds stays listed and is marked issued, one it
does not hold is dropped. A saved entry can always be tried again or given up from the list.
Writes that would take a list past what core reads back (500 vouched, 40 held, 100 sends) are
refused before anything is written, a replacement included.

Once the chain shows it, `deliverCredential` writes the stage `delivered` and the message id to
follow, and puts the `credential` message (the name it was issued under, the seed, the 8 records)
in the outbox, in one vault transaction, before Shield is asked. The seed in it is sealed to the
request's offer; a request without a usable offer is refused (`bad_offer`), and so is a delivery
whose request is no longer in the conversation (`no_request`), and so is one whose
`credential_kept` from the worker is already in the conversation (`delivered`): the opening
arrived, whichever device sent it. When no delivery is followed on this device (a first delivery,
or a device restored from a file saved before another device delivered), the letters are read
first, so that check sees a `credential_kept` the worker already sent whichever page asked; if
they cannot be read, nothing is sent (`unreadable`). On that refusal the seed is deleted at once
(`settle`). When it lands it is recorded as core's note, never with its seed. `settle` (run when the conversation or the list opens) marks issued what the chain now shows,
stops following deliveries seen in their conversation, and on each `credential_kept` from that
worker deletes the seed from `vouched` (core's `vouchedAfterKept`, which changes only an entry of
that worker and that id at "issued" or "delivered"). "Issued" counts because a device restored from
a saved-account file made after the issue but before the delivery holds the entry at that stage
while another device delivered it; the worker's word is what tells it the opening arrived. An
entry still "saved" (not seen on chain) is not changed by it.

Deleting the list's copy is enough because the message never carried the seed in a form the
business can open. No letters function leaves the signer unable to read what it sent: `send` gives
the signer a record of its own, and a signer can decrypt its own transaction's private inputs again
from its view key. So the seed is sealed to the worker alone (`seed_seal.ts`): the worker's
`vouch_request` carries a hybrid offer of its own key pair for the conversation and an ML-KEM key
from that pair's private scalar and the ask's secret; the business answers it with a one-time key
pair and seals the seed under the pair key that gives. The message, now longer than one letter,
goes as one page. After `credential_kept`, nothing the business holds opens the seed: not its list,
not the message it sent (its outbox, the conversation's own-slot reading), not the conversation's
key; `credentials.test.ts` shows it. That holds for the vault `settle` runs in. Any other device of
the business's, including one restored from a saved-account file made at any stage after the
issue landed, deletes its copy the first time it opens the conversation or the list after reading
the worker's `credential_kept`, or when it is asked to deliver (which reads the letters first) (the
two-device tests in `credentials.test.ts`, with a file saved at "issued"). Until then, and in a saved-account file made before then, the list's copy is still
held. Before then the list holds the seed by design, and a business
that changes its own app can keep it anyway (work-history.md, section 5).

Stages, in order: `saved` (kept, not on chain), `issued`, `delivered` (written before the opening
is sent), `kept` (the seed deleted from the list).

`readVouched` lists every entry, newest first, with its status read by chain's `readCredential`.
`revokeCredential` marks one replaced or withdrawn (`revoke(id, why)`, one approval, public fee),
refused before Shield is asked when the entry is not this account's, is not on chain or is no
longer active; a retry reads the chain first. A replaced credential is answered again with the
same request and the same lock (`vouch` with `replaces`), and the worker keeps the new one in place
of the old. `clearEntry` removes a replaced or withdrawn entry from the list only.

## The worker keeps

`arrivals` checks each `credential` message the other side sent: it must answer an ask kept here,
come from the account the ask went to, open with the ask's secret (core's `openDelivery`), and be
on chain under that issuer with the key of the name it gives, and still active there: one the
business since marked replaced or withdrew is set aside. One that would take the place of a kept
credential is ready only when the chain shows the kept one replaced. `keepCredential` keeps only a
ready one: the opening replaces the ask (or the credential it replaces) in the `credentials`
collection and `credential_kept` goes in the outbox, in one vault transaction, checked again there
against what is kept. One approval in Shield. When that message is given up without landing,
`tellKept` sends it again; until the business reads one, its list keeps the seed. An arrival the
worker does not keep is set aside: nothing is kept and nothing is sent, and `readHeld` lists it
under what arrived.

## Showing and checking

`readHeld` lists what is kept (each with its status read by chain's `readCredential` and whether
the business still holds the name it vouched under), the asks not yet answered, and what arrived
and was not kept. `showHeld` makes a presentation of one kept credential with core's
`presentCredential`: the chosen fields, and the worker's account only when the worker turns that
on (off by default). Nothing is written or sent; the worker copies the text or saves it as a file.

`checkPresentation` is the reader's check, the same for pasted text and for the Show page's own
preview. Core's `checkCredentialPresentation` checks every shown word against the root; then
chain's `isAddress` runs on the issuer and, when bound, the subject (`bad_address`, nothing read);
then the chain is read in parallel (the credential entry, the owner, release and reservation of
the name's key, and whether the bound subject is a business account), and core's
`judgeCredential` and `credentialWords` give the report: a look-alike of a name this account knows,
the programs' admin as issuer, "still employed when issued" at its block, and the heading
"<name> says:". A read that fails says nothing about the credential (`unreadable`, or `not_live`
before the program is in the table); nothing is refused for it.

Core's `credentialWords` names a replaced or withdrawn credential, or one past the expiry its
issuer wrote, first among the warnings, and gives `checked` only for an active credential within
its expiry (and not set apart); the page's banner says "Checked" only then, and otherwise leads with
what is wrong. The programs' admin account the reader warns about is chain's `ADMIN_ACCOUNT`.
`readerWords` adds two things to core's words. Every report names the issuing account. The issuer's name is decided as
every chain name is (`../account/chain_names.ts`): a name the app keeps back, unless the admin
kept it for the issuer and the issuer holds it, never heads the report; the account stands in its
place with the plain line, and the name is quoted only in the look-alike warning.

## What is left open

- The outbox entry of a `credential` message holds the message until it lands (its seed sealed to
  the worker, so the business cannot open it); one given up while it may have landed keeps it until
  the outbox is tidied. The worker's received
  `credential` message stays in the worker's own conversation with its seed (their own vault).
- Sending a credential in a conversation is not built: the Show page says so, and gives a copy or
  a file. Attaching one to a job application is built (`../apply/credentials.ts`, slice C6): up to
  four, always bound, checked by the business with this reader against the hello's sender.
- A `vouch_request` goes as a page, which gives the signer no record, so the worker's other devices
  do not see the request message itself.
- Delivery needs the request message still in the conversation, to read its offer.
- A device restored from a file saved before the delivery may send the opening again until the
  worker's `credential_kept` is read there. The first device's `credential` message goes as pages,
  which give the sender no copy, so the restored device cannot see it: it signs and pays for a
  second send under the same counter, with the seed sealed again to the worker. A worker who read
  the first drops the second as a duplicate (`credentials.test.ts`). A worker who had read neither
  before the second landed gets the pages of both under one id, and in the tests' fake chain they
  do not join, so neither opening is read (messages' own-slot and page limits, `../messages`).
- The reader's report does not yet use the issuer's card height or its listing as context.
- Nothing here is live: until `kalux_credentials_v1` is deployed, every write is refused as not live
  before Shield is asked, and nothing is read.
