# How Hewn does it: the concepts Kalux builds on

Written 2026-12-03 from a read of `PNWBNW/hewn` and `PNWBNW/pnw_mvp_v2` (the commits are in
`docs/reference/hewn-dive/README.md`). This is a reading of code and docs: nothing was run, and nothing was
checked against the live chain. The detailed notes, with file and line references, are in
`docs/reference/hewn-dive/`. A few claims were re-checked by hand and are marked ✔; the rest are as the readers
reported them.

## The model in one page

Hewn has no server and no database. Everything lives in one of three places:

| Place | What is kept there | Who can read it |
|---|---|---|
| Public mappings on Aleo | Things meant to be public: names, job postings, statuses, commitments, anchored roots | Anyone, straight from the explorer API |
| Private records on Aleo | Letters, agreements, credentials, profiles | The record's owner, through their wallet (and anyone holding their view key) |
| The vault: encrypted IndexedDB in the browser | The working copy of everything: conversations, applicants, keys, settings | Whoever unlocks it with username and passphrase |

The wallet (Shield) signs every write and decrypts the owner's records. The app is a static page
that reads the explorer and talks to the wallet.

"Messages are saved with the wallet and the device's IndexedDB" is exactly this: a message is a
private record on chain (the wallet can always find it again), and the readable history is in the
vault.

## 1. Private messages: letters

**The program** (`hewn_letters_v2.aleo`) is small and holds no public state at all. ✔

| Call | Makes | Room for the sealed message |
|---|---|---|
| `send` | A `Letter` for the recipient, a `SentLetter` copy for the sender | 1,052 bytes |
| `send_page` | A `Page` for the recipient, **no sender copy** ✔ | 7,934 bytes |
| `send_many` | 8 `Letter`s and one `SentLetter` | 1,052 bytes |

Every record has an owner, a 32-byte **lookup**, and the sealed bytes. The program checks almost
nothing: it is a post box. It costs about 0.0066 ALEO a letter and 0.087 a page on testnet.

**The envelope.** Two parties who share a 32-byte **pair key** can each work out where the other's
next message will be:

- lookup = BLAKE3(domain tag, pair key, kind, sequence number)
- message key = HKDF-SHA256(pair key, salt `PNW::MAILBOX::v1`, info = kind)
- sealed message = version byte, 12-byte IV, AES-256-GCM over deflated JSON, bound to the lookup

Each side writes under its own "kind", so the two never collide, and each counts its own sequence
numbers ("slots"). To read, the app asks Shield for all of the program's records and walks the
slots from the last one it read until it finds a gap.

**Getting a pair key.** Four ways are in use:

1. **From an agreement:** a random key placed inside the employment agreement record.
2. **A handshake riding on messages:** each side sends a P-256 public key; the pair key is derived
   from ECDH.
3. **Hello, for strangers:** an unsealed letter at a lookup anyone can compute from the
   recipient's address, carrying a name and a P-256 public key. Both sides then derive the pair
   key. This is how customers and businesses connect, and it is the natural fit for Kalux.
4. **One shot to a public key:** the job application (section 5).

**What others learn.**

- A chain observer: that a letters call happened, when, and its fixed size. Also who paid the fee,
  because fees are public by default. ✔
- Someone with the recipient's view key: the lookups, the sender, the sealed bytes, and the full
  contents of a hello. Not the contents of anything sealed under an ECDH-derived key.
- Who a letter is from is decided in the app: it trusts Shield's `sender` field on the record.

**What is not there yet.**

- No forward secrecy: one static key per pair. The "new key every 24 hours" decision is not built.
- The post-quantum work (`packages/pair-keys`, ML-KEM-1024, and `packages/hqc`) is a tested
  library that nothing in the app calls. ✔
- Nothing is ever deleted on chain. Retention code is left over from the retired IPFS mailbox.
- No polling or push: the app checks for mail once when a screen opens.
- Shield returns every record on every read, with no "since block" filter. This will slow down as
  an account's history grows.

## 2. Identity: names

- A name is 3 to 16 characters; `.hewn` is only how it is shown. Its hash is computed in the app
  and the chain never checks the hash against the text, so the app re-checks on every read.
- The **registry** stores owner, kind (worker or business), an industry code (1 to 40 for a
  business, 0 for a worker) and one primary name per address. The **registrar** is what people
  call; the app uses its free paths. It also holds the plain text for reverse lookup.
