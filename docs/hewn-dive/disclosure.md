# Hewn: selective disclosure / ZK mechanisms as of the cloned repos (read 2026-12-03)

Paths: H = /home/user/pnwbnw/hewn, P = /home/user/pnwbnw/pnw_mvp_v2. Leo sources are at
`<program>.aleo/src/main.leo` (not `main.leo` directly in the folder).

## 0. The one-paragraph truth

Nothing built in Hewn today is a zero-knowledge *predicate* proof (">= X", "over 18", "member of set").
Every built mechanism is one of: (a) an Aleo private record whose only public trace is a salted
commitment + status/height in a mapping, (b) a hash/Merkle commitment anchored on chain and later
*opened* by handing over the preimage (salts + data), or (c) a deliberately public mapping (cards,
names, job posts). The predicate-style proofs (income threshold, payroll aggregate, zPass age) are
design-only. There are no nullifiers anywhere (grep for "nullifier" over H/docs and P/src: no hits).
Aleo's own record serial numbers give one-use semantics implicitly (a record is spent when used).

| Mechanism | Status |
|---|---|
| hewn_credentials_v1 (employer-issued credential, commitment + status) | BUILT, deployed testnet 2026-10-25, app issue/accept UI exists. Third-party presentation flow: NOT built |
| hewn_cards_v1 (public "time on Hewn" card) + /card page | BUILT |
| Period root + anchor (payroll_audit_log) + period proof file + /verify page | BUILT (whole-period scope only) |
| One-paycheck / worker's-year audit packs, payment view keys, worker's own proof | DESIGNED, not built |
| audit_nft.aleo (dual-consent audit authorization) | Contract deployed (@noupgrade); NO app code calls it; portal that drove it was deleted |
| credential_nft_v3 (live in manifest) / v4 (deployed, staged) | Legacy PNW; Hewn app does not use them |
| paystub_receipts.aleo | Legacy; payroll no longer mints receipts |
| Proof of income (hewn_paystubs_v1, income letter, QR verify) | DESIGN only, no Leo, open questions |
| ZK aggregate claims with min group size | DESIGN only (INV-04 "not yet") |
| zPass | REPORT only; nothing built |
| Review tickets, business directory, service agreements | DESIGN only (docs/CUSTOMERS.md) |

## 1. Credentials: hewn_credentials_v1.aleo (BUILT)

Source: P/src/layer1/hewn_credentials_v1.aleo/src/main.leo. App: H/apps/business/src/chain/credentials.ts,
books/credential.ts, chain/IssueCredential.tsx (business, from payroll/page.tsx:52,465),
chain/work/Credentials.tsx (worker, from app/work/profile/page.tsx:23).

- Issuer model: ONLY the employer of an employer_agreement_v5 agreement with the subject. `issue`
  calls `employer_agreement_v5.aleo::assert_pair_agreed(parties_key, self.signer, subject)`
  (main.leo:103-114); status active, paused or ended qualifies, so a past employer can still vouch
  (main.leo:17-27; v5 main.leo:643-649). No open issuer registry, no third-party issuers, no
  self-issue (v5 refuses offers to yourself).
- Record `Credential` (main.leo:86-95): owner, role (1 issuer / 2 subject), kind (1 employment,
  2 skills, 3 clearance, 4 custom; :52-55), issuer address, subject address, scope [u128;2]
  (hash of the document), nonce [u128;2] (random, nonzero), commitment field. Two copies minted,
  one per party (:116-136).
- Commitment = BHP1024::hash_to_field(CommitInput{kind, issuer, subject, scope, nonce}) (:61-77).
- Public state: `credential_status[commitment]: u8` (0 none,1 offered,2 active,3 revoked,4 declined)
  and `credential_anchor[commitment]: u32` issue block (:97-98, :140-143). Plus the pair tag as a
  public finalize input of the agreement check (pseudonym: BHP1024 over parties_key+both addresses,
  v5 main.leo:127-133). No names, accounts, counters.
