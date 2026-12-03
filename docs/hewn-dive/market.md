# Hewn job board + customer marketplace: how it works today (code-first)

Repos: H = /home/user/pnwbnw/hewn, P = /home/user/pnwbnw/pnw_mvp_v2. App code is under H/apps/business/src (abbreviated `src/`).
All findings are from reading code; nothing was run (no tests, no chain calls). Items marked [UNVERIFIED] were not checked.

---------------------------------------------------------------------------------------------------
## 1. hewn_jobs_v1.aleo (P/src/layer1/hewn_jobs_v1.aleo/src/main.leo, 240 lines)

Imports: `pnw_name_registry_v2.aleo`, `test_usdcx_stablecoin.aleo` (main.leo:37-38). program.json points both at local stubs
(P/src/stubs/...); README says the deploy workflow swaps them for the real testnet programs before compiling (README "Tests").
Deployed on testnet 2026-10-19, tx at1354m4j9...se80q4n, 8.924 credits (H/docs/JOB_BOARD.md:9-10). `@noupgrade` constructor (main.leo:238-239):
no admin, no upgrade, no delete/moderation transition. A change = hewn_jobs_v2.

### Constants (main.leo:56-63)
- HEWN_TREASURY = aleo1s8t86aza932zah3mv5knclvnn5zy4gedpl5a4wn5h2yrt08mxqzsw5amdd (hard-coded; "the account the name registrar pays")
- POSTING_FEE = 1_000_000u128 ($1, USDCx 6 decimals); FEATURE_FEE_PER_DAY = 5_000_000u128 ($5)
- MAX_FEATURE_DAYS = 30; BLOCKS_PER_DAY = 28_800 (assumes 3 s blocks); MAX_FEATURE_BLOCKS = 864_000

### Structs (main.leo:67-83)
- `Posting { employer_name_hash: field, posted_height: u32, open: bool, featured_until: u32, pay_type: u8 (0 hidden/1 hourly/2 yearly),
  pay_min: u64, pay_max: u64 (cents), employment_type: u8 (0-5), hours_per_week: u16 (tenths, <=1680), place: u8 (0-3) }`
- `Body { words: [field; 40] }`

### Mappings (main.leo:86-90), all public
- `posting_count: u8 => u32` (key 0u8: postings ever made)
- `posting_at: u32 => field` (index -> posting id; append-only)
- `postings: field => Posting`
- `posting_body: field => Body`
No per-employer index, no open-only index, no featured index, no category/industry on the posting.

### check_facts (main.leo:41-52) - shared by post/update
name hash != 0; pay_type <= 2; pay_max >= pay_min; if pay_type == 0 both amounts 0; employment_type <= 5; hours <= 1680; place <= 3.
NOTE: chain allows pay_type 1/2 with pay_min = pay_max = 0 and any u64 amounts; the app is stricter (see 1.6 DoS).

### Transitions (all inputs public)
- `post(posting_id, employer_name_hash, suffix_code, pay_type, pay_min, pay_max, employment_type, hours_per_week, place, body)` main.leo:93-144.
  Off-chain: id != 0, check_facts, suffix 1..40. Calls registry `assert_employer_owner(name_hash, self.signer, suffix_code)` and
  `test_usdcx_stablecoin.aleo::transfer_public_as_signer(HEWN_TREASURY, POSTING_FEE)`. Finalize: owner.run(); paid.run();
  assert id unused; n = posting_count[0]; posting_at[n] = id; count = n+1; postings[id] (posted_height = block.height, open = true,
  featured_until = 0); posting_body[id] = body.
- `update(...same...)` main.leo:146-180. Free. Gate, then finalize: posting exists, same name hash, open; replaces facts + body,
  keeps posted_height and featured_until. (Old values remain in chain history; only the mapping value changes.)
- `feature(posting_id, employer_name_hash, suffix_code, days)` main.leo:185-213. days 1..30; pays 5_000_000 * days; finalize:
  same name, open; from = max(featured_until, block.height); until = from + days*28_800; assert until - block.height <= 864_000.
- `close(posting_id, employer_name_hash, suffix_code)` main.leo:215-236. Free. Sets open = false; irreversible (no reopen). Body stays in
  posting_body forever.

