# Kalux: what is public, what is private, what you choose to show

Written 2026-12-03. The goal (Joshua): **private by default**, with zero-knowledge proofs on Aleo
and private, secure messages between parties. Some things have to be public so people and
businesses can find each other, and those are public on purpose. Everything in between is
**selective**: the owner decides who sees it.

"Built in Hewn" below means the mechanism exists in Hewn's code today (`HEWN_CONCEPTS.md`). It
does not mean it exists in Kalux: Kalux stands alone and builds each of these itself
(`../PLAN.md` says how far that has got).

## The three levels

| Level | Meaning | Where it lives |
|---|---|---|
| **Public** | Anyone can read it, with no account | Public mappings on Aleo |
| **Selective** | Private until its owner shows it to someone, or proves a fact about it | Private records on Aleo, plus proofs |
| **Private** | Only the two parties, ever | Private records sealed to each party, and each party's own vault |

## What sits at each level

| Thing | Level | Notes |
|---|---|---|
| A job posting: title, place, description, pay range if given, kind of work | Public | Built in Hewn |
| Which business posted it | Public | The business name in the clear; the program checks the poster owns it |
| An account's name | Public to anyone who knows or guesses it; the chain stores only a hash | Built in `kalux_names_v1` (not deployed): the program keeps a key, a hash of the name, with its owner, kind, a business's field of work and the height. The name itself is in no public mapping, and the chain holds no list of names. But the key is an unsalted hash, public beside its account: anyone can hash every name of up to 6 characters in under an hour on one CPU core, up to 7 in about a day, and longer names with more hardware or from a list of words and people's names. The reserved names are public by their published list, and a business name by any posting that shows it |
| That an account is a business or a person | Public | Its kind is kept for good, even after a release |
| A business listing: name, field of work, area, taking clients or not | Public | Designed in Hewn, not built |
| The card: that an account exists and since when | Public | Built in Hewn for tenure |
| That a customer request on the board exists, and when | Public | Built in `kalux_requests_v1` (#24, not deployed) |
| A request on the board: its words, field and area | Public | Decided by Joshua, 2026-12-04. Names are free in any field, so no key could keep a field's readers to real businesses in it: anyone can read a request on the board. The customer is not named (the request's id is a hash of a secret the vault keeps, and the app pays with a private fee); only an account holding a business name in the field can answer, which sorts answers and keeps nobody out |
| A private request to chosen businesses | Private | Decided by Joshua, 2026-12-04; being built (slice 11): the customer picks businesses from the directory and sends each one the request as a sealed letter only that business can open. Nothing on the board |
| A worker's resume | Selective | Sent only with an application. Later: reveal chosen facts only |
| Work history, licences, credentials | Selective | Shown or proven to whoever the holder picks |
| Reviews | Selective, then public | Only a real customer can write one; public once the job is done (Hewn's design) |
| Who applied to a job, and how many | Private | Nothing on chain says. Built in Hewn |
| An application's contents | Private | Built in Hewn |
| Every message, interview detail, offer and agreement | Private | Built in Hewn |
| Each side's list of applicants, applications and their status | Private | Each side's own vault |

## How a private message is locked

Hewn calls this **twin-curve**: every message has two locks, on two different curves.

1. **The outer lock is Aleo's.** The message is a private record, encrypted to the recipient's
   account. The chain shows that a record exists and nothing about what is in it.
2. **The inner lock is the conversation's.** Inside the record, the message is sealed again with a
   key only the two parties hold. They make that key by key exchange (P-256), each from a private
   half that never leaves their own vault. So someone who obtains a view key opens the outer lock
   and still cannot read the message.

**The third layer, planned (Joshua):** ML-KEM-1024, a post-quantum key exchange, mixed into the
conversation key alongside the other two, so the key holds even if one of the three methods is
broken. Hewn has this built and tested as a library (`packages/pair-keys`); it is not yet wired
into the messages. Kalux can be the first to ship it.

Known gaps to close, from Hewn: the conversation key does not rotate yet (no forward secrecy), and
nothing on chain is ever deleted.

## Zero-knowledge proofs: where they come in

Selective disclosure is the centre of Kalux, and it is mostly new work. Hewn has the building
blocks and no finished flow where someone proves a fact without showing the data behind it.

| What a user can do | How | State |
|---|---|---|
| Show a resume to one business only | Sealed to a per-posting key | Built in Hewn |
| Reveal chosen facts from a resume and keep the rest | One salted leaf per fact under a single root; show only the leaves you pick | Hewn has the Merkle code; using it for a resume is new |
| Prove a work history entry is real | A credential issued by the employer, held privately, with a public commitment | Issuing is built in Hewn; presenting it to a third party is not |
| Prove "at least N years' experience" or "holds a current licence" without showing the document | A proof checked in an Aleo program | New |
| Review only if you were really a customer | A one-use ticket made when the job is paid for | Designed in Hewn, not built |
| Show a verified business mark | Someone must vouch: an issuer model | Not designed |

## Rules for the build

1. Anything tied to an individual is private unless that person publishes it.
2. No private data on any server. There is no server.
3. Public mappings hold only what is meant to be public, plus hashes and commitments.
4. Enforce privacy in the program or the vault, never only in the screen.
5. Every on-chain write is signed in the user's wallet, which shows what is being signed.
6. The page never claims a protection that is not built. Until then it says "being built".