- Lifecycle: issue -> OFFERED; subject `accept` with own copy -> ACTIVE (:151-159); subject
  `decline` -> DECLINED (:165-173); issuer `revoke` with own copy, from offered or active -> REVOKED
  (:179-187). Role byte gates each move. `assert_active(commitment)` for other programs (:193-198):
  "The commitment is a pseudonym; whoever passes it chose to show it."
- Expiry: NONE on chain. The off-chain document has `from` and optional `to` dates
  (books/credential.ts:43-53) but nothing enforces them. Revocation: issuer only, irreversible.
- The document (what it says): `{version:1, kind, title<=120, from, to?, details<=2000}`;
  canonical JSON with fixed key order, absent = null (books/credential.ts:87-89). scope =
  BLAKE3("PNW::DOC" ‖ TLV(obj 0x6005, field 0x01 = canonical JSON)) (chain/credentials.ts:51-57).
  The document travels issuer -> subject as a sealed letter under the agreement's parties key,
  slot `cred_<first 24 hex of scope>` (chain/credentials.ts:174-205); the receiver checks
  scopeHash(doc) == record.scope.
- Presentation to a third party: NOT BUILT. The worker UI only has Accept/Decline (grep of
  work/Credentials.tsx for share/present/prove/verify: only "Accept"). Credentials draw as
  "landmarks" on the worker's private land; "Private view only: the public card draws none"
  (books/credential.ts:148-156; docs/HEWN_ART.md:242-246: "When someone needs to prove something
  (a job, a licence, an income), they share a proof of that one fact, not a card").
  What the contract makes possible with no new Leo: holder hands a verifier
  (kind, issuer addr, subject addr, scope, nonce) + the document; verifier recomputes the BHP1024
  commitment and reads `credential_status`/`credential_anchor` from any explorer
  (read helpers exist: chain/credentials.ts:142-167). That is all-or-nothing opening: it reveals
  both Aleo addresses and the whole document; no field-level disclosure; no binding of presenter to
  subject (anyone holding the opening can replay it); needs BHP1024 in the browser (Aleo wasm).
  A ZK presentation would need a new program consuming the subject's copy and calling assert_active.
- Tests: 28 Leo tests, 20 refusals (docs/HEWN_ART.md:313-316).
- Unverified: docs/PROOF_OF_INCOME.md:107-111 (2026-10-30) says `issue` passed from a script but
  "hasn't been tried in Shield yet" (cross-program call is a known Shield prover risk). I found no
  later note either way.

### Legacy: credential_nft_v3/v4 (layer2)
P/src/layer2/credential_nft_v4.aleo/src/main.leo. Task named v4; note the LIVE manifest entry is v3
(P/config/testnet.manifest.json layer2.credential_nft; H/packages/config/src/programs.ts:32); v4 is
"deployed 2026-04-12 and staged" (v4 README). The Hewn app does not call either (references only in
packages/config, packages/records/agreement_reader.ts:187-200, wallet-provider program list).
- Record CredentialNFT (:80-106): credential_id, subject_hash, issuer_hash (BLAKE3 of names),
  scope_hash, doc_hash, root, schema_v, policy_v, issuer_addr, worker_addr, owner; two copies.
- Mint checks (:149-171): license verified (v4 only), caller owns employer name, worker_addr owns
  worker name, employer_agreement_v4::assert_employer_authorized (ACTIVE only).
- Public: anchor height, status, revoked height, `credential_issuer[credential_id] => address`
  (:111-115) i.e. issuer ADDRESS is public, plus scope_anchor_height. Revoke by issuer (public,
  :232-248) or by record owner (:256-267; note the worker copy's owner can also revoke). burn_view
  lets worker drop their copy (:276-279). @admin upgradable (:300).
- Why Hewn replaced it: depends on agreement v4, and "both names' hashes and both accounts as public
  finalize inputs ... the pair would show" (docs/HEWN_ART.md:294-297).
- packages/wallet/src/credential-signer.ts: legacy wallet signMessage challenge (domain-tagged,
  timestamped) for credential/audit/agreement consent; only referenced inside packages/wallet.

## 2. Cards: hewn_cards_v1.aleo (BUILT) - NOT a verification badge

P/src/layer1/hewn_cards_v1.aleo/src/main.leo; app chain/cards.ts, chain/public_card.ts,
books/card.ts, app/card/page.tsx.
- One public entry per registered name: `cards[name_hash] = {issued_at: u32 block, shown: bool}`
  (:39-44). Art is never stored; it is a deterministic drawing from the name + height (:5-10).
- issue_business_card(name_hash, suffix_code 1..40) always shown (:49-58); issue_worker_card
  (name_hash, shown) (:63-71); worker-only show_card/hide_card (:76-94). All gate on
  pnw_name_registry_v2::assert_employer_owner(name_hash, signer, code). No transfer; @noupgrade.
  Hiding cannot erase that it was issued (:16-19).
- /card?name=x (public, no account): reads registry owner+kind, cards mapping, block time
  (chain/public_card.ts:39-51). Hidden worker card and no card are indistinguishable to a visitor
  (:10-13).
- What it attests: "this name exists and has been on Hewn since block N". Nothing about the business
  being real. PROOF_OF_INCOME.md:241-244: "Nothing on chain can prove a business is real."
- name hash = BLAKE3("PNW::NAME" ‖ TLV(OBJ_NAME, name)) -> field
  (packages/records/src/registry/name_registry.ts:186-192); names are public.

Related: employer_license_registry.aleo (P/src/layer1/...): a hardcoded AUTHORITY sets
`is_verified[wallet] => bool` and `license_hash_of[wallet] => field` (both PUBLIC, keyed by address);
`assert_verified(wallet)`. @noupgrade. Hewn's free registration path bypasses it (v4 README:
"Hewn's free registration path doesn't require a licence"). PROOF_OF_INCOME.md:216-218 says what it
actually checks "has to be read before this is promised".

## 3. Audit / books: period root, anchor, period proof (BUILT), packs (partly)

Docs: H/docs/AUDIT_DESIGN.md, CLOSE_PERIOD.md. Code: H/packages/ledger/src/period_root.ts,
period_proof.ts, hash.ts; apps/business/src/chain/period_check.ts, VerifyProof.tsx, app/verify.
On chain: P/src/layer1/payroll_audit_log.aleo/src/main.leo.

- Who proves what to whom: a business proves to an accountant/auditor that a closed date range of
  its books is complete and unchanged since closing. Hidden from the chain: everything (one 32-byte
  root + block height; fee payer is public, AUDIT_DESIGN.md:89-94). NOT hidden from the verifier:
  the whole-period file contains every entry, wages and addresses paid (CLOSE_PERIOD.md:83-89).
  So this is integrity/completeness proof with full disclosure to the chosen auditor, not ZK.
- Entry hash: BLAKE3("PNW::GL::ENTRY::v1" ‖ 0x00 ‖ canonicalJSON(entry)); canonical = positional
  JSON array, layout version first, amounts as decimal strings, absent = null, includes prevHash
  (hash chain) and optional `source.doc` (paystub hash) (ledger/src/hash.ts:23-64).
- Period root (period_root.ts:6-27, 79-90, 101, 116-161, 177-187, 221-250):
  H(domain, ...fields) = BLAKE3(domain ‖ 0x00 ‖ per field: u32 BE length ‖ bytes)
  salt(x) = HMAC-SHA256(anchor_secret, x)
  entry_leaf = H("HEWN::LEAF::v1", salt(entry.hash), entry.hash)
  recipient_tag = H("HEWN::RECIPIENT::v1", salt(entry.hash), recipient)
  settle_leaf = H("HEWN::SETTLE::v1", salt(entry.hash ":" tx_id), entry.hash, tx_id, recipient_tag)
  node = H("HEWN::NODE::v1", l, r), odd layer repeats last; empty = H("HEWN::EMPTY::v1")
  business_tag = HMAC-SHA256(anchor_secret, "HEWN::BUSINESS::v1")
  root = H("HEWN::PERIOD::v1", business_tag, period_id "start..end", n, m, prev_root, chain_head,
           entries.root, settlements.root)
  n,m in the root defeat the duplicate-last-leaf ambiguity; prev_root chains closes; salts make
  leaves unguessable (wage space is brute-forceable) (AUDIT_DESIGN.md:70-82).
  Doc/code nit: doc writes salt(entry.hash ‖ tx_id) (AUDIT_DESIGN.md:53); code uses the string
  `${entryHash}:${txId}` (period_root.ts:112).
- Inclusion proofs exist in code: merkleProof / verifyMerkleProof (period_root.ts:192-210) so a
  single entry can be opened with one salt + path. But no export uses them yet.
- Anchor: payroll_audit_log::anchor_event(event_hash [u8;32]) writes
  audit_event_height[hash] = block.height, first-write-wins (main.leo:16-27); PERMISSIONLESS and
  records no caller. assert_event_anchored for other programs (:33-38). @noupgrade.
- Period proof file (period_proof.ts:51-68, 81-108): format "hewn-period-proof" v1 JSON: business
  name (not in root), range, root, prevRoot, businessTag, every entry + its salt, every settlement
  (txId, recipient) + two salts, account names, close history. Never the anchor secret. Export
  refuses if books no longer recompute to the closed root (:83-85).
- Verifier without a server: /verify (app/verify/page.tsx:13-22) reads the file locally;
  offline checks checkPeriodProof (period_proof.ts:162-215): each entry rehashes, dated in range,
  journal order, recompute root. Chain checks (chain/period_check.ts:72-109): root present in
  audit_event_height via explorer REST (:18-33), block time after range end, each payment tx id
  exists. Only the root and tx ids leave the device.
- Known gap, stated in code and doc: the page does NOT check who anchored
  (period_check.ts:68-69; CLOSE_PERIOD.md:96-99; page copy verify/page.tsx:18). Business name is
  "as the file says; not checked".
- Expiry/revocation: none. Reopen + re-close anchors a new root; old root stays; lock is permanent
  (CLOSE_PERIOD.md:111-117).
- NOT built (AUDIT_DESIGN.md:39, 182-190; CLOSE_PERIOD.md:102-104): one-paycheck pack (the
  "landlord" scope), worker's-year pack, payment (transition) view keys in packs, the worker's own
  proof, the period-status program, ZK "claim" packs with min group size.
- Transition view key (designed disclosure primitive, AUDIT_DESIGN.md:105-122): reveals exactly one
  transfer_private (recipient, amount) but also the payer's change record; the stablecoin also sends
  a compliance record to its issuer.
- Completeness limit: only a full account view key shows no off-book payments; Aleo view keys are
  not time-limited and reveal all history forever (AUDIT_DESIGN.md:155-163).
- Stale text: CLOSE_PERIOD.md:132 says anchor_secret/business_tag "not built yet" while
  period_root.ts implements them and the doc's status is "built".

## 4. Audit authorization: audit_nft.aleo (contract only)

P/src/layer2/audit_nft.aleo/src/main.leo. AUDIT_DESIGN.md:40 lists it as "live, unchanged" and :161
says a full view key is "for formal audits only, through audit_nft.aleo's dual consent".
- Intended flow (:21-31): auditor submits an AuditScopeRequest (data categories, period, duration);
  employer and worker each hash consent over (scope_hash + duration + expires_epoch) and anchor it
  in payroll_audit_log; "portal" anchors authorization_event_hash = BLAKE3(employer ‖ worker ‖
  request_id); mint_authorization_nft checks all three hashes are anchored (:135-141, 161-163) and
  mints a private AuditAuthorizationNFT to self.caller (the auditor) (:157).
- Record (:68-99): auth_id, request_id, scope_hash, employer_consent_hash, worker_consent_hash,
  authorization_event_hash, policy_hash, issued_epoch, expires_epoch, access_duration_epochs,
  schema_v, policy_v, owner.
- Public (:104-109): auth_anchor_height, auth_status (1 active, 2 revoked, 3 expired),
  auth_expires_epoch, auth_revoked_height, attestation_anchor_height, attestation_auth_id.
- Time limit: expires_epoch == issued_epoch + access_duration_epochs (:130);
  mark_authorization_expired is permissionless (:195-207); anchor_audit_attestation binds an
  auditor's attestation hash to an active auth (:212-231); assert_authorization_active (:243-253).
- Weaknesses to know before copying it:
  1. `current_epoch` is a caller-supplied argument everywhere, not derived from block.height, so
     expiry is not actually enforced by the chain.
  2. Consent is three opaque hashes in a permissionless anchor log; the contract cannot tell who
     anchored them or that they bind this scope. Dual consent is only as good as the off-chain
     hashing convention (the header calls this "Option A, portal-anchored"; Option B with consumed
     consent NFTs is a comment only, :33-59).
  3. Revocation is owner-only and the owner is the auditor (:179-190). Employer and worker cannot
     revoke on chain.
  4. Scope enforcement is off chain ("auditor reveals pre-image to portal to receive data", :75).
- No Hewn app code calls it (grep of apps/business/src: none; only the wallet-provider program
  list). The portal was deleted 2026-11-04 (headers in packages/commitments/src). "Accountants don't
  have access to the books yet" (CLOSE_PERIOD.md:127-128). So in practice today the grant is: the
  business exports a period-proof file and hands it to whomever; no scope, no time limit.

## 5. Legacy paystub_receipts.aleo

P/src/layer1/paystub_receipts.aleo/src/main.leo: private Worker/Employer receipt records with
plaintext gross/net/tax/fee, name hashes, agreement_id, epoch (:20-59); public
receipt_anchor_height[anchor] (:64); permissionless mint (no auth, :69-131); @admin (:210).
Current design: "no receipt mint, no per-payment anchor" (AUDIT_DESIGN.md:11-14). Not a base to
build on; hewn_paystubs_v1 is the planned replacement.

## 6. Proof of income (DESIGN ONLY) - docs/PROOF_OF_INCOME.md

Status "design ... Nothing is built" (:9-13). No hewn_paystubs_v1 folder exists in P/src/layer1.
- Holder (worker) proves to landlord/lender a threshold claim: "every month >= $X", ">= $X total",
  "YTD >= $X", "paid in each of last N months" (:139-147), gross or net, period, optional
  "prepared for" and expiry; always shows legal name, employer's registered name, proof date.
- Paystub record fields (:58-70): owner, issuer (private), name_commit = hash(legal name,
  name_salt), name_salt, period_start/end, pay_date, gross, net, hours, ytd_gross, ytd_net, kind,
  doc_hash, nonce.
- Issuer gating: `authorize` once per worker via assert_pair_agreed -> private "paystub right"
  record naming the worker; `issue` consumes and re-mints the right, no public write (:83-101).
  Reason: reading public state needs finalize, and a repeated pair tag would leak pay rhythm.
- `prove` (:152-160): checks ownership, distinct paystubs, name matches name_commit on each, period
  and threshold; re-mints paystubs; finalize checks none voided and stores a claim commitment
  (hash over everything the letter shows + random salt) with block height.
- On chain: pair tag once at authorize; `voided[paystub_commitment]`; claim commitment + height
  (:115-125). Limits: 16 inputs per transition -> ~15 paystubs; `summarize` rolls up to monthly
  summary records (:168-172).
- Verifier: QR -> hewnaccounting.com/verify#<claim fields + salt> (fragment never reaches a
  server); page recomputes the claim commitment, looks it up on chain, re-checks voids, shows
  expiry (:176-201). Binding to the person is the employer-vouched legal name compared against
  photo ID, not a verifier nonce (:203-206). Replay to several verifiers is accepted by design.
