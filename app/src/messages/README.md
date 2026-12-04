# Messages

Two accounts writing to each other in private letters. Everything here is logic with no screen;
the pages are in `app/src/components/messages`. Nothing here is live: the letters program and the
names program are not deployed, so on the real build the pages say what opens when they are, and
nothing is sent.

| File | What |
|---|---|
| `service.ts` | What a person does, each as one function: start a conversation by name, say or answer a hello, send, try again, give up, decline, block, unblock, mark read, read what arrived |
| `incoming.ts` | Reading the account's letter records into its conversations |
| `hello_letter.ts` | The hello letter: how a conversation starts before there is a shared key |
| `keys.ts` | Each conversation's key pair and pair key, in the vault's keys collection |
| `book.ts` | Reading and writing the conversations in the vault, in one transaction |
| `outbox.ts` | Sends not yet on chain, with their sealed bytes |
| `letters.ts` | The small port to the chain: send one call, read the records; what a wallet result means |
| `wallet_port.ts` | That port over the wallet package's one write path and record reader |
| `composer.ts` | The byte count as a person types, and whether a message surely fits one letter |
| `view.ts` | What the pages show: list rows, one conversation, what may be done next |
| `test_support.ts` | Tests only: a fake chain and helpers. Nothing shipped imports it |

## The hello

A conversation needs a pair key that only the two accounts hold, and that key needs each side's
public key. The hello carries it.

**What it is.** A short letter (the program's one-letter function, which gives the sender a copy) to the address the names
program gives for the name. Its bytes are not sealed (there is no key yet); they are the UTF-8 of

```
{"v":1,"to":"<recipient's name>","hello":<core's hello message>}
```

Core's hello message holds the sender's name, kind of account, a P-256 public key and an optional
line of up to 300 bytes. The letter's lookup id is 32 random bytes. A sealed envelope starts with
the byte 0x01 and this starts with `{`, so the two cannot be mistaken for each other.

**A fresh key pair for every conversation**, kept in the vault's keys collection under the
conversation's id. Never one key for the account: anyone who had ever talked to the account would
then know it.

**Receiving.** Every letter at no lookup id this account expects is tried as a hello. One from a
name this account has no conversation with is checked against the names program before anything
is kept: the name must be registered, to an account of the kind the hello says, and not to this
account. At most eight new names are looked up in one read, so a flood of hellos costs a bounded
number of explorer reads; names refused once are not looked up again while the page is open.
Then core's rules apply (`receiveHello`): a blocked conversation swallows hellos, a second hello
with another key while the first waits is dropped, the same hello twice is kept once.

**Why this design.** Records do not name their sender, and anyone can send any record to anyone
(`programs/README.md`). So a hello can claim any name. What stops that from mattering: the answer
goes to the name's registered owner, and this side's public key for the conversation travels only
in that answer, which only the owner (and this account's own copy) can read. Someone who wrote a
hello under a name that is not theirs never learns this side's key, cannot agree the pair key,
and cannot read or write a single message. The worst they can do is make a conversation with the
real owner look started, so the real owner's own hello is then dropped as a changed key: a denial,
not a break-in. There is no way yet to start such a conversation over (Limits). The `to` field is there so a second
device can recover the hellos this account sent (its own copy says whom it went to), and so a
hello copied to another account is refused there.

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

**Junk.** A record at no expected id that is not a hello is dropped. It costs the person nothing:
no approval, no fee, no explorer read. It cannot land at an expected id, since those are hashes of
a pair key only the two parties hold.

## What is kept, and where

All in the encrypted vault (K-07), in the collections core describes: `keys` (each conversation's
key pair and pair key), `conversations` (the list: name, last change, unread), `conversation.<id>`
(one conversation), `conversation.<id>.<n>` (pages of older messages), and this app's `outbox`.
Each change is one vault transaction: read, decide, write. Waiting on Shield happens between
transactions, never inside one.

**After a lock**, everything is there when the account is opened again.

**On a second device**, the saved-account file brings the keys and the conversations as they were
when it was saved; reading the chain then brings what arrived since, and this account's own short
letters sent since (from their copies).

## Limits

Stated plainly on the pages that describe messages:

- The conversation key does not rotate yet, and nothing on chain is ever deleted.
- Every transaction shows the program and function called, and its fee. A message pays a private
  fee, which does not name the account that paid it; if Shield pays a fee itself, what that shows is
  Shield's.
- Shield's proving service sees a transaction's private inputs while it proves: the recipient's
  address and the sealed bytes, never the pair key.
- A long message goes as pages, and the program gives no copy of a page to its sender. The other
  side reads it; this account's other devices never see it, and a second device that does not know
  of it can reuse its counter, and the other side then drops the later message as a duplicate.
  The composer says when a message may go as a page.
- A conversation started after the saved-account file was saved cannot be opened from that file:
  its key pair is not in it.
- A hello sent under someone else's name can stop the real owner's conversation with this account
  from connecting, and there is no way yet to start that conversation over.
- Each conversation keeps up to 50 pages of older messages, and the account up to the total core
  allows (`MAX_TOTAL_PAGES`); past that, a page of older messages is given up when a conversation
  fills.
- There is no reporting or rate limit on chain: the letters program has no public state. Blocking
  is this account's own choice, kept in its vault.

## The sample fixture

`app/src/components/messages/sample.tsx` fills the pages with sample conversations, each page
labelled "Sample", for screenshots. No route of the app imports it (a test in
`messages_pages.test.tsx` checks every source file), so the real build leaves it out: a search of
the real build's `out/` for its names finds nothing. A screenshot run adds three pages of its own
that import it, builds, copies the output elsewhere, deletes those pages and builds again.