- Everything about a name is public: the text, the owning address, the kind, the industry.
- The job board's gate, `assert_employer_owner`, checks owner and industry code.
- **"One kind of account per wallet" is enforced only in the app**, not on chain, though two
  comments in the code say otherwise.
- The registry and registrar are upgradable under one admin key. The jobs, cards, credentials and
  letters programs are fixed forever (`@noupgrade`).
- **Hewn's own mainnet plan drops this registry**: `.hewn` becomes an Aleo Name Service domain
  under a new program, with a new hash formula and nothing migrated. All of that is still on
  paper.

**Profiles.** A worker profile is a private record (names, age, state, industry, and so on). Its
only public trace is a block height. There is no way to reveal one field and not the rest. The
business profile program exists but the app never calls it.

**Agreements** (`employer_agreement_v5`). The business sends sealed terms as a letter and creates
an offer; the worker accepts; each ends up holding a record with both sides' public keys. Public
state is only a status by agreement id and by a "pair tag" (a pseudonym for the pair). Other
programs can ask "do these two have an agreement?", which is how credentials are gated.

## 3. Selective disclosure: what exists

This is the centre of Kalux, so it matters most to be exact: **Hewn has no built flow where
someone proves a fact without showing the data behind it.** No range proofs, no set membership,
no nullifiers. What is built is two simpler patterns.

**Pattern A: a private record with a public commitment.** `hewn_credentials_v1`: an employer who
has an agreement with a worker issues a credential (employment, skills, clearance, or custom). Each
holds a private copy. On chain there is a salted commitment with a status (offered, accepted,
declined, revoked). Another program can ask whether a commitment is active.
*Missing:* any way for the worker to show it to a third party. Opening the commitment by hand
reveals both addresses and the whole document, and nothing ties it to the person presenting it.
There is no expiry on chain, and only an employer can issue.

**Pattern B: anchor a root, open it later.** A closed bookkeeping period is hashed into a Merkle
root (BLAKE3, domain tags `HEWN::…::v1`, length-prefixed fields, salted leaves) and anchored on
chain. `/verify` takes the period file, recomputes the root in the browser, and checks the anchor.
The verifier sees everything in the file. The functions to prove a single leaf exist and are
tested, but no screen uses them. **This is the piece best suited to a selectively revealed
resume**: one salted leaf per fact, show only the leaves you choose.

**Deliberately public.** `hewn_cards_v1`: a public card per name showing when it joined. It
attests time on the network, not that a business is real.

**Designed, not built.**

| Design | The idea | State |
|---|---|---|
| Proof of income | Paystub records; a `prove` call checks "earned at least X" in the circuit and stores a claim commitment; the verifier scans a QR | 0% built |
| Review tickets | A one-use ticket minted in the payment transaction, so only real customers can review | 0% built |
| zPass | Issuer-signed credentials with zero-knowledge statements ("over 18") | The SDK is unusable as it stands; there is no issuer |
| Audit grants | `audit_nft` is deployed but unused, and its expiry trusts a number the caller supplies | Weak |

**What a marketplace needs that is missing**

| Kalux feature | Closest Hewn piece | Gap |
|---|---|---|
| Verified work history | Credentials | A presentation flow, holder binding, expiry, issuers who aren't employers |
| "Earns at least X" / "at least N years' experience" | Proof of income design | All of it |
| Reviews only from real customers | Review ticket design | All of it |
| Verified business badge | Cards; a licence registry nobody uses | An issuer model: who vouches, and how |
| Licence verification | None | Issuer signatures or an issuer registry |
| Reveal parts of a resume | Period-root Merkle code | Applying it to a resume; a format for the leaves |

## 4. The vault and the wallet

**Vault** (`packages/vault`: no dependencies, no network, reusable nearly as it is).

- A random AES-256-GCM data key encrypts everything. The unlock secret (username + passphrase,
  PBKDF2-SHA256 at 600,000 rounds) only wraps that key, so a recovery key is a second wrapped copy.
- "Stay logged in" keeps a non-extractable key in IndexedDB for at most 24 hours, by choice.
  Otherwise it locks after 15 idle minutes.
- The whole account is **one sealed blob, rewritten on every change**. Simple and safe; it will
  need thought if a Kalux account holds thousands of messages.
- Backups: an encrypted file, or on chain as pages sent to your own address.
- Unlocking with the wallet is mentioned but not built.

**Wallet.** Shield only, testnet hard-coded. Every write goes through one function that checks the
pinned editions of the programs against the explorer and then asks Shield to prove, sign and
broadcast. Records come back from Shield already decrypted. On a phone's ordinary browser the app
reaches Shield through a link and a relay, and reads only work while Shield is open. A computer
without the extension has no way in yet.

