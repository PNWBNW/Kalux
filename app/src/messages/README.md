# Messages

Two accounts writing to each other in private letters. Everything here is logic with no screen;
the pages are in `app/src/components/messages`. Nothing here is live: the letters program and the
names program are not deployed, so on the real build the pages say what opens when they are, and
nothing is sent.

| File | What |
|---|---|
| `service.ts` | What a person does, each as one function: start a conversation by name, say or answer a hello, send, try again, give up, decline, block, unblock, mark read, read what arrived |
| `incoming.ts` | Reading the account's letter records into its conversations |
| `hello_letter.ts` | The hello letter: how a conversation starts before there is a shared key, with one half of a hybrid key |
| `keys.ts` | Each conversation's key pair, ML-KEM seed and pair key, in the vault's keys collection, and the ids only this side can give its own messages |
| `seen.ts` | What this app keeps about hellos: their offer until it is answered, this side's answer until the two are connected, hello letters already dealt with |
| `book.ts` | Reading and writing the conversations in the vault, in one transaction |
| `outbox.ts` | Sends not yet on chain, with their sealed bytes |
| `letters.ts` | The small port to the chain: send one call, read the records; what a wallet result means |
| `wallet_port.ts` | That port over the wallet package's one write path and record reader |
| `composer.ts` | The byte count as a person types, and whether a message surely fits one letter |
| `view.ts` | What the pages show: list rows, one conversation, what may be done next |
| `test_support.ts` | Tests only: a fake chain and helpers. Nothing shipped imports it |

## The hello

A conversation needs a pair key that only the two accounts hold. The hello makes it: the side that
says hello first sends an offer, the other side answers, and both then hold the same pair key.

**What it is.** One record of the letters program's `hello` function (chain's `helloInputs`), which
the sender signs in Shield and which gives the sender a copy. The program writes the signing
account into the record as its sender (`from`); no caller chooses it, and the program refuses any
caller but the signer, so no other program can make a hello in the name of whoever signs one of its
transactions. The record goes to the address the names program gives for the name. Its bytes are
not sealed (there is no key yet); they are the UTF-8 of

```
{"v":2,"to":"<recipient's name>","hello":<core's hello message>,"offer":"<base64url>"}
{"v":2,"to":"<recipient's name>","hello":<core's hello message>,"answer":"<base64url>","re":"<base64url>"}
```

Core's hello message holds the sender's name, kind of account, a P-256 public key and an optional
line of up to 300 bytes. The offer and the answer are crypto's hybrid halves (`hybrid.ts`):

| Half | Bytes | Holds |
|---|---|---|
| offer | 1,218 (1,624 in base64url) | algorithm 1, the P-256 key, an ML-KEM-768 encapsulation key |
| answer | 1,122 (1,496 in base64url) | algorithm 1, the P-256 key, an ML-KEM-768 ciphertext |

The P-256 key in the half must be the one in core's hello message. An answer names the offer it
answers: `re` is crypto's `offerTag` of that offer, the first 16 bytes of its SHA-256 (22 base64url
characters). A hello letter is refused when it
is version 1 (the P-256-only hello this app used before), carries neither half or both, has a half
of the wrong length or of algorithm 2 (P-256 with ML-KEM-1024, reserved), a P-256 key that is not
the hello's, or is an answer without a well-formed `re`. There is no form without ML-KEM, so a conversation never starts on P-256 alone. The
record's lookup id is 32 random bytes. A sealed envelope starts with the byte 0x01 and this starts
with `{`, so the two cannot be mistaken for each other. The largest hello letter (an offer, two
names of 31 characters and a 300-byte line that JSON escapes in full) is more than one letter's 992
bytes and fits one hello record (7,936 bytes); a test checks both.

