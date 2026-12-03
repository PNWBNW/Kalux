# Hewn private messaging ("letters") as it works in code today

Repos read (read-only): `/home/user/pnwbnw/hewn` (main @ 59fd12f, 2026-11-29) and
`/home/user/pnwbnw/pnw_mvp_v2` (@ b3d4219, 2026-11-12). Paths below are relative to
`hewn/` unless they start with `pnw_mvp_v2/`. `app/` = `apps/business/src/`.

One-paragraph model: a message is a JSON document, optionally deflated, sealed with
AES-256-GCM under a 32-byte per-pair key ("parties key"), padded to a fixed size, packed into
field elements and sent as a private Aleo record owned by the recipient through
`hewn_letters_v2.aleo`. The record's `lookup` field is a hash only the two parties can compute
(BLAKE3 of key, kind, sequence number), so the recipient's client finds "slot n" of a
conversation among all the records its wallet (Shield) returns. No server, no mapping, no
public state. Two locks: the record (owner's Aleo view key) and the envelope (pair key).

---

## 1. The program `hewn_letters_v2.aleo`

Source: `pnw_mvp_v2/src/layer1/hewn_letters_v2.aleo/src/main.leo` (95 lines, whole program).
No dependencies (`program.json`), AGPL-3.0-only.

### Records (all fields private; owners encrypted as for any Aleo record)

| Record | Fields | Line |
|---|---|---|
| `Letter` | `owner: address`, `lookup: [u128; 2]`, `parcel: [field; 34]` | main.leo:40-44 |
| `SentLetter` | same three fields; owner is the sender | main.leo:47-51 |
| `Page` | `owner: address`, `lookup: [u128; 2]`, `page: [field; 256]` | main.leo:54-58 |

No structs. **No mappings, no finalize/async, no public state** (main.leo:28-30). One constant:
`NOBODY` = the zero address (main.leo:37).

### Transitions (all inputs private)

| fn | Inputs | Outputs | Checks | Line |
|---|---|---|---|---|
| `send` | `to`, `lookup`, `parcel[34]` | `Letter`(owner `to`), `SentLetter`(owner `self.signer`) | `to != NOBODY`; lookup not all-zero | main.leo:60-67 |
| `send_page` | `to`, `lookup`, `page[256]` | `Page`(owner `to`) only; no sender copy | same | main.leo:69-73 |
| `send_many` | `to: [address; 8]`, `lookup`, `parcel[34]` | 8 x `Letter` (one per `to[i]`) + 1 `SentLetter` | each `to[i] != NOBODY`; lookup non-zero | main.leo:75-91 |

- `@noupgrade constructor` (main.leo:93-94): immutable; a change ships as v3.
- Sender is `self.signer`, not the caller (main.leo:65, 89). Leo pin is 4.0.0 syntax; Leo 4.4
  renamed this to `std::ctx::signer()` (docs/LETTERS.md:273-274).
- There is **no transition that consumes** a Letter/SentLetter/Page. Records are never spent,
  so they can never be deleted or archived on chain (see section 4).
- The program does not check the parcel, the lookup's meaning, or any relation between sender
  and recipient. Anyone can send any 34 fields to any address under any lookup. All
  authenticity is client-side (sender check, AEAD).
- Tests: `tests/test_hewn_letters_v2.leo`; README says 12 (4 pass, 8 must-fail)
  (pnw_mvp_v2/.../README.md:24-25). Not run by me.

### Sizes (code: `app/chain/letters.ts`)

- 31 bytes per field element, little-endian, always < 2^248 (letters.ts:50, 70-83).
- Parcel layout: 2-byte big-endian length, the envelope, zero padding to the full array
  (letters.ts:70-83). Unpack rejects out-of-range fields, an over-long length, non-zero
  padding (letters.ts:86-100).
- `LETTER_BYTES` = 34*31 - 2 = **1,052 bytes of envelope** (letters.ts:54); minus 29 bytes
  envelope overhead = 1,023 bytes of (possibly deflated) payload.
- `PAGE_BYTES` = 256*31 - 2 = **7,934 bytes of envelope** (letters.ts:55); 7,905 payload.
- Docs quote the raw array sizes 1,054 / 7,936 (LETTERS.md:71, 88); the usable size is 2 less.
- The app picks `send` vs `send_page` by envelope length; over `PAGE_BYTES` throws "too long
  to send" (letters.ts:113-125). `send_many` only takes letter size (letters.ts:137).
- `send_many` with fewer than 8 recipients pads with the sender's own address; more than 8
  takes several calls, one wallet approval each (letters.ts:132-146).
- `@pnw/mailbox`'s `MAX_PAYLOAD_BYTES` = 256 KB (packages/mailbox/src/envelope.ts:46) is a
  leftover of the retired server mailbox; the effective cap on chain is `PAGE_BYTES`.
- App-level text caps: `MAX_TEXT_CHARS` 4,000, notes 2,000, resume 15,000, sealed inner 12,000
  (app/books/thread.ts:226-242). Payloads are deflate-raw compressed when smaller, first byte
  0x01 marks deflated (app/chain/compress.ts:10-35). LETTERS.md:148 still says "about 900
  characters" per letter; in code a longer message simply spills to a Page.

### Fees and deployment

- Deployed on **testnet** 2026-10-18, tx `at177xpwtt9kdlffahrrnzdwv335g9lys63auye7zw3gtju09ghxu8q9jlauk`,
  21.612 credits (README.md:27-29; LETTERS.md:9-12). Program address
  `aleo1t4tqmjffm6cxturwhjajlyuzgf3x68as26jwn0p0ztmx64uvvyxq73n6lr` (packages/config/src/programs.ts:100).
- Execution cost (Leo's cost summary at deploy, not independently measured by me):
  `send` 0.006578, `send_page` 0.086886, `send_many` 0.056052 credits (README.md:28-29).
  No finalize, so storage-only fee; quadratic above 5,000 bytes of transaction, which is why
  a Page costs ~13x a Letter (LETTERS.md:139-152).
- Measured once on a phone with Shield: 13.6-73.7 s tap-to-accepted per letter; Shield's
  sponsor paid the fee (LETTERS.md:23-26).
- `hewn_letters_v1.aleo` (2026-10-16) is still read, never written
  (packages/config/src/programs.ts:36-41; letters.ts:42).

### Glossary

- **lookup**: 32 bytes as two `u128` (high, low) (letters.ts:103-110). An opaque slot address
  the app computes; for conversations `BLAKE3("PNW::MAILBOX::LOOKUP::v1" || 0x00 || key ||
  kind || u32be(seq))` (envelope.ts:148-166). Private record field: only the record owner
  (or a holder of their view key) sees it.
- **slot**: (key, kind, seq). Each side writes its own kind (`thread_b`/`thread_w`, `cl_b`/`cl_c`,
  `cw_a`/`cw_b`) with its own sequence counter, so the two never collide
  (app/chain/thread.ts:2-8, 34; clients.ts:31; coworkers.ts:23).
- **stream**: the slots under one key. A hired pair has the agreement-key stream plus one
  stream per handshake pair key (app/books/key_ring.ts:20-22).
- **parcel**: the 34-field padded envelope. **page**: the 256-field one (and the `Page` record).
- **kind**: 1-32 chars `[a-z0-9_]`, bound into both the AES key and the lookup
  (envelope.ts:55, 130-145).

---

## 2. Cryptography

### 2.1 Envelope (packages/mailbox/src/envelope.ts) - BUILT, in use

```
key(kind)         = HKDF-SHA256(ikm = parties_key(32), salt = "PNW::MAILBOX::v1", info = kind) -> AES-256-GCM
lookup(kind, seq) = BLAKE3("PNW::MAILBOX::LOOKUP::v1" || 0x00 || parties_key || kind || u32be(seq)) -> 64 hex
envelope          = 0x01 || iv(12 random) || AES-GCM(payload, aad = utf8(lookup hex))
```
- Header and constants: envelope.ts:5-27, 42-56. `deriveMailboxKey` envelope.ts:130-145
  (non-extractable CryptoKey). `lookupId` envelope.ts:172. `sealAt`/`openAt` envelope.ts:184-221
  (AAD at :192). Overhead 29 bytes (:44).
- Kind is in the key, seq is in the AAD (via lookup), so an envelope cannot be replayed in
  another slot or as another kind; failure = `TAMPERED` (envelope.ts:218-220).
- No ratchet, no per-message key: one static AES key per (pair key, kind). Random 96-bit IVs.
- Receipts (`receiptLookup`, `sealReceipt`, domain `PNW::MAILBOX::RECEIPT::v1`,
  envelope.ts:252-287) exist but are NOT sent on chain: `letterReader` has no `put`
  (letters.ts:346-355), and thread code only sends a receipt if `client.put` exists
  (app/chain/thread.ts:242).
- WebCrypto for HKDF/AES; BLAKE3 from `@noble/hashes`.

### 2.2 How a pair key is established (four mechanisms in code)

**(a) Business <-> hired worker, first lock: random key in the agreement record.** 32 random
bytes drawn by the business's app (app/chain/offer.ts:78), carried as private `parties_key` in
the `employer_agreement_v4` record (offer.ts:69, 184, 438). Weakness the docs state plainly:
anyone with either side's view key can open the agreement record, take the key, and read the
letters (docs/TWIN_CURVE_CONVERSATIONS.md:19-23).

**(b) Business <-> hired worker, upgrade: v1 P-256 handshake riding on messages** - BUILT, in use.
- `app/chain/key_ring.ts:44-60`:
  `key = HKDF-SHA256(ECDH_P256(mine, theirs), salt = agreement parties key (32 bytes),
  info = "PNW::PAIR::v1" || lowerPub(65) || higherPub(65))` -> 32 bytes. Symmetric (sorted halves).
- Each side makes a fresh P-256 pair (`newHalf`, key_ring.ts:24-29); the private JWK lives in
  the vault inside the thread's `ring`. The public half rides as `half: { publicKey, answers? }`
  on the next ordinary message (app/books/thread.ts:152; app/books/key_ring.ts:36, 197-212).
  No extra letter or approval.
- The answer message is double-sealed: outer under the old key carries only id, time and the
  half; the body is `{type:"sealed", inner}` sealed under the new pair key, bound to the same
  kind/seq (app/chain/thread.ts:108-120, 126-144).
- After answering, a side writes on the new pair's stream (`ring.out`), slots from 0
  (app/books/key_ring.ts:217-229, 232-258). Reader reads the agreement stream and every
  established pair's stream, and picks up a newly opened stream in the same pass
  (app/chain/thread.ts:188-190, 248-249).
- Halves are checked to be on-curve before being kept (app/books/key_point.ts;
  app/books/key_ring.ts:109-117). Up to 32 pairs per ring (key_ring.ts:74). Recovery paths:
  "again" pair when the other side lost its keys (key_ring.ts:245-252).
- Only enabled where the caller passes `twin: true` (hired pairs) (app/chain/MessagesCheck.tsx:48;
  app/chain/thread.ts:211-217); elsewhere a `half` on a message is deleted (thread.ts:211).
- `employer_agreement_v5` (halves in the agreement records, `seedPair`,
  app/books/key_ring.ts:276-290) is coded but "staged": config still points at v4
  (packages/config/src/programs.ts:12-16). Whether v5 is deployed/live: NOT verified.

**(c) Hello between two strangers with registered names (business <-> customer)** - BUILT.
This is the closest analogue to marketplace buyer <-> seller.
- Hello lookup: `SHA-256(utf8("PNW::HELLO::v1\n" + recipientAddress + "\n" + n))`, n = 0..15,
  sender uses its first unused n (app/chain/clients.ts:38, 44-45, 80-86). (Doc shows `||`
  concatenation without the newlines, LETTERS.md:230-231; code is authoritative.) The lookup
  is computable by anyone who knows the recipient's address; that is fine because lookups are
  private record fields, but it means anyone can drop hellos on you.
- Parcel: **plain JSON, no envelope** `{v:1,type:"hello",side,name,nameHash,publicKey}`
  (app/books/connections.ts:27; clients.ts:47). Only lock is the record itself.
- Trust: a hello counts only if Shield reports the record's `sender` and the name registry
  says that address holds the right kind of name; the displayed name is the registry's, never
  the hello's claim (clients.ts:64-77, 94-105).
- Key once both hellos are in: `pairKey(mine, theirs, "PNW::CLIENT::v1")` =
  `HKDF-SHA256(ECDH_P256, salt = utf8("PNW::CLIENT::v1"), info = lowerPub || higherPub)`
  (clients.ts:108-111; coworkers.ts:53-63). Never travels; a view key that reads both hellos
  cannot compute it. Conversation kinds `cl_b` / `cl_c` (clients.ts:31).
- No forward secrecy and no rotation: one static ECDH per connection; a new hello with a new
  key restarts the conversation (LETTERS.md:245-246).

**(d) Other ECDH variants** - BUILT.
- Coworkers: same `pairKey` with salt `PNW::COWORKER::v1`, long-lived identity key per
  business, public keys distributed by the employer in a `directory` message; 30-digit safety
  code `SHA-256("PNW::SAFETY::v1" || lo || hi)` (coworkers.ts:4-16, 53-78).
- Job application (one-shot, one message establishes the key): business publishes a hiring
  P-256 public key in the public posting; applicant makes a one-time key;
  `HKDF-SHA256(ECDH, salt "PNW::APPLICATION::v1", info = postingId || oneTimePub || hiringPub)`;
  parcel = one-time public key (65 bytes, clear inside the record) || sealed application;
  lookup `SHA-256("PNW::APPLICATION::v1" || postingId)` shared by all applicants, read with
  `LetterBox.getAll` (app/chain/applications.ts:1-27, 35-39, 68-71, 82-125). This is the
  pattern for "contact a public listing without a prior hello round trip".
- Channels/announcements: random channel key delivered inside each member's own thread, posts
  sealed under it with kind `ann_<epoch>`, fanned out by `send_many` (app/chain/channels.ts:1-14).
- Reports to Hewn: no envelope, marker `HEWN-REPORT-1`, lookup `SHA-256("PNW::REPORT::v1" || id)`
  (app/chain/report.ts:6-8, 26-35).

### 2.3 Pair key v2: P-256 + ML-KEM-1024 + optional out-of-band secret - CODE EXISTS, NOT WIRED

- `packages/pair-keys/README.md:5-7`: "nothing in the app calls it yet, and every pair made so
  far stays version 1". Confirmed: the only reference from the app is a fixture read in
  `app/chain/key_ring.test.ts:385-388`; `apps/business/package.json` does not depend on
  `@pnw/pair-keys` or `@pnw/hqc`.
- Design (packages/pair-keys/src/pair_key.ts:1-54): initiator `PendingPairV2` = P-256 key +
  ML-KEM-1024 keypair from a 64-byte seed; responder makes a fresh P-256 key, encapsulates,
  returns point + ciphertext. Two messages, asymmetric (unlike v1).
- Combiner (pair_key.ts:137-148):
  `ikm = 0x01||len||ecdh(32) || 0x02||len||mlkem_ss(32) [|| 0xff||len||oob(32-64)]`,
  `info = "PNW::PAIR::v2" || 0x02 || flags(bit0 = oob used) || len||half || len||answer`,
  `key = HKDF-SHA256(salt = agreement parties key, ikm, info, 32)`. len = u16 BE.
- Single-use pending key, zeroed after one `complete` (pair_key.ts:255-281).
- Wire format (format.ts:1-25, 36-48, 58): `0x02 | kind(0x01 half / 0x02 answer) | count |
  (alg | len u16 | bytes)*`. Alg ids: 0x01 P-256 (65), 0x02 ML-KEM-1024 (1,568 ek or ct),
  0x03 HQC reserved, 0x04 ML-DSA-65 reserved, 0x05 HQC FIPS 207 reserved; reserved ids are
  refused. v1 half = bare 65-byte point starting 0x04 (`versionOf`, format.ts:83-87).
- Out-of-band secret (out_of_band.ts:1-28, 34-39, 47-52): 32-64 bytes; a new one is 32 random
  bytes rendered as 26 BIP-39-list words or `PNW-OOB1:` + 58 Crockford base32 chars, with an
  8-bit SHA-256 check (`PNW::OOB::v1`) and 2 Reed-Solomon symbols over GF(2^11). Depends on
  `@pnw/vault/passphrase-words`. No UI exists for it.
- `packages/hqc/src/index.ts`: HQC-5 reference v5.1.0 compiled to WASM (keygen/encapsulate/
  decapsulate; pk 7,237 B, ct 14,421 B). "Nothing in the app calls this yet"
  (packages/hqc/README.md:9-12). Not referenced by pair-keys either (id 0x03 is refused).
- Important constraint (my inference, not stated in the repo): the v2 salt is "the agreement's
  parties key", so v2 as written assumes a pre-shared 32-byte secret; a stranger-to-stranger
  flow (hello) would need a different salt convention. Also a v2 half is ~1.64 KB binary
  (3.3 KB as hex in JSON), which does not fit a 1,052-byte Letter: it would need a `Page`
  (0.087 credits) or a new program.
- The governing plan is `docs/NATIVE_HARDENING.md` (front matter `status: design`), section 7.
- docs/TWIN_CURVE_CONVERSATIONS.md:71-73 still says a post-quantum layer "could be added once
  browsers offer one" - predates the package.

### 2.4 Who learns what

Chain observer (no keys):
- That `hewn_letters_v2.aleo/send|send_page|send_many` ran, in which block; the number and
  fixed sizes of output records; the fee transition. Function name distinguishes
  letter / page / fan-out. Message length is hidden by padding within each class.
- With a **public fee**, the fee payer's address, hence a per-address count and timing of
  letters. The app's executor defaults to `privateFee: false` unless the device's fee switch
  or a per-send choice says private (app/chain/work/execute.ts:4-8, 58; app/chain/shield.ts:36-45).
  In the one measured run Shield's sponsor paid, so the fee named Provable's account
  (LETTERS.md:23-26). Whether sponsorship is dependable: unverified (LETTERS.md:280-282).
- Never the recipient (record owners are encrypted), the lookup, or the parcel.
- `send_many`: cannot tell how many of the 8 are real.

Holder of the recipient's (or sender's, for SentLetter) Aleo view key - includes Shield's
record-scanning service, which the docs describe as TEE-based (LETTERS.md:303):
- Every letter record: lookup, parcel ciphertext, sender address, block height.
- Hello contents in full (name, P-256 public key) since hellos have no inner envelope.
- Hired pair: the agreement record's `parties_key`, hence all letters before the handshake;
  after the handshake only the public halves (LETTERS.md:128; TWIN_CURVE:109-115).
- NOT the content of ECDH-keyed conversations (customer, coworker, applicant), nor post-handshake
  hired-pair messages, since private halves stay in the vault.

Someone who holds a pair key but not a view key: cannot find or read the records at all (owner
encryption). Someone who holds the key AND can send (e.g. any channel member): can forge a
letter into a slot, which is why readers require `record.sender === expected address`
(letters.ts:346-355; LETTERS.md:106-113). If Shield returns no sender for any letter under a
slot, the reader throws `SenderUnknown` rather than trusting it (letters.ts:331-336, 351).

Long-term: everything stays on chain forever; no forward secrecy in any mode; a leaked pair key
plus the recipient's view key opens the whole stream (LETTERS.md:266-272).

---

## 3. Finding and reading incoming letters without a server

### 3.1 Discovery is entirely through the wallet (Shield), not an explorer API

- `LetterBox.load()` calls `wallet.requestRecords(program, true)` once for each of
  `hewn_letters_v2.aleo` and `hewn_letters_v1.aleo` and gets **every** record the account owns
  in those programs, with plaintext (letters.ts:287-304, 42). There is no "since height"
  filter; every read returns everything (LETTERS.md:275-276).
- Each raw record is parsed by `@provablehq/veil-core` `parseRecord` plus decoders generated
  from the program ABI (`app/chain/generated/hewn_letters_v2.ts`, via `veil-codegen`),
  then range/count checked (letters.ts:182-205). Fields used from Shield: `recordName`,
  `recordPlaintext`, `blockHeight`/`block_height`, `transactionId`, `sender`.
- Result is indexed in memory: `received` (first per lookup), `all` (every record per lookup,
  sorted by height), `sent` (set of lookups with a SentLetter), `sentCopies` (letters.ts:287-307).
  Cached until `refresh()`; `hasSent` always refreshes (letters.ts:263-275).
- The app never holds a view key or decrypts records itself; Shield does. Wallet adapter:
  `@provablehq/aleo-wallet-adapter-shield` 1.5.0 / `-react` 1.5.0 / `-core` 1.3.0
  (packages/wallet/package.json), Shield only, `Network.TESTNET`,
  `DecryptPermission.OnChainHistory`, and the letters programs must be in the `programs` list
  given at connect or Shield refuses (packages/wallet/src/wallet-provider.tsx:22-74, 158-171).
  Phone browsers pair through `wss://relay.shield.app` and reads are answered only while the
  Shield app is foregrounded (wallet-provider.tsx:82, 113-128).
- How Shield itself discovers records (its scanning service) is outside these repos: NOT
  verified here.

### 3.2 Reading a conversation

`readThread` (app/chain/thread.ts:180-251): for each stream, starting at the stored `nextIn`,
compute `lookupId(key, otherSideKind, seq)`, ask the reader for it, stop at the first miss
(max 100 per pass); open, inflate, validate field-by-field (`validateMessage`), store in the
vault, advance `nextIn`. Undecodable slots are skipped and reported. Duplicate ids: first one
stands (app/books/thread.ts:621-640).

- `letterReader(letters, from)` returns only a record whose `sender === from`
  (letters.ts:346-355).
- Sending: `postToThread` seals at `nextOut`; if this account already has a SentLetter under
  that lookup (another device, earlier try) `LetterBox.put` throws CONFLICT and the thread
  steps to the next slot, up to 8 (app/chain/thread.ts:39, 71-99; letters.ts:239-246). Then
  `executeAndWait` asks Shield to prove/sign/broadcast and polls `transactionStatus` every 4 s
  for up to 5 min (app/chain/work/execute.ts:51-79). One Shield approval per letter.
- Gapped streams (fan-out posts some readers don't get): read 256 ahead, 8 back
  (app/chain/events.ts:58-59; LETTERS.md:219-222). Paystub/timesheet slots: look-ahead 4
  (app/chain/key_ring.ts:111).
- Hellos: probe n = 0..15 until an empty place (clients.ts:64-77).
- **No push and no polling loop.** A check runs once when a screen mounts and Shield has
  settled (app/chain/MessagesCheck.tsx:36-43; app/chain/letter_reader.ts:17-51), or on a
  user action that calls `letters.refresh()`.

### 3.3 Explorer API usage (public data only, not letters)

- `ENV.ALEO_ENDPOINT` default `https://api.explorer.provable.com/v2/testnet`
  (packages/config/src/env.ts:9-11; CSP origin in app/security/headers.ts:22).
- Used for name-registry mapping reads:
  `GET {endpoint}/program/{pnw_name_registry_v2.aleo}/mapping/{name_owner|name_kind|worker_primary_name_of|employer_primary_name_of|employer_suffix_code}/{key}`
  and `.../pnw_name_registrar_v5.aleo/mapping/name_plaintext/{hash}field`
  (packages/records/src/registry/name_registry.ts:167, 211, 243, 273, 308;
  app/chain/directory.ts:61-73), plus program edition checks before signing
  (app/chain/shield.ts:40-42).
- Letters are never fetched from the explorer.

### 3.4 Local storage of history

- One IndexedDB database `pnw_ledger` (version 3), object stores `vaults` (keyPath `id`),
  `attachments`, `session` (packages/vault/src/store.ts:125-159). Only ciphertext is stored.
- A vault is **one sealed JSON blob per account** (`VaultRecord.payload`), AES-256-GCM under a
  random data key, itself wrapped by PBKDF2-SHA256 (600,000 rounds, 16-byte salt) of the
  passphrase; optional recovery-code slot via HKDF; AAD binds vault id and role
  (packages/vault/src/vault.ts:1-31, 36-69, 127-135).
- Messages live inside that blob, not in per-message rows:
  - Business side: `Company.mailbox: Mailbox { threads: Record<partiesKeyHex, BusinessThread>,
    channels, hours, nextHours, ... }` (app/books/mailbox.ts:50-62); customers under
    `Company.clients: Record<address, Connection>` with `mine` (private JWK), `theirs`,
    `thread`, `past`, `retired` (app/books/connections.ts:29-57; app/books/company.ts:54).
  - Person side: `Work.threads: Record<partiesKeyHex, Thread>`, `Work.coworkers:
    Record<publicKeyHex, CoworkerThread>`, `Work.applications` (app/books/work.ts:149-159).
  - `Thread = { items: ThreadItem[], nextIn, nextOut, ring?: KeyRing }`; `ThreadItem =
    ThreadMessage & { mine, seq, receivedAt?, read?, reported?, via? }`
    (app/books/thread.ts:152-174). `KeyRing = { pairs: Pair[], out?, toAnswer?, refresh?,
    backups? }` with each `Pair.mine.privateKey` a P-256 JWK
    (app/books/key_ring.ts:33-71).
  - Note the thread map is keyed by the **parties key hex itself**.
- Every message send/receive rewrites the whole vault blob (`updateCompany`,
  MessagesCheck.tsx:62-66).
- Cross-device/restore: own messages can be recovered from `SentLetter` copies
  (`LetterBox.getSent`, letters.ts:259-261); Pages have no sender copy. Conversation backup =
  a letter to yourself, kind `conv_backup`, sealed under
  `PBKDF2-SHA256(passphrase secret, salt = SHA-256("PNW::BACKUP::v1\n" + account), 600k)`,
  containing the parties key and covered pair keys; requires both sides' `backup_request` /
  `backup_answer` (app/chain/conversation_backup.ts:1-48; app/books/account.ts:136-142;
  docs/TWIN_CURVE_CONVERSATIONS.md:75-107).

---

## 4. Retention and deletion

- **On chain: none.** Records cannot be unsent, deleted or spent; `LetterBox.drop` is a no-op
  (letters.ts:270; letterReader.drop :354). The program has no consuming transition. An
  `archive` call is only an idea (LETTERS.md:275-276).
- `packages/mailbox/src/retention.ts` (keep-until days, `MAX_KEEP_DAYS` 60, `MESSAGE_KEEP_DAYS`
  30, daily sweep) belongs to the **retired** IPFS/Pinata mailbox. `keepUntil` is still passed
  by some callers (app/chain/offer.ts:66, 434-454) but `LetterBox.put` ignores it
  (letters.ts:239-246). LETTERS.md:165-166 lists keep-until dates and the sweep as "what goes away".
- `packages/mailbox/src/client.ts` (`MailboxClient`, `/api/mailbox`) is dead code: never
  instantiated anywhere in apps or packages; the server route was deleted 2026-10-22
  (archive/README.md, `mailbox-api/` row; LETTERS.md:20-21).
- Mitigation that the docs call "decided" - a new random key at least every 24 hours
  (LETTERS.md:266-272) - is **not implemented** (no rotation code found); TWIN_CURVE:141 says
  "Rotation by a fresh handshake: skipped". The only key refresh is after an agreed backup.
- Local deletion: the vault blob is under the user's control (remove vault / logout). I found
  no per-message delete or expiry in the thread model (not exhaustively searched in UI code).
- Local growth: thread items accumulate in the single vault blob; `requestRecords` returns all
  letters ever received on every check.

---

## 5. Built vs designed-only

Built and used by the app:
- `hewn_letters_v2.aleo` on testnet (send, send_page, send_many); v1 read-only.
- Envelope/lookup scheme (`@pnw/mailbox` envelope.ts), parcel codec, `LetterBox`,
  `ManyLetterBox`, `letterReader` with sender check.
- Thread engine (`postToThread`/`readThread`), typed message bodies with strict validation.
- Key establishment: random agreement key; v1 P-256 handshake with key ring and sealed
  answers; hello + ECDH for business/customer; coworker ECDH with safety code; one-shot
  application ECDH; channel keys with send_many fan-out; shared events; reports.
- Agreed conversation backups and restore.
- Local encrypted vault in IndexedDB.

Built but not wired / dormant:
- `@pnw/pair-keys` (P-256 + ML-KEM-1024 + out-of-band secret): library and tests only.
- `@pnw/hqc` (HQC-5 WASM): library only; format id reserved and refused.
- `employer_agreement_v5` halves-in-records path: coded and "staged"; live status unverified.
- Envelope receipts and retention helpers; `MailboxClient` (dead).

Designed / stated only:
- 24-hour key rotation; `archive` (spend old letters); public-parcel + pointer-record fan-out;
  ML-DSA signature on halves; agreed backups for coworker chats; second lock on reports
  (LETTERS.md:262-272, 275-276; TWIN_CURVE:138-142; pair-keys README).
- Mainnet deployment: everything is testnet (`PROGRAMS.network = "testnet"`,
  packages/config/src/programs.ts:7).

Stale statements found (code wins):
- app/chain/thread.ts:10-12 "coworkers still go through the mailbox" - coworker chat needs the
  peer's Aleo address and uses letters (app/chain/work/CoworkerChat.tsx:39, 63, 80).
- app/chain/mailbox_scan.ts:1-3 and letter_reader.ts:7-8 mention falling back to "the old
  mailbox"; there is no client for it any more.
- envelope.ts:5-8 says the parties key is always the agreement's random key; today it is also
  an ECDH-derived key.
- LETTERS.md title and code block show v1 without the zero-address/zero-lookup asserts and
  without send_many; LETTERS.md:160 names only v1 in `requestRecords`.
- LETTERS.md:230-231 hello lookup formula omits the newline separators used in clients.ts:45.

---

## 6. Hard dependencies a standalone app (Kalux) must bring or replace

1. **Shield wallet + adapter** (`@pnw/wallet`: wallet-provider, wallet-executor, fee-mode;
   `@provablehq/aleo-wallet-adapter-*`). Required for: `requestRecords` with plaintext and
   `sender`, `executeTransaction`, `transactionStatus`. Kalux's origin must list the letters
   program in its `programs` grant. The sender-ciphertext `sender` field is load-bearing for
   authenticity; other wallets may not expose it (untested here).
2. **The letters program id.** Reusing `hewn_letters_v2.aleo` is technically possible (it is
   permissionless and stateless), but Kalux letters would then appear in Hewn's
   `requestRecords` results and vice versa. Lookups differ by key/domain so they would be
   ignored, and hello lookups use the `PNW::HELLO::v1` domain, so Kalux should use its own
   domain strings at minimum, or deploy its own copy (about 21.6 testnet credits).
3. **`@pnw/config`** (`PROGRAMS`, `ENV.ALEO_ENDPOINT`, program addresses, edition pins) -
   letters.ts:32, directory.ts:14-15, shield.ts edition check.
4. **`@pnw/mailbox`** envelope.ts (seal/open/lookupId/partiesKeyFromHex/MailboxError). Pure,
   depends only on `@noble/hashes` + WebCrypto. client.ts and retention.ts can be dropped.
5. **Veil** (`@provablehq/veil-core` 0.15.0 `parseRecord`, `veil-codegen`-generated
   `app/chain/generated/hewn_letters_v2.ts`) for record parsing.
6. **Name registry** (`pnw_name_registry_v2.aleo`, `pnw_name_registrar_v5.aleo`,
   `@pnw/records/registry/name_registry`, `app/chain/directory.ts`) - the hello flow's whole
   trust model is "sender address holds a registered name of the right kind", and it is also
   how a counterparty's address is found from a human name. Kalux needs this registry or its
   own identity/listing source (the job-application pattern shows the alternative: a public
   key published in a public on-chain listing).
7. **Vault** (`@pnw/vault`: PBKDF2/AES-GCM envelope encryption, IndexedDB store `pnw_ledger`)
   plus the app-level books provider (`useOpenBooks`, `updateCompany`) that the chain screens
   call to persist threads; `books/lock_signal.ts` (clears the in-memory pair-key cache on
   lock, key_ring.ts:36-41); `books/account.ts` for the backup key. `@pnw/pair-keys` also
   imports the vault's word list.
8. **Thread model** `app/books/thread.ts` is not standalone: it imports `@pnw/ledger`, offer
   letters, schedules, hours, bills, service terms, events, reports (thread.ts:20-31). The
   `ThreadBody` union and `Side = "business" | "worker"` are Hewn-domain; Kalux needs its own
   message union and can keep the generic parts (`Thread`, `ThreadItem`, `addToThread`,
   `validateThread`, key ring).
9. **Agreement program coupling** only for mode (a)/(b): the v1 handshake and pair-keys v2 use
   the agreement `parties_key` as HKDF salt. The hello/`pairKey` path (c) has no such coupling
   and is the natural base for Kalux.
10. Small app modules: `chain/compress.ts` (CompressionStream), `chain/work/execute.ts`,
    `chain/shield.ts` + `shield_route.ts` + `editions.ts`, `chain/letter_reader.ts`,
    `books/key_point.ts`, `books/key_ring.ts`, `chain/key_ring.ts`, `chain/check_each.ts`,
    `@pnw/brand` (app name/icon shown in Shield, reports account).

## Not verified

- Nothing was executed: no Leo tests, no vitest, no chain queries. Fees, deploy tx ids and
  timings are as recorded in README/docs.
- Whether `hewn_letters_v2.aleo` is still live on testnet today, and whether
  `employer_agreement_v5` has been deployed/flipped.
- How Shield scans for records and whether it reliably returns `sender` on all routes.
- Whether Shield sponsors fees for dApp calls in general.
- `docs/NATIVE_HARDENING.md` section 7 lives on another branch per the pair-keys README; I read
  only its front matter on main.
- UI components (Conversation.tsx, clients/*.tsx) were sampled, not read in full; per-message
  local deletion was not exhaustively ruled out.