- Expiry: a date inside the committed letter, checked by the page (not chain). Revocation: employer
  voiding a paystub; no worker-side revoke of a letter.
- Stated limits (:241-266): only as good as the employer (self-employment fraud), lookalike verify
  sites, fishing by rising thresholds, fee payer public on mainnet, not bound to the USDCx transfer,
  view-key holders see record fields.
- Note: today's /verify handles period-proof FILES only; the income-letter verify is not there.
- 8 open questions (:284-299), including which claims ship in v1 and whether it is a paid feature.

## 7. Commitment / Merkle / encoding inventory

Two generations coexist:
1. Legacy "PNW::" (H/packages/commitments/src, lifted from the deleted portal):
   - domainHash(domain, data) = BLAKE3(utf8(domain) ‖ data), NO separator, NO length prefix
     (hash.ts:16-22). Tags: PNW::INPUTS, DOC, LEAF, CHUNK, NAME, MERKLE_NODE, ROSTER_LEAF (:6-14).
   - tlvEncode(objTag u16 BE, fields[{tag u16 BE, len u16 BE, value}]) (canonical_encoder.ts:5-33;
     comment says "Stub"); object tags 0x2001-0x2005, 0x3001-0x3002 (:36-42); credentials doc
     0x6005; signer challenges 0x7001-0x7003. Field length capped at 65535 by the u16.
   - buildMerkleTree: BLAKE3("PNW::MERKLE_NODE" ‖ l ‖ r), duplicates last on odd layers, throws on
     empty, no proof function (merkle.ts:13-40). Vulnerable to the duplicate-leaf ambiguity the
     audit doc describes.
   - Used today for name hashes and credential scope hashes.