**The pair key** is HKDF over both shared secrets (P-256 ECDH and ML-KEM-768), bound to both P-256
keys, the encapsulation key, the ciphertext and the two names, the side that offered first
(`keys.ts`, crypto's `hybrid.ts`). Reading a conversation takes breaking both P-256 and ML-KEM-768.

**A fresh key pair for every conversation**, kept in the vault's keys collection under the
conversation's id, with the ML-KEM seed beside it on the side that offered. Never one key for the
account: anyone who had ever talked to the account would then know it. The side that is offered to
makes its key pair when it takes their offer, not when it answers, so a saved-account file saved
from then on holds the key pair and their offer.

**Who sent it.** A hello is taken as from a name only when the record's `from` is the account the
names program gives for that name, that account is of the kind the hello says, and it is not this
account. Anything else is refused and remembered as dealt with. The letters program sets `from` to
the account that signed, and refuses a call that comes through another program, so nobody can
write a hello whose `from` is another account: a hello
under a name that is not the writer's is dropped, and it leaves the name's real owner free to say
hello. This is also what keeps the answer honest: an answer counts only when it comes from the
account that holds the name this side's offer went to. Until the two are connected, the name is
looked up again for every hello under it, and its owner must still be the account the conversation
is with: a name released and registered again by another account does not carry the conversation
over. Once connected, the stored address is used without asking again.

**Receiving.** Hello records are read once each, newest first, at most 256 not yet dealt with in
one read; each is then remembered as dealt with (by its lookup id, in `seen.ts`). At most eight new
names are looked up in one read, and a name nobody holds is not looked up again while the page is
open.

- An offer from a name this account has no conversation with starts one ("Hello received"). Their
  offer is kept (`seen.ts`) until this side answers or declines.
- Answering makes the answer and the pair key at once, and keeps both before anything is sent.
  The ML-KEM encapsulation's randomness is derived (crypto's `answerOfferDerived`: HKDF of this
  side's P-256 scalar for the conversation over the offer), so the same key pair and offer always
  make the same answer and pair key. Trying again, or sending after a give-up, sends the same
  answer. The conversation is connected as soon as the answer is on chain.
- An answer to this side's offer completes the pair key from the ML-KEM seed kept with it; the seed
  is then dropped. An answer is taken only when its `re` is the tag of the offer this device made
  again from its seed: an answer to an offer this side never made, or to one another device of
  this account made, is refused, and this device keeps waiting.
- Two offers that cross (each side says hello first): the offer whose P-256 key is the lower
  stands. The side whose offer is set aside drops its seed, rebuilds the conversation on the other
  side's offer and answers it. Both sides see the same two keys, so both choose the same offer.
- The same rule when this side's offer is not on chain yet (it failed and waits in the outbox, or
  Shield is still proving it) as their offer arrives. If this side's key is the lower, their offer
  is left for a later read, not dealt with, until this side's lands (then it is the crossing above)
  or is given up. Otherwise their offer is taken, this side's seed is dropped, its unsent offer is
  removed from the outbox, and an offer of this side's that lands or is read back afterwards is not
  recorded as its hello. A hello in the outbox that no longer fits (an offer, once their offer
  waits) is not sent again: trying it again removes it, and answering makes the answer.

Once connected, both sides can write at once. Their offer and this side's answer are dropped then.

The `to` field is there so a second device can recover the hellos this account sent (its own copy
says whom it went to), and so a hello copied to another account is refused there.

**What changed from version 1, and why it is safe.** A version 1 hello said nothing about who sent
it, so this app kept up to three other hellos under the same name, put answer tags in the answer,
and held a conversation as "waiting for their first message" until one opened under a pair key only
the name's owner could have. All of that is gone: the record's `from` now says who signed it, and
the program sets it. An answer's `re` does another job: it tells the offering side which of its
account's offers is answered. A version 1 `seen` collection is read for its dealt-with ids only.

## Messages

A text message is core's message, sealed with crypto's envelope under the pair key at this side's
next counter, and sent under that slot's lookup id: one letter when the envelope fits
(992 bytes), otherwise one page call per page (chain's `messageCalls` picks the function). Every send goes through the
wallet's one write path, with a private fee.

**The outbox.** The sealed bytes are kept in the vault until every call has landed. Trying again
sends the same bytes, never a new seal (chain's `messageCalls` explains why). A message enters its
conversation only when the chain accepted it, or when this account's own copy is read back:
nothing is shown as sent before that. A counter is never used twice: the next message takes a
counter past every entry still waiting, and a message given up while it may have landed keeps its
counter (kept as given up) until the conversation has moved past it.

**Reading.** The wallet hands over every letter record the account holds. Each is decoded
strictly; pages are joined once all are in. For each connected conversation, the lookup ids of the
other side's next slots (core's window: every gap and eight counters ahead) are worked out from the
pair key, and only records under those ids are opened and given to core's `receive`. This side's
own next slots are read too, so a short letter sent from another device is recorded as sent and the
next counter moves past it. The pass repeats until nothing more moves.

**This side's own slots.** Both sides' slot keys come from the pair key, so the other side can seal a
record at this side's slot and send it to this account. A record there is taken as this account's
own only when it is the exact sealed bytes of this device's outbox entry for that counter (then the
entry's own message is recorded), or, with no entry, when its message id is the one only this side
can make: an HMAC under a key hashed from this side's private key for the conversation, over the
counter and the message (`keys.ts`, `ownMessageId`). Every text message takes its id that way.
Anything else at this side's slot is left alone, and never removes an outbox entry.

**Junk.** A record at no expected id that is not a hello is dropped, with no approval, no fee and no
explorer read. Strangers cannot put one at an expected id, since those are hashes of a pair key only
the two parties hold. It still costs time: each letter record is decoded once per page load (later
reads know it by the SHA-256 of its text), and the reading gives the page a turn every 200 records.
A hello record is decoded again on each read until its lookup id is dealt with (at most 256 a read),
and never after that while the page is open, even once its id is forgotten from the 5,000 kept.
Measured in the tests' fake chain (`hostile.test.ts`, "timed over a flood of junk hellos", on the
machine that built this), 1,200 junk hello records of a real hello's size took reads of about 3.5,
2.8, 2.0, 1.2 and 0.7 seconds, dealing with 256, 256, 256, 256 and 176 of them; the read after that,
with all of them dealt with, took about 0.1 seconds. The test asserts that last read is under a
quarter of the first and under 1.5 seconds. Before, every read decoded every hello record again.