### The gate, exactly
`assert(suffix_code >= 1u8 && suffix_code <= 40u8)` then registry `assert_employer_owner` (P/src/layer1/pnw_name_registry_v2.aleo/src/main.leo:230-237):
`name_owner[name_hash] == owner` AND `employer_suffix_code[name_hash] == suffix_code`. Worker names have suffix 0 so can never pass.
- Ownership follows the NAME, not the wallet: whoever later holds the name controls its old postings (JOB_BOARD.md:158-160; "sellback
  flow should close open postings first. Not changed in the program").
- The registry is `@admin` upgradable (registry main.leo:239), so the job board's ownership check rests on an upgradable program
  (H/docs/THREAT_MODEL.md:721-749, esp. 739-742, 748-749). Admin "can register any free name".
- Business names are free on testnet (EMPLOYER_PRICES all 0n; mainnet comment: $10/$100/$300) H/packages/records/src/registry/name_registry.ts:28-38.

### Fee mechanics
- Program name is the TESTNET stablecoin: `test_usdcx_stablecoin.aleo` (main.leo:38; H/packages/config/src/programs.ts:57 "testnet only").
  Mainnet needs a new program (new import => hewn_jobs_v2).
- `transfer_public_as_signer` from signer's PUBLIC balance to the treasury. The business needs >= $1 public USDCx (JOB_BOARD.md:48-51).
  Atomic: any failed assert => nothing charged.
- Public transfer => the posting business's address is public alongside its posting. Accepted ("posting is public anyway").
- Network fees measured: post 0.020269, update 0.014193, feature 0.006927, close 0.003964 ALEO (JOB_BOARD.md:11).
- App: fee mode (private/public) only changes which ALEO pays the network fee (src/chain/JobPanel.tsx:77-88).

### Body packing (src/chain/jobs.ts)
- BODY_FIELDS = 40, FIELD_BYTES = 31 => BODY_BYTES = 40*31 - 2 = 1,238 (jobs.ts:44-45; letters.ts:50).
- packBody (jobs.ts:94-104): `JSON.stringify([title, location, description, hiringKey?])` -> utf8 -> packPayload (deflate-raw via
  CompressionStream, prefixed 0x01 only if smaller; src/chain/compress.ts:18-25) -> packParcel: 2-byte length + bytes + zero padding,
  31 bytes per field little-endian (letters.ts:70-84).
- Limits before packing: title 80, location 80, description 4,000 chars (src/books/jobs.ts:70-72); over 1,238 packed => "The posting is
  too long to fit on the board" (jobs.ts:91, 98).
- The 4th element, the hiring public key, is 130 hex chars (uncompressed P-256, `^04[0-9a-f]{128}$`, src/books/thread.ts:224). The Leo
  comment says only "title, location, description" (main.leo:80) - doc mentions the 4th element (JOB_BOARD.md:108-110).
- DOC vs ARITHMETIC: doc says a 4,000-char description "usually fits" at 3:1 (JOB_BOARD.md:58-59). 4,000/3 = ~1,333 > 1,238, before the
  ~70-130 bytes the hiring key costs. Realistic ceiling is nearer 3,000-3,300 chars of plain English. Not measured.
- unpackBody accepts arrays of length 3 or 4 only (jobs.ts:115); an unreadable body shows the posting "without its words" (jobs.ts:258-262).
- Posting id: 31 random bytes as a decimal field, never 0 (jobs.ts:68-76).

### Listing / paging and scaling
- Reads go straight to the explorer REST: `${ENV.ALEO_ENDPOINT}/program/hewn_jobs_v1.aleo/mapping/<mapping>/<key>`, 10 s timeout
  (jobs.ts:194-202). No indexer, no cache, no server.
- `readRecent(read, max, openOnly=true)` (jobs.ts:266-277): reads posting_count, then for i = total-1 down to total-max, SEQUENTIALLY:
  posting_at[i], postings[id], and (if open) posting_body[id]. BOARD_DEPTH = 100 (src/chain/board.ts:13). Up to ~301 serial HTTP requests
  per board load, plus height, plus one registrar read per distinct business name (board.ts:31-45).
- "Newest 100" means the newest 100 INDICES. Closed postings count toward the 100 and are skipped (jobs.ts:265 comment, 273).
- Order: featured (featured_until > height) first by latest window, then by posted_height desc (jobs.ts:280-289). Applied only within
  those 100.
- Filters are client-side over the loaded 100: text (all words must appear in title/location/description/name), employment type, place,
  pay type (board.ts:58-68). No pay-range filter, no location structure, no industry filter, no pagination UI ("Showing the newest N open
  postings of T ever posted", src/chain/Board.tsx:150-153).

What happens at 10,000 postings:
1. Only indices 9,900-9,999 are ever read. The other 9,900 are unreachable from the UI, open or not. There is no "load more".
2. FEATURING BREAKS: a featured posting older than the newest 100 is not shown at all; $5/day buys nothing once 100 newer postings
   exist. The contract has no featured index, so the client cannot find featured postings without walking everything.
3. Board flush: 100 x $1 = $100 (plus fees; names free on testnet) pushes every legitimate posting off the board. `update` does not
   bump the index, so the only way back to the top is to close and re-post ($1).
4. If many of the newest 100 are closed, the board shows few or none even though older open postings exist.
5. Full walk cost: 3 requests per posting serial => 30,000 requests for 10,000 postings; explorer rate limits [UNVERIFIED - no limit
   documented in the repo for the explorer endpoint].
6. posting_count is u32 (not a practical limit). Mapping storage is permanent; closed bodies are never removed.
7. No on-chain filter keys: every search is download-then-filter.

### 1.6 Whole-board DoS by one malformed-for-the-app posting (found by reading; not exercised)
`readPosting` -> `parsePosting` -> `validateFacts` THROWS on facts the chain accepts but the app does not: pay amount > MAX_PAY_CENTS
(1e11) (src/books/jobs.ts:74, 94), or pay_type hourly/yearly with pay_max == 0 (src/books/jobs.ts:97). `readRecent` has no try/catch
around readPosting (jobs.ts:272; only readBody is guarded, jobs.ts:258-262), `loadBoard` awaits it in Promise.all (board.ts:32), and
Board.tsx shows "The board couldn't be read right now" (Board.tsx:43-45). So one posting sent directly to the program (bypassing the
app) for $1 would blank the board for every reader until 100 newer postings bury it. Fix is trivial (skip unreadable postings), but it
shows the parse path is not hardened against hostile chain data.

### Tests (P/src/layer1/hewn_jobs_v1.aleo/tests/test_hewn_jobs_v1.leo, 31 @test)
5 pass (post/update/close, no-pay, two postings, feature stacks, exact fee) and 26 @should_fail (unowned/unregistered/worker name, worker
code, wrong code, duplicate id, update other name, update/close after close, close unknown, each bad value, zero id, unpaid/short for post
and feature, 0/31 days, over cap, feature closed/other name/unknown) - test names at lines 20-493. Uses stubs with register_test_employer,
register_test_name, mint_test (README).

---------------------------------------------------------------------------------------------------
## 2. The application flow, step by step

### 2.1 Hiring key (business)
- On post (and on edit of a posting that lacks one): `posting?.hiring ?? await newHiringKey()` (src/chain/JobPanel.tsx:176).
  newHiringKey = WebCrypto ECDH P-256, extractable; public = raw uncompressed point hex (65 bytes), private = JWK {kty,crv,x,y,d}
  (src/chain/applications.ts:74-79).
- Public half -> 4th element of the posting body, in public mapping. Private half -> `JobPosting.hiring` in the business vault
  (`Company.jobs`), src/books/jobs.ts:53, 184; saved JobPanel.tsx:185-186.
- One static key per posting for its whole life; edits keep it.
- DOC vs CODE: doc says a pre-hiring-key posting "can't take applications... post it again" (JOB_BOARD.md:111-112, 147-148). Code: editing
  such a posting generates and publishes a key (JobPanel.tsx:176-177), so an `update` fixes it for free. Applicants.tsx:138 still shows the
  "post it again" message when the vault copy has no key.

### 2.2 Applying (worker; src/chain/work/Apply.tsx)
Preconditions: books open as a worker (Board viewer, src/app/board/page.tsx:16), a registered `.hewn` name in `work.profile` (Apply.tsx:53),
the posting has a hiring key (Apply.tsx:54), Shield connected (WorkShieldProvider/ShieldGate, Apply.tsx:34-36).
1. `queryNameOwner(entry.employerNameHash)` -> business account from the registry (Apply.tsx:62-63).
2. `applicantKey(hiringKey, postingId)` (applications.ts:93-101): validates the hiring key is on-curve (isP256Point), generates a one-time
   ECDH P-256 pair, derives the parties key, DROPS the one-time private key (never stored).
3. Derivation (applications.ts:82-90):
   shared = ECDH(one-time priv, hiring pub), 256 bits;
   partiesKey = HKDF-SHA256(ikm = shared, salt = utf8("PNW::APPLICATION::v1"), info = utf8(postingId decimal string) || one-time pub raw (65)
   || hiring pub raw (65)), 256 bits, hex.
4. Message (Apply.tsx:66-69): `{version:1, id, from:"worker", sentAt, body:{type:"application", postingId, name, nameHash, message, resume}}`.
   Limits: message <= 2,000 chars, resume required and <= 15,000 chars (src/books/thread.ts:241-242, 378-385). Resume is plain text;
   builder in src/books/resume.ts:46-58 + Apply.tsx:147-210. "Import from PDF" not built (JOB_BOARD.md:150-151).
5. packApplication (applications.ts:110-125): JSON -> packPayload (deflate) -> `seal(key, "application", 0, bytes)` from @pnw/mailbox:
   AES-256-GCM, key = HKDF-SHA256(ikm = partiesKey, salt "PNW::MAILBOX::v1", info = kind "application"), envelope = 0x01 || iv(12) ||
   GCM(payload, aad = BLAKE3 lookup of (partiesKey, kind, seq)) (H/packages/mailbox/src/envelope.ts header + deriveMailboxKey).
   Parcel = one-time public key (65 bytes, in the clear inside the record) || envelope. Must be <= PAGE_BYTES = 256*31-2 = 7,934
   (letters.ts:52-55) else "The application is too long to send; shorten the resume".
6. Send: `new LetterBox({wallet, to: employerAddress}).put(applicationLookup(postingId), parcel, {feeMode})` (Apply.tsx:74).
   applicationLookup = SHA-256(utf8("PNW::APPLICATION::v1") || utf8(postingId)) hex - identical for every applicant, computable by anyone
   who knows the posting id (applications.ts:68-71).
   letterCall (letters.ts:113-125): parcel <= 1,052 bytes => `hewn_letters_v2.aleo/send` (Letter to recipient + SentLetter to sender);
   larger => `send_page` (Page to recipient ONLY, no sender copy). An application with any real resume is a Page.
7. Vault (Apply.tsx:79-93): `work.applications` gets {postingId, employerNameHash, employerName?, employerAddress, title, partiesKey, sentAt}
   (src/books/work.ts:165-177, 827-830) and the application becomes item seq 0 of the thread keyed by partiesKey.
   Note `transactionId` exists on the type but Apply never sets it.

### 2.3 After (conversation)
Business derives the same key: `businessKey(hiring, oneTimePub, postingId)` (applications.ts:104-107). Then an ordinary letter thread under
partiesKey (src/chain/thread.ts): worker side kind `thread_w` from slot 1 (slot 0 was the application), business side `thread_b` from slot 0;
each slot lookup = BLAKE3("PNW::MAILBOX::LOOKUP::v1" || 0x00 || partiesKey || kind || u32be(seq)) (envelope.ts). Readers accept a letter only
if record.sender is the other party's account (letters.ts:346-355, THREAT_MODEL T16 :569-579).

### 2.4 What an observer learns
- Public chain observer: that a `hewn_letters_v2` `send_page` (or `send`) transition ran, its fixed size, time, and the fee payer if the
  fee is public. hewn_letters_v2 has no mappings/finalize (P letters main.leo:28-30). Not the recipient, lookup, posting, sender or content.
  The program "never sees an applicant" (jobs main.leo:8-9). Nothing on chain counts applications.
- Fee payer: with Shield today a sponsor (Provable) pays a public fee, so the public cannot tie the tx to the sender but Provable can
  (THREAT_MODEL.md:289-293, measured 2026-10-16; "policy may change").
- Residual: timing correlation (a send_page shortly after a posting appears/was viewed) and the explorer operator seeing a reader's IP
  fetching particular postings/names then a tx broadcast. Not discussed in docs for the board specifically.
- Holder of the BUSINESS view key (the business may store its view key in its books, THREAT_MODEL T20 :697-719; or an auditor): sees each
  Page record: sender account, lookup (=> which posting, since lookup is a public function of the posting id => applicant count per
  posting), the one-time public key. Cannot read the application without the posting's hiring private key (JOB_BOARD.md:122-123).
- The business: applicant's account, registered name, message, full resume. Permanently (records cannot be unsent; `drop` is a no-op,
  letters.ts:270).
- The explorer/registry reads: business name lookups per posting, owner lookup at apply time.

### 2.5 Once-per-posting limit - weaker than documented
Doc: "Each account can apply once to a posting (the letter box refuses a second letter under the same lookup)" (JOB_BOARD.md:123-124).
Code reality:
- hewn_letters_v2 enforces nothing (no state). The refusal is client-side: `LetterBox.put` calls `hasSent(lookup)`, which looks for a
  SentLetter record with that lookup in the sender's own wallet (letters.ts:239-246, 264-267, 293-296).
- `send_page` creates NO SentLetter (P letters main.leo:69-73). So for page-sized applications (the normal case) hasSent is false after
  any reload/new LetterBox; only the in-memory `sent.add` (letters.ts:245) and the vault's `work.applications` (Board.tsx:135 hides the
  Apply button) stop a repeat. A restored/second device, a cleared vault, or a custom client can apply again.