2. Current "HEWN::...::v1" (packages/ledger/src/period_root.ts): length-prefixed, 0x00 after the
   domain, salted leaves via HMAC-SHA256, counts in root. Entry hash uses "PNW::GL::ENTRY::v1" with
   0x00 separator. This is the one to copy.
3. In-circuit: BHP1024::hash_to_field over a struct (credential commitment, pair tag). 32-byte
   values packed as two u128, high half first (v5 main.leo:41-44).
Public-state rules: INV-03 only hashes/commitments/heights in mappings; INV-23 no cumulative
counters; INV-04 aggregates only as proofs with min group size ("not yet"); INV-11 every write
signed in Shield; INV-22 new Leo flagged first and shipped with negative tests
(docs/INVARIANTS.md:31-34, 51, 67-68).

## 8. zPass (REPORT ONLY) - docs/ZPASS.md

- What: Aleo's issuer-signed credential pattern. Issuer signs (dob, nationality, expiry, issuer,
  holder address) with an Aleo key; holder turns it into a private ZPass record whose program
  verifies the signature and stores salted commitments per attribute; verifier gets a ZK proof of a
  statement, on or off chain (:14-29).
- State (:35-44): zpass-sdk 0.1.3, last published Feb 2025, on @provablehq/sdk 0.8, pre-Leo-4
  example programs; three on testnet with an empty issuance counter; none on mainnet; five
  production integrators, none in employment.