## What is kept, and where

All in the encrypted vault (K-07), in the collections core describes: `keys` (each conversation's
key pair and pair key), `conversations` (the list: name, last change, unread), `conversation.<id>`
(one conversation), `conversation.<id>.<n>` (pages of older messages), and this app's `outbox`.
Each change is one vault transaction: read, decide, write. Waiting on Shield happens between
transactions, never inside one.

**After a lock**, everything is there when the account is opened again.

**On a second device**, the saved-account file brings the keys and the conversations as they were
when it was saved; reading the chain then brings what arrived since, and this account's own short
letters sent since (from their copies). A hello this side offered is recovered from its copy and
the seed in the file, and completed when the answer is read. One this side answered is recovered
from its own copy of the answer: with the pair key, when the file holds it, or else made again from
the key pair and their offer in the file (the same answer comes out, and the pair key is kept only
when it does). A file saved after their hello arrived holds both.

## Limits

Stated plainly on the pages that describe messages:

- The conversation key does not rotate yet, and nothing on chain is ever deleted.
- Every transaction shows the program and function called, and its fee. A message pays a private
  fee, which does not name the account that paid it; if Shield pays a fee itself, what that shows is
  Shield's.
- Shield's proving service sees a transaction's private inputs while it proves: the signing account,
  the recipient's address, the sealed bytes, and a hello in plain (both names, the key and the
  line, and the public halves of the hybrid key); never the pair key or the ML-KEM seed.
- The explorer's operator sees, from the browser's address, every name the page looks up: the name
  typed to start a conversation and the name on each stranger's hello.
- A long message goes as pages, and the program gives no copy of a page to its sender. The other
  side reads it; this account's other devices never see it, and a second device that does not know
  of it can reuse its counter, and the other side then drops the later message as a duplicate.
  Each page is its own approval and fee. The composer says all of this when a message may go as
  pages.
- A conversation started after the saved-account file was saved cannot be opened from that file:
  its key pair is not in it. The same goes for a hello that arrived after the file was saved and
  was answered on another device: that device made the key pair, so this one cannot make the
  answer again, and the conversation waits for an answer here that is already on chain.
- Two devices of one account that each say hello to the same name: the other side answers one
  offer, and the device whose offer was not answered keeps waiting.
- A hello and its answer are signed, and the record names the signing account as its sender. That
  is how the other side knows who wrote it. The cost: the recipient keeps a record proving which
  account sent the hello, so it cannot be denied later. Messages after the hello do not name their
  sender.
- Anyone can still send records to any account. A hello whose sender does not hold the name it
  carries is dropped, but each one costs a lookup in the names program the first time its name is
  seen. A flood can fill a read and push a real hello to a later one.
- Any account that holds a registered name can say hello, and each shows in the list until it is
  declined or blocked, up to the 1,500 conversations an account keeps, after which new hellos wait.
- A conversation that started from a hello cannot be started over yet.
- Each conversation keeps up to 50 pages of older messages, and the account up to the total core
  allows (`MAX_TOTAL_PAGES`) less the app's own collections (`OWN_COLLECTIONS` in `book.ts`: the
  outbox, the hellos seen, and each feature's own lists: sends, asks, accepts, responses, kept
  requests and leases, 13 today); past that, a page of older messages is given up when a
  conversation fills. `own_collections.test.ts` fails when a collection the app declares as a
  `*COLLECTION*` constant is not counted, or when one is written by a string or by a constant
  without COLLECTION in its name (a name built by a helper is not followed), and checks that a
  saved-account file and a restore from it keep every one.
- There is no reporting or rate limit on chain: the letters program has no public state. Blocking
  is this account's own choice, kept in its vault.

## The sample fixture

`app/src/components/messages/sample.tsx` fills the pages with sample conversations, each page
labelled "Sample", for screenshots. No route of the app imports it (a test in
`messages_pages.test.tsx` checks every source file), so the real build leaves it out: a search of
the real build's `out/` for its names finds nothing. A screenshot run adds three pages of its own
that import it, builds, copies the output elsewhere, deletes those pages and builds again.