- Business side dedups only by partiesKey (src/chain/applicants.ts:30-32; books/jobs.ts:216, 279). A second application has a new
  one-time key => new partiesKey => a second applicant row for the same name/account. No dedup by account or name hash.
- Worker vault: one application per posting; a later one replaces the earlier record (work.ts:826-830), orphaning the first thread key.

### 2.6 Known / observable weaknesses
1. Static hiring key, no forward secrecy on the business side: the private half sits in the vault for the posting's life (and after);
   compromise of the vault + the account's records opens every application to that posting. Applications are permanent chain records.
2. Hiring public key is taken from the public mapping with no signature binding it to the business beyond "only the name owner can
   write posting_body". If the name changes hands (sellback) the new owner can `update` the body with their own key and receive
   future applications; the letter also goes to `queryNameOwner` at apply time (Apply.tsx:62), i.e. to the NEW owner.
3. Sender authenticity is by the wallet-reported `record.sender` + registry lookup (`applicationFrom`, applicants.ts:46-52). If Shield
   omits the sender the application is counted as "not sent by the name's owner" and dropped (Applicants.tsx:86-89).
4. Anyone can write junk under a posting's lookup at network-fee cost; counted as "unreadable" (applicants.ts:33-35). Each Check
   re-fetches ALL letter records of the wallet for both letter programs (letters.ts:287) and re-runs ECDH on every letter under the
   lookup (applicants.ts:27-29): linear, unbounded.
