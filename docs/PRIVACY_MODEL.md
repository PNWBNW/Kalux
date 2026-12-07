# Kalux: what is public, what is private, what you choose to show

Written 2026-12-03. The goal (Joshua): **private by default**, with zero-knowledge proofs on Aleo
and private, secure messages between parties. Some things have to be public so people and
businesses can find each other, and those are public on purpose. Everything in between is
**selective**: the owner decides who sees it.

"Built in Hewn" below means the mechanism exists in Hewn's code today (`HEWN_CONCEPTS.md`). It
does not mean it exists in Kalux: Kalux stands alone and builds each of these itself
(`../PLAN.md` says how far that has got). "Built in Kalux (#nn), not deployed" means the code is
on `main` from that pull request and no program it needs is on the Aleo network yet.

## The three levels

| Level | Meaning | Where it lives |
|---|---|---|
| **Public** | Anyone can read it, with no account | Public mappings on Aleo |
| **Selective** | Private until its owner shows it to someone, or proves a fact about it | Private records on Aleo, plus proofs |
| **Private** | Only the two parties, ever | Private records sealed to each party, and each party's own vault |

## What sits at each level

| Thing | Level | Notes |
|---|---|---|
| A job posting: title, place, description, pay range and its currency if given, kind of work | Public | Built in Kalux (#10, #25, #30), not deployed: `kalux_jobs_v1` and the pages Post a job, Edit and Close |
| Which business posted it | Public | The business name in the clear; the program checks the poster owns it |
| An account's name | Public to anyone who knows or guesses it; the chain stores only a hash | Built in `kalux_names_v1` (not deployed): the program keeps a key, a hash of the name, with its owner, kind, a business's field of work and the height. The name itself is in no public mapping, and the chain holds no list of names. But the key is an unsalted hash, public beside its account: anyone can hash every name of up to 6 characters in under an hour on one CPU core, up to 7 in about a day, and longer names with more hardware or from a list of words and people's names. The reserved names are public by their published list, and a business name by any posting that shows it |
| That an account is a business or a person | Public | Its kind is kept for good, even after a release |
| A business listing: name, field of work, area, taking clients or not | Public | Built in `kalux_listings_v1` (#24, not deployed); the field comes from the name |
| The card: that an account exists and since when | Public | Built in `kalux_cards_v1` (#24, not deployed): issue height and shown, nothing counted |
| A business-to-business opportunity: the business's name and account, kind, place, value range and its currency if given, field of work, words, response key | Public | Built in `kalux_opportunities_v1` (#50), not deployed, with its bindings in `packages/chain` (#57) and the response's seal and message in `packages/crypto` and `packages/core` (#58); no page posts or shows one yet. Only an account holding a business name can post, and how many it posted and has open is public. Nothing in the program says who responded to an opportunity, or how many did: a response is to be a signed first message in `kalux_letters_v1`; the pages that send and read one are not built yet |
| That a customer request on the board exists, and when | Public | Built in `kalux_requests_v1` (#24, not deployed). The app posts and closes a request with a private fee only, and never falls back to a public one: a public fee would name the customer beside it (slice 11, #31) |
| A request on the board: its words, field and area | Public | Decided by Joshua, 2026-12-04. Names are free in any field, so no key could keep a field's readers to real businesses in it: anyone can read a request on the board. The customer is not named (the request's id is a hash of a secret the vault keeps, and the app pays with a private fee); only an account holding a business name in the field can answer, which sorts answers and keeps nobody out. The app shows the customer every public word before posting and refuses a street address as the area (slice 11, #31) |
| A private request to chosen businesses | Private | Decided by Joshua, 2026-12-04; built in the app (slice 11, #31), waiting on deploying `kalux_letters_v1`. The customer picks up to ten businesses, by name or from the directory's listings in a field. Each gets a hello signed from the customer's account, so the business sees which account sent it; the hello says only that a private request follows. Once the business answers the hello, the request's words go in that conversation, sealed under the conversation's key (P-256 and ML-KEM-768) so only that business can read them. Nothing on the board, and the requests program is not used |
| A business's answer to a request on the board | Private | Built in the app (slice 11, #31), waiting on deploying `kalux_requests_v1`: sealed in the business's browser to the request's own key, P-256 and ML-KEM-768 together, made for that request alone; only the customer's vault holds its private halves. The seal is also bound to the key of the answering business's name, which the program stores beside the answer, so a business that copies another's reply from the chain, or names another business inside its own, gets an answer that does not open. The business cannot open its own answer once sent |
| Which business answered which request, and when | Public | The requests program stores the answering account, its name's key and the height with every answer. The page says so before a business answers |
| A worker's resume | Selective | Sent only with an application, as the facts the worker picks under one root, inside the sealed application (#32); the rest stays in the vault. Chosen facts under one root: built (#26) |
| Work history, licences, credentials | Selective | Shown or proven to whoever the holder picks |
| Reviews | Selective, then public | Built in `kalux_reviews_v1` (#39), not deployed, with its bindings in `packages/chain` (#56) and the wallet's path for spending its records (#51); the pages are not built. Only an account that accepted a job offer the business signed can write one, once per job; it is public once that account publishes it. Nothing public on chain names the reviewer's account or gives the offer's deadline: both are only in private records. The business, which made the offer, knows who wrote it, and so does Shield's proving service while it proves. Not built: telling a real customer from a second account of the business, so a business can review itself through accounts it controls |
| Who applied to a job, and how many | Private | Nothing public says. Built in Kalux (#22, #25), not deployed. Shield's proving service sees which account applied to which posting (see the next row), and anyone who can read the business's letters can count the applications per posting, and anyone who can read the applicant's letters can list the postings that account applied to |
| An application's contents | Private | Built in Kalux (#22, #25, #32), not deployed: the application, with any resume facts, is sealed to the posting's hybrid hiring key (P-256 and ML-KEM-768) and sent as one `hello` record the applicant signs in Shield. The business learns which account applied. Shield proves through Provable's service by default (`../packages/wallet/README.md`), which sees the private inputs of `hello`: the signing account, the business's address and the posting's application id. So that service can tell which account applied to which posting; it sees only the sealed text, never what was written (`../app/src/apply/README.md`) |
| Every message | Private | Built in Kalux (#19, #25), not deployed: after the hello, each message is a sealed letter under a hybrid conversation key (P-256 and ML-KEM-768). The hello that starts a conversation, and its answer, are not sealed with that key (there is none yet): their names, public key halves and optional line of up to 300 bytes are under the Aleo record's lock only, and Shield's proving service sees them in plain, as it sees the sending account and the recipient's address for every message (`../app/src/messages/README.md`) |
| Interview details, offers and agreements | Private | Built in Hewn, not in Kalux |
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
| Show a resume to one business only | Sealed to a per-posting key | Built in Kalux (#22, #25, #32), not deployed: the chosen facts go inside the application, sealed to the posting's hybrid hiring key |
| Reveal chosen facts from a resume and keep the rest | One salted leaf per fact under a single root; show only the leaves you pick | Built in Kalux (#26): 64 places with blanks, a salted leaf per place, a reader's check; one root per resume until it changes (linkable by root); attached to applications inside the sealed application (#32) |
| Prove a work history entry is real | A credential issued by the employer, held privately, with a public commitment | Built in `kalux_credentials_v1` (#45), not deployed: one public entry per credential, under the issuing account, with the key of its business name, a status and two heights; the worker and the words are not on chain. The format is built in `packages/core` (#48), the bindings in `packages/chain` (#56). Asking for, issuing and showing a credential in the app are not built |
| Prove "at least N years' experience" or "holds a current licence" without showing the document | A proof checked in an Aleo program | New |
| Review only if you accepted a job offer from the business | A one-use ticket made when the customer accepts the offer the business signed; Kalux moves no money | Built in `kalux_reviews_v1` (#39), not deployed, with its bindings in `packages/chain` (#56) and the wallet's path for spending its records (#51); the pages are not built |
| Show a business mark ("Domain checked") | A marker account the admin adds checks a domain and signs a public mark; the business accepts it on chain | Built in `kalux_marks_v1` (#49), not deployed, with its bindings in `packages/chain` (#57); no page makes or shows a mark yet |

## Showing chosen facts of a resume

Built in Kalux (#26), in `packages/core/src/resume_disclosure.ts`, `app/src/resume/` and the
pages Your resume, Show facts and Check facts. Nothing of it is on chain and nothing is sent: the
worker copies the facts or saves them as a file, and the reader pastes or opens them.

- **How it is committed.** Every resume is committed as 64 places. Each fact sits at a place drawn
  at random; every other place holds a blank. Each place gets its own salt, made from a secret
  seed kept only in the worker's vault, and one root is made over all 64.
- **What a reader learns.** The facts shown, the root, and each shown fact's place among the 64.
  Not how many other facts the resume holds, and nothing about what they say: a place not shown
  may hold a fact or a blank, and every path has the same length.
- **What a reader does not learn.** That any fact is true (the worker wrote every one), who the
  resume belongs to or who passed the facts on, and when the root was made. The pages say so.
- **What the reader checks.** Each fact is rebuilt from its salt and its words and must lead to
  the root. One bad part refuses the whole set. The reader sees the whole root, all 64 hex
  characters, and only the same full root means the same resume: a worker who builds trees by
  hand can make two resumes whose roots share a short prefix. Check facts takes, as an option,
  the root the reader was given before, and refuses facts that carry any other.
- **Linkable by root.** The root stays the same until the worker changes the resume or makes a
  new root. Two readers who compare roots can tell they saw parts of one resume, and a fact shown
  to both has the same salt and place. Every edit, and "Make a new root", draws a new seed and
  new places and deletes the old seed.
- **Not yet.** Facts a business vouches for are later work.

## Resume facts in an application

Built in #32, in `app/src/apply/` and `components/apply`, over the same disclosure.

- **Where they go.** The facts the worker picks travel as a disclosure inside the sealed
  application, so only the business holding the posting's hiring key reads them. Nothing of them is
  on chain, and Shield's proving service sees only the sealed text.
- **What the business learns.** The facts shown, the full root, and that they belong to the resume
  behind it: the business's page runs the reader's check and says so, never that a fact is true. A
  disclosure that fails is shown as failed, and the rest of the application still reads.
- **What the worker sees first.** The Apply panel runs the same check on the very disclosure that
  will go, shows it as the business will see it, lists what stays hidden, and says how many more
  facts fit in one signed record. An application that does not fit is refused before sealing.
- **Linkable by root.** Every application with facts carries the same root until the worker
  changes the resume or makes a new root. Businesses who compare roots can tell they were shown
  parts of one resume, and one business sees it across two applications (its page marks them on
  one posting). The Apply panel says so and offers "Make a new root". A fact sent under both the
  old and the new root still reads the same, so its words can link the two.
- **Whose facts.** The facts carry no name. The application is signed by the account that holds
  the name, but another app could attach facts shown from someone else's resume; the business's
  page says so, and warns next to applications on one posting under different names that share a
  root.

## Job postings

Built in Kalux (slice 8, #30), in `app/src/post/` and the pages Post a job, Edit the posting and Close
the posting. Nothing is sent until `kalux_jobs_v1` is deployed.

- **What is public.** Everything on the posting: title, place, description, pay if given, kind of
  work, the business name, how long it runs, whether it is open or closed, and the posting's
  hiring key (the two public halves). The page shows this before anything is sent. The fee is
  paid in public credits; the posting already names the account that posted it.
- **What is private.** The private halves of the hiring key. They are made on the device and
  written to the vault before Shield is asked, and they never leave it. Applications are sealed
  to the key, so only this business can open them.
- **An edit keeps the key.** Applications sealed before and after an edit open with the same
  seeds. An edit is public: the new words replace the old on chain, and the old ones stay in the
  chain's history.
- **A close is public and permanent.** The keys stay in the vault, so applications that arrived
  before the close can still be read.

## Rules for the build

1. Anything tied to an individual is private unless that person publishes it.
2. No private data on any server. There is no server.
3. Public mappings hold only what is meant to be public, plus hashes and commitments.
4. Enforce privacy in the program or the vault, never only in the screen.
5. Every on-chain write is signed in the user's wallet, which shows what is being signed.
6. The page never claims a protection that is not built. Until then it says "being built".