- Why Hewn can't use the SDK as is (:46-55): pasted private key signing (breaks INV-11), pre-Leo-4
  programs, a public issuance counter (INV-23), old deps. "The cryptography is the useful part, and
  it's small" (:57-59): carry the pattern in Hewn's own Leo.
- Fit (:63-81): not the I-9. Yes: "verified person" mark on the registry / job board, age (over
  18/16), sanctions screening, W-4 identity, customers proving adulthood.
- Missing piece: an issuer (:83-105). Hewn can't be one (no server, holds no documents). Paths:
  KYC vendor signing zPass; state mDL (ISO 18013-5) verified in-circuit; employer-as-issuer after
  the I-9.
- Recommendation (:107-120): talk to the zPass team; meanwhile design employer-as-issuer; first use
  "verified person" + "over 18"; new Leo with must-fail tests (forged signature, expired, revoked,
  someone else's record). "Nothing here is built."

## 9. Other adjacent primitives
- Sealed letters (hewn_letters_v2) under a pair's parties key: how documents (paystubs, credential
  docs, job applications, resumes) move privately between two parties (docs/JOB_BOARD.md table).
- hewn_jobs_v1: public postings gated on owning a business .hewn name; applications sealed.
  Note it has a `posting_count` mapping (main.leo:86).