5. MAX_APPLICANTS = 1,000 per posting; exceeding it throws inside the check loop and aborts the whole check (books/jobs.ts:136, 280;
   Applicants.tsx:92-96). Worker names are free on testnet (name_registry.ts:28), so sybil applications are cheap.
6. Applicant keeps no on-chain copy of a page-sized application (no SentLetter); restore-from-chain cannot recover it [inferred from
   letters.ts:258-261; the backup path in chain/conversation_backup.ts was not read].
7. Parties key is stored long-term in both vaults; dropping the one-time private key adds little once partiesKey is kept.
8. Posting capacity: 7,934-byte page minus 65 (point) minus 29 (envelope overhead) = 7,840 bytes for the deflated JSON; 17,000 chars of
   English at ~3:1 usually fits, not guaranteed.
9. Applicant must already have a registered name + Shield + a worker account: no anonymous or first-contact-without-name applications.
10. Message ordering/ids rely on device clocks (T16 :580-602).

---------------------------------------------------------------------------------------------------
## 3. Applicant management and statuses

### Business side (src/chain/Applicants.tsx, src/chain/applicants.ts, src/books/jobs.ts)
- Entry: /jobs -> a posting -> Applicants (dynamic import). Shield must be connected on the linked account; mismatch refused
  (Applicants.tsx:138-147).
- `check()` (Applicants.tsx:67-129), on open and on "Check":
  1. `letters.getAll(applicationLookup(id))` -> `openApplications` with the hiring key; skip known/duplicate partiesKeys; count unreadable.
  2. For each found: `queryNameOwner(nameHash)`; `applicationFrom`: name text must hash to nameHash (nameMatchesHash), owner must exist
     (else "unnamed", left for later), and `record.sender === owner` (else "not theirs", never kept).
  3. Kept: `addApplicant` on the posting (Applicant {partiesKey, name, nameHash, address, appliedAt, status?, statusAt?},
     books/jobs.ts:56-68) and the application stored as the first item of a mailbox thread filed under worker id
     `applicant:<first 16 hex of partiesKey>` (books/jobs.ts:272; doc says `applicant:<key>`, JOB_BOARD.md:141).
  4. Then `readThread` for every applicant (their slots from 1).
  Status line reports: N new, N from a name with no account, N not sent by the name's owner, N unopenable.
- Per applicant, four actions (Applicants.tsx:195-212):
  - Conversation (the standard Conversation component, offersHref /jobs?tab=offers).
  - Set a status: one letter `{type:"application_status", postingId, status}`; choices seen, interviewing, offer_sent, hired,
    not_selected, closed (Applicants.tsx:264; applicants.ts:65); recorded on the applicant (setApplicantStatus, books/jobs.ts:286-291).
  - Set up an interview: a text message built by interviewText(when, where, note) then the `interviewing` status: two letters, two
    Shield approvals (Applicants.tsx:316-323). Interviews are not on chain (JOB_BOARD.md:161).
  - Send an offer: the existing employment OfferPanel with {address, nameHash, name} (Applicants.tsx:209-211) -> this is Hewn payroll's
    employer_agreement flow, a hard dependency on the rest of Hewn.