**Reading the chain.** One endpoint, the Provable explorer API, one mapping key per request. There
is no caching, no handling of rate limits, and no shared read client.

**Aleo limits that shaped the design.**

- Shield's prover takes single-call functions only, so anything that must also move money in the
  same transaction needs a probe first.
- 16 inputs and outputs a transition, 32 fields a record, 32 writes a finalize.
- 31 bytes fit in a field: a letter is 34 fields, a page 256, a posting's words 40.
- A private stablecoin transfer has no memo, and USDCx sends a compliance record to its issuer.
- Deployed programs can't be edited; a change is a new version.

## 5. The job board, end to end

**The program** (`hewn_jobs_v1.aleo`, fixed forever, no admin). Four public mappings: a count, an
index, the facts of each posting, and its words (title, location, description and the hiring
public key, as deflated JSON in 1,238 bytes). `post` costs $1, `update` is free, `feature` is $5 a
day up to 30 days, `close` is final. The fee is a public transfer of the **testnet** USDCx to a
hard-coded treasury ✔, so mainnet needs a new program whatever else is decided.

**Applying.**

1. Each posting has its own P-256 hiring key: the public half in the posting, the private half in
   the business's vault.
2. The applicant makes a one-time key pair and derives a pair key from ECDH and the posting id.
3. One page goes to the business: the one-time public key in the clear, then the sealed
   application (name, message, resume as text).
4. The business derives the same key, and the two carry on as an ordinary thread. Status changes
   (Seen, Interviewing, Offer sent, Hired, Not selected) are messages from the business.

Nothing on chain says who applied, to what, or how many did.

**Problems to fix rather than copy.**

- **The board only ever reads the newest 100 postings** ✔, one request at a time (about 300
  requests). Beyond 100, older postings can't be reached, featuring stops working for them, and
  100 × $1 pushes everything else off the board.
- **One malformed posting can blank the board**: the chain accepts facts the app's parser rejects,
  and the read loop doesn't catch the error.
- **"Apply once" isn't enforced.** It relies on a sender's copy, and pages make none ✔. A repeat
  application shows up as a second applicant.
- Every applicant to a posting uses the same lookup, so the business's view-key holder can count
  them, and junk under that lookup is cheap to send.
- Postings follow the name: if a name changes hands, so do its postings and its incoming
  applications.
- **Nothing can be removed or hidden**, and no document discusses illegal or discriminatory ads,
  takedown requests, or erasing a resume. For a public marketplace this is the main liability
  question still open.

**The customer side.** Built, and all of it as letters: hello, a shared key, service agreements
replayed from messages, invoices, and payment by private transfer. Designed only: the directory
of businesses, sealed requests readable by one field of work, answers to them, an agreements
program, and review tickets (`docs/CUSTOMERS.md` in Hewn, 24 numbered decisions).

## 6. What this means for Kalux

Kalux stands alone (Joshua, 2026-12-03): nothing below is imported or called from Hewn. "Reusable"
means the design carries over and the code is written again in Kalux, under Kalux's own names
(`docs/architecture/ARCHITECTURE.md`).

**Reusable nearly as it is:** the vault; the letter envelope and codec; the hello handshake; the
application key exchange; the Shield connection and the checked-send path; the Merkle root code;
the board's read path.

**Needs its own version:**

- The conversation model. Hewn's is one large file tied to payroll, offers and bills.
- The programs. The jobs program is tied to the test token and to a registry Hewn plans to
  replace, and letters would mix Kalux's records with Hewn's unless Kalux uses its own.
- Listing and paging, built for a board that grows past 100.
- A chain read client with caching and backoff.

**New work, where Kalux would lead and Hewn could follow:** presenting a credential to a third
party; a resume with selectively revealed facts; review tickets; a verified-business model; some
answer to moderation on a board nobody can edit.

## Decisions still open

The current list is in `docs/plan/PLAN.md`. The first two were settled on 2026-12-03:

1. **Names:** *settled.* Kalux has its own registry.
2. **Programs:** *settled.* Kalux deploys its own and calls none of Hewn's.
3. **Moderation:** what Kalux does about a posting that shouldn't be there, when the chain keeps
   it forever. The app can decline to show it; that needs a rule and someone to apply it.
4. **Which selective disclosure feature comes first.** The resume with revealed facts is the
   closest to existing code; verified work history is the closest to an existing program.