- docs/CUSTOMERS.md (design, unchecked boxes :39-49): directory of businesses by field, sealed
  requests, service agreements, and "Each payment issues the customer a one-use review ticket,
  automatically, in the same transaction as the payment, so a business can't hold one back and
  nobody reviews without paying" (:80-81); reviews private until job end then public with average
  (:73-74); reviews only between parties with an agreement. Needs a Shield probe for a private
  cross-program call into USDCx first (:44-47). v5 header anticipates this: pair tag exists so "a
  later program (paystubs, reviews)" can prove an agreement privately (v5 main.leo:33-36).
- docs/LOCKED_SAVINGS.md: idea only; split-key escrow with commit-reveal + Schnorr proofs of
  knowledge at setup. Not a disclosure mechanism.
- docs/PREMIUM_TIER.md: nothing on disclosure except an opt-in team directory idea (:33-34); proof
  of income may become a paid feature (PROOF_OF_INCOME.md:298-299).

## 10. Mapping to a marketplace (Kalux)

| Need | Closest Hewn thing | Fit | Gap |
|---|---|---|---|
| Verified-business badge | hewn_cards_v1 (time on network), employer_license_registry (authority-set public flag) | Weak. Card proves tenure of a name only. License registry is a central authority flag keyed by address, bypassed today | No issuer for "business is real/licensed". Need an issuer registry + a credential whose subject is a business; decide public badge vs. provable-on-request |
| Proof of employment / work history | hewn_credentials_v1 kind=employment; PROOF_OF_INCOME "paid in each of last N months" preset | Good base. Issuance, two-party accept, revocation, public status by commitment are built | No presentation flow; opening reveals both addresses + whole doc; no holder binding; no expiry; issuer must be a v5 agreement employer (no schools, licensing boards, past employers off Hewn) |
| Income range | PROOF_OF_INCOME design | Direct, but 0% built | Whole hewn_paystubs_v1 program, prove UI, letter, verify page |
| Review tickets (one-use, real customers) | CUSTOMERS.md decision 9; pair tag / assert_pair_agreed pattern; Aleo records are one-use natively | Pattern is clear, nothing built | New program: ticket record minted on payment/agreement, consumed by `review`; needs unlinkability decision (ticket -> review -> payer), private call into USDCx unproven in Shield |
| License verification | KIND_CLEARANCE/CUSTOM credential; zPass-style issuer signature | Partial | Issuers other than an employer; signature-verification-in-circuit program; expiry + revocation list |
| Selective resume reveal | Credential doc hashed whole into `scope`; legacy record has an unused `root` field | Weak | Need per-field salted commitments or a salted Merkle tree over resume claims (period_root.ts has the exact hashing + merkleProof to reuse), one credential per claim, or in-circuit predicates |