- Statuses are free-form: no state machine; any status can follow any other; nothing sets `offer_sent`/`hired` automatically.
- Closing a posting notifies nobody; "telling every applicant at once" is not built (JOB_BOARD.md:150) - one letter each by hand.
- Label: registered name if it hashes back, else short address "(name not verified)" (applicants.ts:55-56).
- Vault caps: 500 postings (books/jobs.ts:75), 1,000 applicants per posting.

### Worker side
- `work.applications` list + thread per partiesKey. /work/applications (src/app/work/applications/page.tsx:20-60) lists title, business
  name or "A business", applied date, status, unread count; links to /work/messages#with=<postingId>.
- Status = the latest incoming `application_status` item for that posting in the thread, else "applied" (work.ts:835-839). Only the
  business may send application_status; only the worker may send application (thread.ts:190-191).
- Labels (thread.ts:137-145): Applied, Seen, Interviewing, Offer sent, Hired, Not selected, Posting closed.
- No withdraw-application action exists. No notification when the posting is closed/edited on chain.
- Board shows "You applied. Your applications" from the vault (Board.tsx:171-180).

---------------------------------------------------------------------------------------------------
## 4. Customer side

### 4A. BUILT (no new Leo; uses hewn_letters_v2, the registry, the stablecoin's transfer_private)
Doc inconsistency: CUSTOMERS.md front matter says `status: built` (line 2) and the checklist ticks 8 items (lines 19-38), but the Status
paragraph still says "Nothing is built" (line 9-10). Code confirms Step 1 is built.

