# Kalux: what is public, what is private, what you choose to show

Written 2026-12-03. The goal (Joshua): **private by default**, with zero-knowledge proofs on Aleo
and private, secure messages between parties. Some things have to be public so people and
businesses can find each other, and those are public on purpose. Everything in between is
**selective**: the owner decides who sees it.

"Built in Hewn" below means the mechanism exists in Hewn's code today (`docs/reference/HEWN_CONCEPTS.md`). It
does not mean it exists in Kalux: Kalux stands alone and builds each of these itself
(`docs/plan/PLAN.md` says how far that has got). "Built in Kalux (#nn), not deployed" means the code is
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
| A business-to-business opportunity: the business's name and account, kind, place, value range and its currency if given, field of work, words, response key | Public | Built in `kalux_opportunities_v1` (#50) and in the app (#63, #69, #72: post, edit and close, the board, responding, responses received), not deployed. Only an account holding a business name can post, and how many it posted and has open is public. The response key's private halves are made on the device and kept in the vault before Shield is asked. Post, edit and close go with a public fee: the opportunity names its poster anyway. On the real build the pages say the board opens when the programs are live, and nothing is read or sent |
| A response to an opportunity | Private | Built in the app (#69, #72), waiting on deploying `kalux_opportunities_v1` and `kalux_letters_v1`. The response is sealed in the responding business's browser to the opportunity's hybrid response key (P-256 and ML-KEM-768) and sent as one `hello` signed in its wallet, with a private fee only (no public fallback), so the poster holds proof of which account sent it. Nothing in the opportunities program says who responded or how many did. Shield's proving service sees which account sends it and to which poster, never what it says. Responding once is this app's rule, kept in the vault; the chain does not stop a second. The poster's app checks each sender against the names program by asking the public Aleo explorer about it, so the explorer's operator sees those reads |
| A private opportunity to chosen businesses | Private | Built in the app (#75), waiting on deploying `kalux_letters_v1` and `kalux_names_v1` (and `kalux_listings_v1` for picking from the directory). A business picks up to ten businesses, by name or from the directory's listings, and the opportunity and the names are kept in its vault before Shield is asked. Each name is looked up in the names program by asking the public Aleo explorer, so the explorer's operator sees those reads. Each business it is not yet connected with gets a hello signed in Shield from the sending business's account, with a private fee, so that business sees which account sent it and holds proof of it. The hello carries a fixed line saying only that a private opportunity follows, and nothing of the opportunity; if a hello the business wrote in Messages is still waiting to that business, that hello goes instead, with its own line. Either way the hello is not sealed with a conversation key (there is none yet), so Shield's proving service reads its line in plain, and sees which account sends each hello and to which account. Once a business answers, the words go as one message sealed in that conversation under its key (P-256 and ML-KEM-768), so only that business can read them; the proving service sees them only sealed. Public: a call to the letters program each time, for the hello and for the message; the fee is private, so it names no account. Nothing goes on the board, and the opportunities program is not used. Each business sees only its own copy, and can copy the words and pass them on |
| That a customer request on the board exists, and when | Public | Built in `kalux_requests_v1` (#24, not deployed). The app posts and closes a request with a private fee only, and never falls back to a public one: a public fee would name the customer beside it (slice 11, #31) |
| A request on the board: its words, field and area | Public | Decided by Joshua, 2026-12-04. Names are free in any field, so no key could keep a field's readers to real businesses in it: anyone can read a request on the board. The customer is not named (the request's id is a hash of a secret the vault keeps, and the app pays with a private fee); only an account holding a business name in the field can answer, which sorts answers and keeps nobody out. The app shows the customer every public word before posting and refuses a street address as the area (slice 11, #31) |
| A private request to chosen businesses | Private | Decided by Joshua, 2026-12-04; built in the app (slice 11, #31), waiting on deploying `kalux_letters_v1`. The customer picks up to ten businesses, by name or from the directory's listings in a field. Each gets a hello signed from the customer's account, so the business sees which account sent it; the hello says only that a private request follows. Once the business answers the hello, the request's words go in that conversation, sealed under the conversation's key (P-256 and ML-KEM-768) so only that business can read them. Nothing on the board, and the requests program is not used |
| A business's answer to a request on the board | Private | Built in the app (slice 11, #31), waiting on deploying `kalux_requests_v1`: sealed in the business's browser to the request's own key, P-256 and ML-KEM-768 together, made for that request alone; only the customer's vault holds its private halves. The seal is also bound to the key of the answering business's name, which the program stores beside the answer, so a business that copies another's reply from the chain, or names another business inside its own, gets an answer that does not open. The business cannot open its own answer once sent |
| Which business answered which request, and when | Public | The requests program stores the answering account, its name's key and the height with every answer. The page says so before a business answers |
| A worker's resume | Selective | Sent only with an application, as the facts the worker picks under one root, inside the sealed application (#32); the rest stays in the vault. Chosen facts under one root: built (#26) |
| Work history: credentials a business vouches for | Selective | Built in `kalux_credentials_v1` (#45) and in the app (#60, #66, #70), not deployed. A worker asks a business in a connected conversation; the business vouches only in answer, and only a business-name holder can issue. Public on chain: that this business account, holding the name with this key, issued some credential at a height, and whether it was later replaced or withdrawn and when. Never the worker, their account, the kind or the words; someone who knows who worked for the business, and when, may guess from the height. The seed that opens the words goes to the worker sealed to a key only the worker's account opens, and is deleted from the business's list once the worker's word that it is kept is read: each device of the business deletes its copy the first time it opens the conversation or the list of credentials it vouched after reading that word, or when it is asked to deliver, including a device restored from a file saved after the issue (a saved-account file made before then, or a device that has done none of these since, still holds it). The worker shows chosen facts as a copy or a file, naming its account only when it turns that on; up to four go with a job application, always naming the applicant's account. A reader's check asks the public Aleo explorer about the credential and the issuer's name. Facts a worker proves without showing them ("at least N years") are not built |
| Reviews of a business | Public once written; the writer is never named | Built in `kalux_reviews_v1` (#39) and in the app (#61, #65), not deployed. Only an account that accepted a job offer the business signed can write one, once per job, with the one-use ticket the acceptance gave it; it may revise it once and withdraw it, and the business may reply once to each version. Public: the stars, tags and words, the business account, the job id, the reply, the blocks each was written in, and the last block a review may land in, which is always 1,200 blocks (about 45 minutes at the pace measured on testnet, 2.18 seconds a block on 2026-12-08) after the block the writer's app read; a withdrawal clears the words on chain, and the chain's history keeps them. The admin can remove a review or a reply (Open decision 4); its words are cleared the same way. Never the reviewer's account, and never the offer's deadline: both are only in private records, and every call pays a private fee. The app sends an acceptance only until 1,200 blocks (about 45 minutes) before the offer's deadline, and a review only until 1,200 blocks before its window closes, so neither call names that deadline or the window's end. Before a review is sent, the writer's app asks the public Aleo explorer whether the job already has one (`reviews` at the job id), so the explorer's operator sees that job id before it is public. The business, which made the offer, knows who wrote it, and so does Shield's proving service while it proves. A partner app can too: one the business opens its account in can read the job id beside the hand-off, and one the writer opens their Kalux account in can read their tickets. The partner contract forbids it (`docs/architecture/HANDOFF.md`, part 8); nothing in Kalux can stop it. Someone who knows when a customer hired the business may match the review's block. Only business accounts are reviewed. Not built: telling a real customer from a second account of the business, so a business can review itself through accounts it controls; the profile says so |
| A business mark ("Domain checked: <domain>") | Public | Built in `kalux_marks_v1` (#49) and in the app (#62, #67, #71: the label wherever a business is shown, asking for a name or a mark, accepting, the marker's page), not deployed. Public on chain: the holder's account, the name's key, the marker, the checks, the domain, a commitment to the marker's evidence record, the heights, and who ended it. The record itself stays in the marker's vault. The label shows only after the business accepts the mark on chain, and never says "Verified". The token the business publishes ties its domain to its Shield account in public, for good, and the page says so before building it. The rules a marker follows are in `docs/policy/MARKING_POLICY.md`. On the real build the label draws nothing and the pages read and send nothing |
| Every marked business, and every marker | Public | The `marks` mapping lists each marked business's account, name key and domain, and the token on the domain gives the name: decision 12 (names are not a public directory) does not hold for a marked name. The `markers` mapping lists the accounts the admin added, when, and from when a retired one's marks stop counting. Nothing counts marks per marker or per business |
| Who applied to a job, and how many | Private | Nothing public says. Built in Kalux (#22, #25), not deployed. Shield's proving service sees which account applied to which posting (see the next row), and anyone who can read the business's letters can count the applications per posting, and anyone who can read the applicant's letters can list the postings that account applied to |
| An application's contents | Private | Built in Kalux (#22, #25, #32), not deployed: the application, with any resume facts, is sealed to the posting's hybrid hiring key (P-256 and ML-KEM-768) and sent as one `hello` record the applicant signs in Shield. The business learns which account applied. Shield proves through Provable's service by default (`packages/wallet/README.md`), which sees the private inputs of `hello`: the signing account, the business's address and the posting's application id. So that service can tell which account applied to which posting; it sees only the sealed text, never what was written (`app/src/apply/README.md`) |
| Every message | Private | Built in Kalux (#19, #25), not deployed: after the hello, each message is a sealed letter under a hybrid conversation key (P-256 and ML-KEM-768). The hello that starts a conversation, and its answer, are not sealed with that key (there is none yet): their names, public key halves and optional line of up to 300 bytes are under the Aleo record's lock only, and Shield's proving service sees them in plain, as it sees the sending account and the recipient's address for every message (`app/src/messages/README.md`) |
| A job offer and its acceptance | Private | A business sends an offer from a conversation, and the other side finds, checks and accepts it. The words of the terms go sealed in the conversation; the offer's records hold a salted hash of them, the kind, the deadline and the partner app the business picked, all private. Public is which step was taken and when (an offer made, a deadline moved later, an acceptance, an acceptance of an offer whose deadline was moved), and for an acceptance the last block it may land in, always 1,200 blocks after the block the app read. A long offer's sealed words go as pages just before it, so their number shows its size to within 7,936 bytes. Every call pays a private fee. Shield's proving service sees both accounts, the account named for the hand-off, the deadline, the terms hash and the partner, never the terms. Accepting gives each side a private hand-off record. Kalux moves no money; making the agreement and paying, from that record, in a partner app is being built (decision 17). Built in `kalux_reviews_v1` and in the app (#39, #61; the hand-off's slices H2 to H9, `docs/architecture/HANDOFF.md`), not deployed: on the real build every write stops before Shield is asked. The export that carries the terms to a partner app is made in the browser and never touches the chain; no partner app reads one yet |
| An interview message | Private | Built in the app (the hand-off's slice H9), waiting on deploying `kalux_letters_v1`. Kalux hosts no interview: it sends your time and place to the other side, sealed. The business sends a time, a place and a note as a message in the conversation an application began, sealed under the conversation's key (a long note as pages). Public is that a letter was sent, as for every message; Shield's proving service sees the sealed text, and the sending account and the recipient as for every message. The place is shown as text to copy, never as a link |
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
| Prove a work history entry is real | A credential issued by the employer, held privately, with a public commitment | Built in `kalux_credentials_v1` (#45) and in the app (#60, #66, #70), not deployed: one public entry per credential, under the issuing account, with the key of its business name, a status and two heights; the worker and the words are not on chain. The worker shows chosen facts under the credential's root, and a reader checks them against it and the chain |
| Prove "at least N years' experience" or "holds a current licence" without showing the document | A proof checked in an Aleo program | New |
| Review only if you accepted a job offer from the business | A one-use ticket made when the customer accepts the offer the business signed; Kalux moves no money | Built in `kalux_reviews_v1` (#39) and in the app (#61, #65), not deployed. Seen only against the fake wallet: whether Shield spends a record as the app expects waits on Joshua's record probe |
| Show a business mark ("Domain checked") | A marker account the admin adds checks a domain and signs a public mark; the business accepts it on chain | Built in `kalux_marks_v1` (#49) and in the app (#62, #67, #71), not deployed. The viewer's app runs the marking rule again before it draws a label |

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
- **Not here.** Facts a business vouches for are credentials, kept apart from the resume (the work history row above).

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
