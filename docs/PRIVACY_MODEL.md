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
| That a customer request exists, and when | Public | Designed in Hewn |
| A customer request's words, field and area | Selective | Readable only by businesses in the chosen field (Hewn's design) |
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
   key only the two parties hold. They make that key by a hybrid key exchange, P-256 and
   ML-KEM-768 together, each from private halves that never leave their own vault. So someone who
   obtains a view key opens the outer lock and still cannot read the message.

**The post-quantum part, built (Joshua, 2026-12-04):** ML-KEM-768, a post-quantum key exchange, is
mixed into every conversation key alongside P-256, so the key holds while either one does. A
conversation recorded today cannot be read later by breaking P-256 alone, for example with a
quantum computer. There is no P-256-only form: a hello without its ML-KEM part is refused.
ML-KEM-1024 is reserved for later; the sizes leave room for it.

**The first message is signed.** The hello that starts a conversation, and the answer to it, are
signed by the sender's wallet in Shield, and the letters program writes the signing account into
the record as its sender. The app takes a hello as from a name only when that account holds the
name, so nobody can start a conversation under someone else's name. The program refuses a hello
that comes through another program: only a direct call from the signer's own transaction makes
one, so a program the signer calls for something else cannot make a hello in the signer's name.
An application to a job is signed the same way. The cost: the recipient holds a record proving which account sent the first
message (or the application), so it is not deniable. Messages after the hello do not name their
sender.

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