Accounts: a third role `customer` with its own vault `hash(customer + username)`, portal /customer (Home, Businesses, Bills, Messages;
src/app/customer/*). Customer name is a personal (worker-kind) name on the registry; chain does not say who is a customer
(CUSTOMERS.md:118-161; src/chain/account_kind.ts:56-63). Note: doc lists a "Payments" page; app has bills/businesses/messages pages only
(payments are listed inside Bills) [page list from `ls src/app/customer`].

Connect / hello (src/chain/clients.ts, src/books/connections.ts, src/chain/clients/useHellos.ts; H/docs/LETTERS.md:224-249):
- Hello = plain JSON `{v:1, type:"hello", side:"business"|"customer", name, nameHash, publicKey}` (connections.ts:27), NOT sealed by an app
  key; the letter record (encrypted to the recipient) is the only lock.
- Sent with LetterBox.put to the other account under lookup SHA-256(utf8("PNW::HELLO::v1\n" + recipientAddress + "\n" + n)), n = sender's
  first unused of 0..15 (MAX_HELLOS = 16) (clients.ts:38-45, 80-86; useHellos.ts:40-51). Small => `send` => SentLetter exists.
- Reading: `readHellos` scans n = 0.. until an empty place, keeps the newest per sender, requires record.sender and an on-curve key
  (clients.ts:64-77). `checkHello`: the registry must give the sender's account the right kind of name (business for side business, person
  for customer); the name shown is the registry's, not the hello's (clients.ts:94-105). A side only hears from the other side
  (useHellos.ts:31).
- Key: `pairKey(mine, theirs, "PNW::CLIENT::v1")` = HKDF-SHA256(ECDH P-256(mine.priv, theirs.pub), salt "PNW::CLIENT::v1",
  info = the two public keys sorted, concatenated) (clients.ts:108-111; src/chain/coworkers.ts:53-63).
- States: none / waiting / asked / connected / ignored / ended (connections.ts:59-81). Ignore is remembered. Disconnect = a `disconnect`
  message; both keys dropped, history kept in `past` (max 2,000), their key retired (max 32); if I ended it their later hellos are ignored
  (connections.ts:215-241). MAX_CONNECTIONS 500.
- Stored: business `Company.clients`, customer `CustomerSide.businesses`, keyed by the other account.
- Conversation kinds: business writes `cl_b`, customer `cl_c`; allowed bodies: text, agreement_offer, agreement_answer, agreement_close,
  invoice, invoice_void, payment, disconnect (clients.ts:31-35).
- Either side starts: business adds a customer by registered name (Sales -> Customers; src/chain/clients/BusinessClients.tsx), customer
  finds a business by name (src/chain/customer/Businesses.tsx).

Agreements (src/books/service.ts, src/chain/clients/Agreements.tsx) - "option A", messages only, nothing on chain:
- ServiceTerms {id (16 hex, stable across revisions), rev (1..999), title <= 80, scope <= 4,000, priceKind fixed|hourly|estimate,
  amount cents, startDate, endDate?, closesWhen <= 300 chars free text} (service.ts:23-39, 75-94).
- Business sends `agreement_offer`; customer `agreement_answer` {id, rev, answer accept|changes|decline, note?}; either side
  `agreement_close` {id, reason complete|cancelled, note?}.
- State is derived by replaying the thread (`agreementsIn`, service.ts:139-163): offered -> changes | declined | active -> complete |
  cancelled. An answer counts only for the revision it names while "offered"; a revision must have a higher rev and cannot replace an
  active/complete/cancelled agreement; a close counts only on an active one.
- No warranty, dispute, terminate, change-order-on-active, mutual completion confirm, or reviews: those are design-only (4B).
- Accepted agreement => a project in the business books, closed once on complete/cancel (src/books/agreement_projects.ts; decision 23).

Invoices (src/books/bill.ts, src/chain/clients/DeliverInvoices.tsx): a sent invoice for a connected customer is offered under "To send to
customers on Hewn"; sending is one `invoice` message carrying a Bill (number, dates, lines <= 60, tax, total, memo, optional agreement);
voiding sends `invoice_void`. Customer's Bills are computed from messages (`billsIn`, bill.ts:152+), statuses open/paying/paid/void. A
printable invoice page exists for off-app customers (src/app/sales/invoices/print/page.tsx).

Payments (src/chain/customer/pay_shield.ts, PayBill.tsx, PayBusiness.tsx; src/books/customer.ts, client_payments.ts):
- Pay a bill: exactly the bill total as a private USDCx transfer (`transfer_private`, @pnw/rail queue.ts:106) from the customer's Shield
  account to the business account, through payroll's pay queue `runPayQueue` (resumable; an unknown outcome is never resent
  automatically). Every step is written to the vault first (pay_shield.ts:44-69). Then a `payment` message {amount, transactionId,
  invoiceId?, number?, note?} - a second approval.
- Pay without a bill (decision 24): pick a connected business or look one up by registered name (registry, businesses only); any amount,
  optional note <= 200 chars; same queue; a connected business gets the payment message.
- Business side: `paymentsToRecord` lists customers' claims; a payment is recordable only when the business's own account shows that
  transfer for that amount (For review list or its stablecoin records), and, where the sender is known, from that customer's account; a
  transfer two customers both claim is left to For review (client_payments.ts:1-17, 75-100). Recording posts receivable -> Shield account.
- Honest limits (CUSTOMERS.md:210-216): payment and receipt are two transactions; nothing on chain ties a payment to an invoice.

### 4B. DESIGNED ONLY (CUSTOMERS.md). No code: grep for hewn_market / hewn_service / ReviewTicket / inquiry finds nothing in src/ or in P.
Naming note: the designed "agreements program" is `hewn_service_v1` in the doc.

The 24 numbered decisions (CUSTOMERS.md:66-116):
1. A person can be worker and customer, as two accounts (revised by 17).
2. Posting a request is free for now; $1 later in a new program version.
3. Businesses post on the board too; posts sort by poster type, business posts filter by kind of work; self-described.
4. Workers' .hewn names never shown to a customer automatically; the business chooses.
5. Reviews at each payment, accumulate into a job average, private to the business until the job is complete/in warranty/closed, then
   post publicly together.
6. "Taking new clients" switch puts a business in a directory searched by field of work; the customer reaches out.
7. A request is readable only by businesses in the chosen field; refreshable for businesses that open up later.
8. Getting USDCx is the customer's responsibility.
9. Each payment issues a one-use review ticket in the same transaction (so a business can't withhold it; no review without paying).
10. A directory listing is free for now; $1 later.
11. Reviews only inside Hewn and only between two parties with an agreement.
12. Whether reviews go public is a term of the agreement, locked at acceptance.
13. One listing per business, one field (its registered industry code).
14. Spam on free requests: recipients mute first; a private posting pass only if it becomes a problem.
15. A business may post one public reply per review once public.
16. At most 24 reviews per job for now.
17. Customers have their own sign-up, login and standalone portal.
18. One username holds a worker + a customer account, never a business with either.
19. Order: account-backup restore first, then Step 1.
20. Business and customer link before any invoice (connect, optionally with an agreement); agreements in the conversation for now
    (option A), `hewn_service_v1` later; either can disconnect.
21. An invoice names its agreement when there is one; optional.
22. No cards for clients.
23. An agreed job becomes a project in the business's books.
24. Pay a business without an invoice, by registered name.

Directory (CUSTOMERS.md:218-238): listing public like a job posting: field of work = the name's industry code 1..40 (exact filter), "what
we are", "work we take on", service area (region + free words), and an inquiry key (P-256 public, private half in vault). Off hides it
(chain keeps that it existed). Search is client-side from chain. An inquiry = fresh key pair, sealed under ECDH with the inquiry key, like
an application via a hiring key; reveals the customer's account to that business.

Sealed requests to a field (CUSTOMERS.md:240-287): public sees only that a request was posted and when. Flow: customer writes it and picks
field (+ area); app reads the directory for every matching listing taking clients; seals the request once under a fresh random key; for
each business wraps that key to its inquiry key (P-256 ECDH with a fresh per-post key pair, HKDF-SHA256, AES key wrap) with a short tag
only that business can compute; wrapped keys ride in the post; unused places are random filler so the count is hidden; each business app
trial-decrypts every new post. The post holds the hash of a secret kept in the customer's vault; that secret (not the account) authorises
refresh/edit/close. Posted from the customer's wallet: unlinkable only with a private fee; the app warns on a public fee; a future $1 fee
must be paid privately. Refresh = one approval adds a page of wrapped keys for newly opened businesses; ~25 businesses per post; each extra
page is a transaction. Honest limits: anyone can register a business name in a field (free) and read that field's requests; recipients
can keep what they read; free posts invite spam.

Answers / bids (CUSTOMERS.md:274-278): a business answers inside the board, sealed to the post's key under a tag only it and the customer
can compute; the answer shows the business's name but not which post; the customer stays unnamed until they reply by letter.

Business posts (289-294): under its own name; public and filterable, or sealed to a field.

hewn_service_v1 (296-324): modelled on employer_agreement_v5: two parties, a record each, both P-256 halves in the records, no registry
call. On chain: agreement id hash, status, heights, warranty end. Statuses: Offered, Active, Work marked complete, Complete (customer
confirms), Warranty, Closed, Changed (change order), Cancelled, Terminated (reason code), Disputed (closing waits; "Hewn doesn't settle
disputes"). Specified closure: customer sign-off | final invoice paid | warranty ends | checklist; silent-party close after a grace period.

Invoices/payment through the agreement (326-357): `invoice` locks amount + final flag in a private Invoice record; `pay` in one
transaction: consumes the Invoice, private USDCx transfer customer -> business (program never holds money), a Receipt each, and a one-use
ReviewTicket. On chain: a spent-invoice marker + heights. PRECONDITION: a testnet probe that Shield's in-browser prover can do a private
USDCx transfer inside another program's call (it dropped exactly that in payroll); if it fails, payment stays a plain transfer and reviews
fall back to an app prompt. Third-party audit before mainnet.

Reviews (359-425): `note_review` takes the customer's agreement record + a ticket; stars, fixed tags, comment; goes privately to the
business at once; only a hash on chain, each hash chaining the previous; allowed while Active/Work marked complete/Complete/Warranty; <= 24
per job. If the agreement says public: once Complete/Warranty/Closed either side may `post_reviews` (all entries + average, program checks
every entry against its hash, none missing). Listing shows overall average, per-job average, entries. One public counter (reviewed jobs
per business) = a documented exception to the leakage guard. `reply_review`: one public reply per review. App warns comments go public.

Sketched calls (433-441): hewn_market_v1: list, update_listing, set_taking_clients, post_request, add_recipients, edit_request,
close_request, answer, post_business, close_business. hewn_service_v1: offer, accept, withdraw, change, accept_change, invoice, pay,
mark_complete, confirm_complete, close, cancel, terminate, dispute, clear_dispute, note_review, post_reviews, reply_review. Both free,
@noupgrade; $1 later = hewn_market_v2 with the app reading both.

Open questions (453-458): only ONE is listed: "Paying to see more" - charging to browse can't be enforced (chain reads are free);
recommendation: browsing stays free. Implicit open items elsewhere in the doc: the Shield prover probe (345-350); whether a private posting
pass is needed for spam (decision 14); the 24-review cap for long jobs (16); calendar invites (427-431).

Building order (460-472): probe; Step 1 (done); hewn_service_v1; hewn_market_v1 (directory, then requests and answers); reviews; calendar.
Must-fail test list at 474-493.

---------------------------------------------------------------------------------------------------
## 5. Spam, abuse, moderation, legal

What exists:
- Economic gate on postings: $1 USDCx + network fee + owning a business name (free on testnet; $10+ planned on mainnet).
- Names: shown only if the registrar's plaintext hashes back to the hash and matches ^[a-z0-9_]{3,16}$ (no look-alikes)
  (name_registry.ts:140-181; THREAT_MODEL T16 :605-610). Otherwise "A business".
- Applications believed only from the registered name's owner account (T16 :579).
- Reports (THREAT_MODEL T12 :486-499; LETTERS.md:170-190): a person can report a MESSAGE they received to Hewn's account as a letter
  (categories: harassment, not really from them, scam, spam, threat, other) or by email. Hewn reads them with its view key. A report
  "proves nothing on its own". There is no report path for a job POSTING (Board.tsx has no report/hide control).
- Terms (src/legal/terms.tsx:63, 32-36, 68-69): "Don't use Hewn to harass people, send scams, or break the law. Messages can be reported,
  and we may act on reports."; provided "as is" (AGPL-3.0); liability disclaimed "to the extent the law allows"; testnet may be reset,
  erasing names, letters, job posts (terms.tsx:22). Privacy page says job board posts are public by design (src/legal/privacy.tsx:60).
- Customer design: "recipients mute first; a private posting pass only if it becomes a problem" (CUSTOMERS.md:89-90, 285-287); "Hewn
  doesn't settle disputes" (314); review comments warned as public; "third-party audit before mainnet" for money-moving programs (352).
- THREAT_MODEL "Not yet covered": phishing look-alike sites, malicious extensions, denial of service are out of scope until first external
  release (465-468).

What does NOT exist anywhere in docs or code (searched docs/, src/legal, apps for moderat*, take down, illegal, discriminat*, unlawful,
defamat*, DMCA, Section 230 - no hits beyond the above):
- No content moderation policy or mechanism for the public board; no admin/foundation removal or hide transition (program is @noupgrade
  with no admin); no client-side blocklist/denylist of posting ids or name hashes; no "mute" implemented in code.
- No discussion of illegal content in immutable public mappings (discriminatory job ads, scams/fake jobs harvesting resumes, doxxing,
  illegal services, CSAM-adjacent text, IP infringement), of employment-ad law (EEO, pay-transparency, age), of the operator's liability
  as host of the front end vs the chain, of takedown/DMCA process, of GDPR/CCPA erasure for a permanent posting or for resumes held in
  permanent letter records, or of who "we" is in "we may act on reports" and what action is even possible (only front-end filtering is).
- No resume-harvesting defence: any business-name owner can post for $1 and collect full resumes + accounts.
- No rate limit on postings per name; no expiry (postings stay open until closed).
- The fee flows to a hard-coded "foundation treasury": taking money for listings + featuring is a commercial act worth flagging to
  counsel; not discussed.
- OPERATING_COSTS.md covers only mailbox storage/hosting/per-paycheck fee; it does not mention job-board or marketplace revenue, and still
  describes the Pinata/R2 mailbox that THREAT_MODEL T10 says was retired on 2026-10-22 (OPERATING_COSTS.md:17-20, 52-60 vs
  THREAT_MODEL.md:327-331). Posting fee ($1) and featuring ($5/day) decision is in JOB_BOARD.md:155-157.

---------------------------------------------------------------------------------------------------
## 6. Dependency list for extraction (what this code imports from the rest of Hewn)

### Workspace packages
- `@pnw/config` - `env` (ENV.ALEO_ENDPOINT) and `programs` (PROGRAMS.jobs.hewn_jobs, letters, registry, registrar, external.usdcx; EDITIONS
  pins used by the pre-send edition check).
- `@pnw/records/registry/name_registry` - queryNamePlaintext, queryNameOwner, nameMatchesHash, computeNameHash, kinds, prices.
- `@pnw/mailbox` - seal/open/partiesKeyFromHex/lookupId/MailboxError (envelope crypto; needs @noble/hashes blake3). The server client
  part is retired; only envelope.ts is needed.
- `@pnw/wallet` - fee-mode (readFeeMode, FeeMode), wallet-provider (AleoWalletProviderWrapper = Shield adaptor).
- `@pnw/ui` - button, card, tabs, utils(cn).
- Customer side only: `@pnw/rail` (runPayQueue, explorerNetwork, RailWallet, exclusion proofs for transfer_private), `@pnw/payroll`
  (Settlement type, ensureRailAccount), `@pnw/sales` (Invoice, Sales, invoiceTotals, receivePayment, suggestApplications, addCustomer),
  `@pnw/ledger` (formatCents, IsoDate, addProject/updateProject).
- `@provablehq/veil-core` parseRecord + generated ABI decoders `src/chain/generated/hewn_letters_v2` (letters.ts:33-36).

### App modules (src/)
Job board core (portable, nearly pure): chain/jobs.ts, chain/board.ts, chain/applications.ts, chain/applicants.ts, books/jobs.ts,
books/resume.ts, chain/compress.ts, books/key_point.ts (isP256Point).
Needs to come along or be replaced:
- chain/letters.ts (LetterBox, packParcel, letterThread, letterReader) and chain/letter_reader.ts (useLetters hook).
- chain/thread.ts (postToThread/readThread) and books/thread.ts (the message union + validateMessage, addToThread, statuses, limits).
  books/thread.ts is a monolith covering offers, schedules, channels, groups, events, backups, invoices: it must be split. chain/thread.ts
  pulls books/key_ring.ts, chain/key_ring.ts, chain/receipts.ts, books/thread_order.ts.
- books/mailbox.ts (business thread store: threadFor/updateThread/emptyMailbox) and books/work.ts (worker vault: applications,
  workThread/updateWorkThread, profile with name + nameHash).
- books/BooksProvider.tsx (useBooks/useOpenBooks/useWork/useCustomer: the encrypted vault, roles, updateCompany/updateWork/
  updateCustomer) -> `Company.jobs`, `Company.mailbox`, `Company.rail` (address, businessNameHash), `Company.clients`.
  Underneath: packages/vault and the login/backup stack.
- books/rail.ts (shortAddress, linked account), books/AuthCard.tsx (Field, FormError, inputClass, errorMessage), brand.ts (BRAND.name,
  nameSuffix, reportsAccount), shell/SectionView, shell/hash_params, shell/AppShell + books/BooksGate (public-path handling for /board).
- chain/shield.ts (useShield; the one place writes pass, incl. chain/editions.ts edition pin check), chain/work/execute.ts
  (executeAndWait), chain/work/WorkShield.tsx (WorkShieldProvider, ShieldGate), chain/ShieldStatus.tsx, chain/FeeChoice.tsx.
- chain/directory.ts (queryEmployerSuffix, lookupAddress, lookupName, DirectoryEntry), chain/offer.ts (only fetchLatestHeight is
  needed), chain/Conversation.tsx (the chat UI, with Report), chain/OfferPanel.tsx (employment offers - Hewn payroll; drop or replace).
- Customer side additionally: books/connections.ts, books/service.ts, books/bill.ts, books/customer.ts, books/clients.ts,
  books/client_payments.ts, books/agreement_projects.ts, books/company.ts, books/review.ts, books/opening.ts, books/display.ts,
  chain/clients.ts + chain/clients/* (Agreements, BusinessClients, ClientConversation, ClientPayments, DeliverInvoices, ShieldNeeded,
  checkConnections, useHellos), chain/customer/* (Businesses, BillsCheck, PayBill, PayBusiness, NamePanel, pay_shield),
  chain/coworkers.ts (pairKey), chain/account_kind.ts, chain/NameLookup, chain/TxLink, chain/balances, chain/review_feed,
  chain/work/Profile (name registration), app/customer/*, app/sales/* hooks.

### On-chain dependencies
- hewn_jobs_v1.aleo (testnet, @noupgrade, hard-coded Hewn treasury and test_usdcx import) -> Kalux needs its own program (new treasury,
  mainnet stablecoin, probably indexes/expiry/categories).
- pnw_name_registry_v2.aleo (assert_employer_owner, name_owner, employer_suffix_code; @admin upgradable) and pnw_name_registrar_v5.aleo
  (name_plaintext). The whole identity model (who may post, who an applicant is, where letters go) is the .hewn registry.
- hewn_letters_v2.aleo (+ v1 read) for all private messaging.
- test_usdcx_stablecoin.aleo (+ freezelist, multisig core) for fees and payments.
- Shield wallet (requestRecords with plaintext + sender, executeTransaction, transactionStatus); Provable explorer REST for mapping reads.

### Sizing
Smallest clean cut: the public board read path (jobs.ts, board.ts, Board.tsx, books/jobs.ts types, compress, name_registry reads, config)
has no vault dependency and could ship standalone almost as is. Everything private (apply, applicants, statuses, hello, agreements,
invoices, payments) is welded to the Hewn vault (BooksProvider), the thread/message monolith, the letters stack and Shield; the customer
payment path additionally drags in rail, payroll, sales and ledger packages.