Cross-cutting gaps:
1. No verifier-side tooling for anything but period-proof files; no QR/link presentation format.
2. No predicate proofs at all (range, set membership, age). All would be new Leo.
3. No holder binding / anti-replay (designs rely on legal name vs. photo ID).
4. No on-chain expiry anywhere that is actually enforced (audit_nft's is caller-supplied).
5. No open issuer model or issuer registry / trust list; no issuer signatures (everything keys off
   an on-chain agreement).
6. No nullifier scheme for unlinkable one-use actions beyond native record spending.
7. Grantor-side revocation of third-party access doesn't exist (audit_nft revoke is auditor-only).
8. Commitment checks that use BHP1024 need Aleo wasm in the verifier's browser; the BLAKE3 ones
   don't.
9. Fee payer is public on mainnet unless private fees work in Shield (PROOF_OF_INCOME.md:259-264).
10. Cross-program calls are a recurring Shield prover risk (PROOF_OF_INCOME.md:107-111;
    AUDIT_DESIGN.md:167-169).

## Could not verify
- Whether anything here works in Shield on testnet (static read only; no chain access attempted).
- Whether hewn_credentials `issue` has since been tried in Shield.
- Deployed bytecode vs. source for any program (manifest read only at the program_ids level).
- LOCKED_SAVINGS.md was skimmed (first 40 lines + keyword grep), as instructed.
- IssueCredential.tsx, work/Credentials.tsx, VerifyProof.tsx, CardPanel.tsx read only by grep/head,
  not line by line.
