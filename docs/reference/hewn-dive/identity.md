# Hewn identity, names and agreements as they are in code today

Read-only research, 2026-12-03. Repos: `/home/user/pnwbnw/hewn` (app, "H:") and `/home/user/pnwbnw/pnw_mvp_v2` (Leo, "P:").
Leo paths are under `P:src/layer1/<program>/src/main.leo` unless said otherwise. All line numbers were read from the files this session.
Nothing was run against the chain: "deployed" means "the manifest says so", not that I checked the explorer.

Short names used below:
- registry = `pnw_name_registry_v2.aleo/src/main.leo`
- registrar = `pnw_name_registrar_v5.aleo/src/main.leo`
- wprof = `pnw_worker_profiles_v2.aleo/src/main.leo`
- eprof = `employer_profiles_v2.aleo/src/main.leo`
- lic = `employer_license_registry.aleo/src/main.leo`
- v5 = `employer_agreement_v5.aleo/src/main.leo`, v4 = `employer_agreement_v4.aleo/src/main.leo`
- name_registry.ts = `H:packages/records/src/registry/name_registry.ts`
- chain/ = `H:apps/business/src/chain/`

---

## 1. The `.hewn` name system

### 1.1 What a name is

- A bare string, 3 to 16 characters of `a-z 0-9 _` (app rule only): `chain/work/registry.ts:23`, `chain/directory.ts:88`, `name_registry.ts:142`. The 16 cap comes from storing the text in one `u128` (`chain/work/registry.ts:30-34`).
- `.hewn` is a display suffix only; the chain stores the bare name (`H:packages/brand/src/index.ts:12-13`). `.pnw` is the older suffix and is still accepted when typed (`chain/directory.ts:89-90`). The Leo comments still say `.pnw` (registry:13, registrar:16).
- There is no ANS involvement today. ANS is a mainnet plan (section 5).

### 1.2 How a name is hashed

- Off chain, in the app: `computeNameHash(name)` = BLAKE3 with domain tag `"PNW::NAME"` over `TLV(0x5001, {0x01: utf8(name)})`, the 32 bytes read big-endian and reduced mod the BLS12-377 scalar field, written as a decimal `field` (`name_registry.ts:95, 106, 112-120, 186-192`; tag at `H:packages/commitments/src/hash.ts:11`).
- The chain never computes or checks this hash. The registrar takes `name_hash: field` and `name_encoded: u128` as two unrelated inputs (registrar:125-136, 138-154). Anyone can register hash X with text Y. The app defends by only showing a text when it hashes back to the hash it is filed under and is a plain name (`nameMatchesHash`, `name_registry.ts:149-156`, used in `queryNamePlaintext` 163-184). This is "finding 2" in `H:docs/NAME_REGISTRY_MAP.md:83-88` and it matches the code.

### 1.3 Registry vs registrar

Registry (`pnw_name_registry_v2`, `@admin`, registry:239): pure storage plus guards. No payments.
- Mappings, all public (registry:36-47):
  - `name_owner: field => address`
  - `name_kind: field => u8` (1 worker, 2 employer; registry:24-25)
  - `employer_suffix_code: field => u8` (0 for a worker name, registry:81)
  - `worker_primary_name_of: address => field`
  - `employer_primary_name_of: address => field`
  - `employer_name_count: address => u8`
  - `employer_base_paid: field => u128`
  - `sellback_seller`, `sellback_refund_amount`
  - `authorized_caller: u8 => address` (the one registrar allowed to write)
- Writes gated on `caller == registrar || caller == ADMIN` in finalize (registry:67-68, 101-102, 186-187). The admin key can therefore register any name to any address directly. `set_authorized_caller` is admin only (registry:53-58).
- `register_worker_name(name_hash, owner)`: owner must have no worker primary name, name must be unclaimed; sets owner, kind 1, suffix 0, worker primary (registry:63-84).
- `register_employer_name(name_hash, suffix_code, count, base_price, owner)`: suffix 1..40, `count < 3`, `count` must equal the on-chain `employer_name_count[owner]`, name unclaimed; sets owner, kind 2, suffix, base paid, count+1, and primary if none (registry:89-125).
- `release_worker_name()`: the worker calls the registry directly; clears owner/kind/primary (registry:130-143). So worker names are not permanently soulbound: they can be released and another taken (the registry README's test list says so too).
- `request_empl_sellback(name_hash)`: the employer calls directly; clears owner, kind, suffix, decrements count, stores seller and refund = 75% of `employer_base_paid` (registry:148-173). Note it does NOT clear `employer_primary_name_of`, so a sold-back name can linger as the primary; the app compensates by re-checking `name_owner` (`chain/directory.ts:125-126`).
- `fulfill_empl_sellback`: registrar/admin only, checks seller and refund, clears the sellback state (registry:178-199).
- `set_primary_employer_name(name_hash)`: owner of an employer name (registry:204-218).
- Guards any program may call (finalize-only assertions, registry:223-237):
  - `assert_is_owner(name_hash, owner)`: `name_owner[hash] == owner`.
  - `assert_employer_owner(name_hash, owner, suffix_code)`: owner matches AND `employer_suffix_code[hash] == suffix_code`. It does not check `name_kind`. Because a worker name stores suffix 0, `assert_employer_owner(hash, owner, 0)` passes for a worker name; `hewn_cards_v1` uses exactly that for worker cards (`hewn_cards_v1.aleo/src/main.leo:63-65`, header 21-27). With suffix 1..40 it is effectively "is a business name owned by X in industry N".

Registrar (`pnw_name_registrar_v5`, `@admin`, edition 1, registrar:156): the entry point users call. It pays, calls the registry, and keeps the readable text.
- Its own mapping: `name_plaintext: field => u128` (registrar:40), the reverse resolver hash -> text. Public.
- Paid path (still on chain, unused by the app): `register_worker_name` charges `NAME_PRICE` = 1 USDCx (registrar:34) by `test_usdcx_stablecoin.aleo::transfer_public_as_signer` to `PRESIDING_DAO_TREASURY` (registrar:30-31, 45-63); `register_employer_name` also requires `employer_license_registry::assert_verified(self.signer)` (registrar:68-95).
- Free path, added in edition 1 on 2026-10-14/15 and what the app uses: `register_worker_free(name_hash, name_encoded)` (registrar:125-136) and `register_employer_free(name_hash, name_encoded, suffix_code)` (registrar:138-154). No payment, no license. The owner is `self.signer`.
- Both employer paths always pass `count = 0` (registrar:86, 148). Combined with the registry's count check this means: one business name per wallet through this registrar (a second would fail the `actual_count == count` check), even though the registry itself allows three.
- Sellback payout: `fulfill_empl_sellback(name_hash, seller, refund)` is callable only by the treasury address and pays with `transfer_public_as_signer` (registrar:100-117).

### 1.4 Pricing and sellback, as they really are

- Today on testnet: free. A free business name records `base_price = 0`, so a sellback refunds 0 (registrar:146-148).
- Paid path: flat 1 USDCx for either kind (registrar:34). Sellback = 75% of base paid, and only for business names (registry:169; kind check 154-155).
- Sellback is two steps by two parties: the owner's `request_empl_sellback` on the registry frees the name immediately; the refund only arrives when the treasury key later calls the registrar's `fulfill_empl_sellback`. Nothing forces the second step.
- The app has no code path that calls release, sellback or set-primary: a grep for `release_worker_name`, `request_empl_sellback`, `set_primary_employer_name` in `H:apps` and `H:packages` finds only the stale preview builders in `name_registry.ts`. The worker UI tells the user a name "can't be changed later" (`chain/work/Profile.tsx`, register panel text).
- Stale app-side constants: `name_registry.ts:27-41` and its header (1-9) describe "up to 3 employer names, license-gated, tiered pricing 10/100/300 USDCx on mainnet"; its command builders (449-488) use signatures that don't exist on chain (`register_worker_name(hash, fee)`, `sellback_employer_name`). Treat that part of the file as dead.

### 1.5 Resolution (all by reading public mappings over the explorer REST API; no server, no indexer)

- Forward, name -> owner: hash the name, read `name_owner[hash]` (`queryNameOwner`, `name_registry.ts:238-261`). Exact names only: no prefix search, no list to browse (`chain/directory.ts:8-9`).
- Reverse, address -> name: `worker_primary_name_of[address]` or `employer_primary_name_of[address]` gives the hash (`name_registry.ts:206-230, 303-326`), then `name_plaintext[hash]` on the registrar gives the text as a u128 decoded big-endian (`name_registry.ts:125-139, 163-184`).
- Kind: `name_kind[hash]` (`name_registry.ts:268-291`); industry: `employer_suffix_code[hash]` (`chain/directory.ts:61-73`).
- One combined lookup in the app: `lookup` / `lookupName` / `lookupAddress` in `chain/directory.ts:119-160`. It refuses the zero address and any known program address (`:121-124`).
- The older v1 registry `pnw_name_registry.aleo` is still read for business names registered before v2 (`H:packages/config/src/programs.ts:64-67`, `name_registry.ts:332-355`).

### 1.6 What is public on chain about names

Everything: hash -> owner address, kind, industry code, address -> primary name hash, per-wallet business name count, base price paid, and the readable name text. A registered name publicly links a readable handle to an Aleo address, by design ("names are public identities", registrar:25-26; `chain/work/registry.ts:10-11`). The repo rule "no plaintext identity in public state" (`P:CLAUDE.md:40-41`) does not apply to the chosen handle.

### 1.7 Business vs worker names, industry codes

- Two kinds, kept in separate primary mappings. A business name carries a suffix/industry code 1..40; the table of 40 codes (AGRIC ... STATE) lives only in the app: `name_registry.ts:47-88`. The chain only range-checks 1..40 (registry:4-6, registrar:144).
- The code is not part of the displayed name today (it shows as `dayco.hewn` plus an industry label, `chain/directory.ts:104-116`).
- A third app role, "customer", registers an ordinary worker-kind name; the chain can't tell a customer from a worker (`chain/account_kind.ts:56-61`).
- Who checks names on chain today: `hewn_jobs_v1` (every call, `assert_employer_owner` with the signer, `hewn_jobs_v1.aleo/src/main.leo:109, 160, 188, 217`), `hewn_cards_v1` (:52, 65, 77, 87), `pnw_worker_profiles_v2` (wprof:111, 185), `employer_profiles_v2` (eprof:85, 160-162), `employer_agreement_v4` (v4:182, 235, 346, 726 ...), `credential_nft_v3`, `pnw_router_v4` (:132-133). `employer_agreement_v5` and `hewn_credentials_v1` do not call the registry at all.

---

## 2. Profiles and the license registry

### 2.1 Worker profile (`pnw_worker_profiles_v2`, `@admin`, wprof:238) -- used by the app at worker setup

- Private record `WorkerProfile` (wprof:30-66): `worker_name_hash`, first/middle/last name (each a u128, 16 bytes max), `age` (u8, not date of birth), `gender` (1/2/3), `residency_state_code`, `country_code`, `state_issue_id_u128`, `industry_code`, `citizenship_flag`, `schema_v`, `policy_v`, `profile_rev`, `profile_anchor: [u8; 32]`, `issued_height` (always 0), `owner`.
- Public: one mapping `profile_anchor_height: [u8; 32] => u32` (first-seen block height of an anchor, wprof:71, 137-140).
- `create_worker_profile` requires `assert_is_owner(worker_name_hash, self.caller)` (wprof:111). `update_worker_profile` consumes the old record and re-mints with a higher `profile_rev` (wprof:147-216).
- Privacy caveat: the cross-program call puts `worker_name_hash` and the caller's address into public finalize inputs, so "this named account made a profile at this block" is visible. The field values are not.
- What the app actually sends (`chain/work/registry.ts:123-144`): the form's names, age computed from a date of birth, gender, FIPS state code, ISO country, industry, citizenship flag (1 citizen, 2 permanent resident, 3 work visa, 4 other; `:62-67`); the state-issued id is always the string "0" (`:136`); versions all 1. Nothing from the form is kept in the vault (`:12-13`).
- The anchor is NOT a commitment to the profile's contents. The app computes it as BLAKE3("PNW::DOC", TLV(0x5010, name hash, address, epoch seconds)) (`chain/work/registry.ts:107-120`) and the program never checks it against the record fields (wprof:97, 128). So the anchor proves "a profile transaction with this anchor happened at height H", nothing about what the profile says.
- Selective reveal: there is none on chain. No transition discloses a field, proves a predicate (age >= 18, state == X) or hands a copy to a counterparty. `assert_profile_anchored` and `assert_worker_exists` are identical: they only check the anchor exists and do not tie it to a name or an address (wprof:221-236). Any disclosure today would be the owner decrypting their own record and showing it off chain. `H:docs/ZPASS.md` and `PROOF_OF_INCOME.md` exist as docs; I did not read them.

### 2.2 Employer profile (`employer_profiles_v2`, `@admin`, eprof:216) -- deployed, never called by the app

- Private record `EmployerProfile` (eprof:13-39): `employer_name_hash`, `suffix_code`, `legal_name_u128`, `registration_id_u128`, `registration_state_code`, `country_code`, `formation_year`, `entity_type_code`, `industry_code`, `employer_size_code`, `operating_region_code`, versions, `profile_anchor`, `owner`. App-side code tables for entity type and size: `H:packages/records/src/registry/profile_types.ts:59-76`.
- Public: `profile_anchor_height` only (eprof:42).
- Create/update require BOTH `employer_license_registry::assert_verified(self.caller)` (eprof:82, 157) and `assert_employer_owner(hash, caller, suffix_code)` (eprof:85), and `industry_code == suffix_code` (eprof:71). So no business can make a profile unless the license authority has flagged its wallet.
- No app code calls `create_employer_profile` (grep finds only the preview builder in `profile_types.ts:180-198`). A business's setup is link -> name -> view key -> card, with no profile step (`H:apps/business/src/books/setup.ts:61-65`). Business details live in the local encrypted vault, not on chain.

### 2.3 License registry (`employer_license_registry`, `@noupgrade`, lic:45)

- `is_verified: address => bool` and `license_hash_of: address => field`, both public (lic:18, 21). `set_verified(wallet, license_hash, verified)` only by the hardcoded `AUTHORITY` address (lic:15, 26-32), which is the same address as the registrar's treasury (registrar:30-31). `assert_verified(wallet)` for other programs (lic:38-43).
- Used by: the registrar's paid employer path, `employer_profiles_v2`, and v4's gated (non-`_open`) functions. Not used by anything the app calls today (`P:src/layer1/README.md:18`). Because it is `@noupgrade` with a hardcoded authority, the authority can never be rotated.

---

## 3. The employer-worker offer and agreement

### 3.1 The `@pnw/handshake` package is mostly legacy

- It was written for an off-chain exchange between two "portals": an `OfferIntent` carrying an `employer_signature` over a challenge, and an `AcceptanceSignal` with a `worker_signature` (`H:packages/handshake/src/types.ts:14-70`), with challenge builders and `snarkos` command previews that route through `pnw_router` to `employer_agreement_v2` (`engine.ts:168-196, 314-352`).
- None of that is used. A grep of `H:apps` for `employer_signature`, `computeOfferChallenge`, `buildOfferIntent`, `buildAcceptChallengeBytes`, `verifyOfferIntegrity` finds nothing outside the package. There are no off-chain offer/accept signatures in the live flow.
- What the app does import from it (`chain/offer.ts:20-21`, `chain/work/terms.ts:12`): the hash helpers.
  - `computeTermsDocHash(text)` = BLAKE3("PNW::DOC", TLV(0x6002, text)) (`engine.ts:71-76`)
  - `computeTermsRoot(docHash, schema_v, policy_v)` (`engine.ts:79-90`)
  - `computeOfferTimeHash(epochSeconds)` (`engine.ts:63-68`)
  - `computeAgreementId(employerAddr, termsDocHash, offerTimeHash)` (`engine.ts:117-132`)
  - `computePartiesKey(employer, worker)`: deterministic from the two addresses, explicitly marked NOT SECRET and kept only to recognise old keys (`engine.ts:92-115`). The app now draws a random 32-byte key (`chain/offer.ts:68-92`).
  - pay frequency codes (`types.ts:99-105`).

### 3.2 The live flow (v5; new offers go there since 2026-10-25: `chain/agreement_programs.ts:20-26`)

Who signs: every step is one Aleo transaction signed in that party's own Shield wallet. No co-signing, no third party.

1. Before offering, the business looks the worker up on the registry by name or address (`chain/directory.ts`) and needs its own registered business name hash (`chain/offer.ts:400-401`; a hand-typed business name must be owned by this account, `:252-260`).
2. Business builds the terms document (pay type, rate, frequency, start date, letter, expiry; default 7 days), canonicalises it, derives `terms_doc_hash`, `terms_root`, `offer_time_hash`, `agreement_id`, and draws a random `parties_key` (`chain/offer.ts:396-438`).
3. Business seals the terms with the parties key and sends them as a letter on chain to the worker (`hewn_letters_v2`, one transaction) BEFORE the offer, so no agreement exists without readable terms (`chain/offer.ts:8-12, 440-459`).
4. Business generates a fresh P-256 key pair for this pair ("half"), keeps the private part in its vault, and signs `employer_agreement_v5::create_offer` with 8 inputs: agreement id, parties key, both name hashes, worker address, `OfferTerms`, `OfferHashes`, `employer_half` (`chain/offer.ts:207-233, 461-481`; v5:230-300).
   - Outputs: `PendingAgreement` owned by the worker (v5:142-162) and `SentOffer` owned by the employer (v5:166-177).
   - The program binds `employer_address = self.signer`, refuses `worker_address == self.signer` and a zero parties key (v5:248-250), and in finalize requires the agreement id and the pair tag to be unused, then sets status PENDING (v5:289-299).
   - The program does NOT check either name hash. They are opaque fields copied into the records (v5 header 17-23).
5. Worker's app scans Shield for `PendingAgreement` records in v5 then v4 (`chain/work/agreements.ts:78-89`), opens the sealed terms with the `parties_key` from the record, and checks the terms hash against `terms_doc_hash`. It only shows the business name, and only allows acceptance, if the registry says `name_owner[employer_name_hash] == employer_address` right now (`chain/work/employer_name.ts:1-56`).
6. Worker generates its own P-256 half and signs `accept_offer(PendingAgreement, accept_time_hash, worker_half)` (`chain/work/agreements.ts:131-136`; v5:305-373). Checks `offer.worker_address == self.signer`; finalize requires PENDING on both the id and the pair tag, sets ACTIVE. Outputs two identical `FinalAgreement` records, one to each party (v5:181-204), each carrying both public halves.
7. Business notices acceptance by finding a `FinalAgreement` with a waiting offer's id in its own wallet records, never from a message (`chain/acceptance.ts:1-9, 36-53`). Both sides then derive the conversation key from their private half and the other's public half (ECDH + HKDF, v5 header 8-15).

After that, each with the holder's own `FinalAgreement` as the input:
- `withdraw_offer(SentOffer)` by the employer while PENDING (v5:378-388; app `chain/offer.ts:529-544`).
- `pause_employer` / `pause_worker`: either side alone (v5:394-418).
- Resume needs both: `approve_resume_employer`, `approve_resume_worker`, then `resume` by either (v5:420-456).
- `terminate_employer(a, reason)` (laid off / contract finished / let go) or `terminate_worker(a, reason)` (resigned / contract finished): either side alone, with a private reason; the ender's copy gets `end_reason`, the other party gets an `AgreementEnd` record (v5:462-552, reasons 75-80, 119-125).
- `end_mutual`: both approve first (`approve_end_*`), then either executes (v5:554-624).

### 3.3 What v5 makes public

- Mappings (v5:220-225): `agreement_anchor_height`, `agreement_status`, `resume_approvals`, `end_approvals` keyed by agreement id, and `pair_status` keyed by the pair tag.
- Pair tag = `BHP1024::hash_to_field({parties_key, employer, worker})` (v5:127-133). Since the key is random, the tag names nobody.
- No address, no name hash and no registry call appears in any public finalize input (v5 header 17-23, 54-55). The employer-worker link is not on the public chain. (The transaction's fee payer is a separate question; `privateFee: false` is passed at `chain/offer.ts:477`. I did not trace what that reveals.)
- One pending-or-live agreement per (parties_key, employer, worker) tag, but a new random key gives a new tag, so the same two accounts can hold several agreements.

### 3.4 Hooks for other programs

- `assert_pair_active(parties_key, employer, worker)` and `assert_pair_agreed(...)` (active, paused or ended) (v5:633-649). A caller proves "I hold an agreement with this person" from private inputs. `hewn_credentials_v1` uses `assert_pair_agreed(parties_key, self.signer, subject)` (`hewn_credentials_v1.aleo/src/main.leo:114`).
- Caveat for reuse: these take plain values, not a record, so they prove knowledge of the parties key and that such a pair exists, and the calling program must itself tie `employer` or `worker` to its signer (v5:630-632).

### 3.5 v4 for comparison (still live, edition 2, `@admin`)

- Called the registry in public finalize: `assert_is_owner(employer_name_hash, self.caller)` on offer (v4:182, 726) and the worker's on accept (v4:235); kept a public `agreement_parties_commitment` (v4:146); three `FinalAgreement` copies including a DAO copy with DAO pause/terminate/resume powers (v4:387, 460, 533). The app now only reads v4 records and uses `terminate_employer_open` to withdraw old v4 offers (`chain/offer.ts:500-512, 536-540`).
- `pnw_router_v4` forwards to v4, where the check is against `self.caller`; called through the router that would be the router's address, not the person. The map doc flags this as "to check" (`H:docs/NAME_REGISTRY_MAP.md:99-101`); the code reading supports the concern (v4:181-182 use `self.caller`). Not tested by me. The app never uses the router.

---

## 4. "One kind of account per wallet"

- The rule (`chain/account_kind.ts:1-17`): one Shield account holds either a business or a person. A person's worker and customer accounts may share a wallet and a name; a business always has its own.
- It is enforced only in the app. `kindConflict(role, address)` reads the OTHER kind's primary-name mapping on the registry: for a business it reads `worker_primary_name_of[address]`, for a worker or customer `employer_primary_name_of[address]`; a non-empty value is a conflict (`account_kind.ts:57-73`). It throws if the registry can't be read, so being offline doesn't skip it (`:34-54`).
- Called at three points: linking a wallet to the books, before Shield signs the link message (`chain/RailPanel.tsx:89`); registering a worker or customer name (`chain/work/Profile.tsx:137`, `chain/customer/NamePanel.tsx:47`). Business registration uses `accountStatus`, which returns `worker-name` when the wallet already has a worker name (`chain/business_registry.ts:61-66`, used at `chain/RegisterBusiness.tsx:76`).
- On chain it is NOT enforced: `register_worker_name` only checks for an existing worker name (registry:71-72) and `register_employer_name` only the business count (registry:105-106). A wallet calling the registrar directly can hold one of each. The registrar tests record this (`pnw_name_registrar_v5.aleo/tests/*.leo:19, 126-127`).
- Docs vs code: the registrar's own header says "Name is either WORKER or EMPLOYER type, not both" (registrar:16-18) and `chain/business_registry.ts:8-10` says the chain holds an account to one name of either kind. Both are wrong about the chain; `NAME_REGISTRY_MAP.md:79-82` and `MAINNET_NAMES.md:41-44` (file lines) have it right.
- A separate, device-local rule: a username can't hold both a business and a person's account (`H:apps/business/src/books/account.ts:13-18, 111-120`). Vault ids are a hash of role + username (`:102-105`). This never touches the chain.
- The wallet link itself is an off-chain signed message (`<brand domain>\n<vaultId>\n<address>\n<time>`) stored in the vault as `linkProof` (`chain/RailPanel.tsx`, `link()`); it is not published.

Setup order (`books/setup.ts:23-49, 61-65`): business = link, name, view key, card; worker = link, name, profile, card; customer = link, name.

---

## 5. What is deployed (testnet) and the mainnet plan

Source: `P:config/testnet.manifest.json` (`deployments`), declared the single source of truth (`P:CLAUDE.md:32-37`). Network: testnet only. There is no `mainnet.manifest.json` (`P:config/` holds only the testnet manifest, a README and scenarios).

Active, identity-related:

| Program | Upgrade | Edition | Deployed | App use |
|---|---|---|---|---|
| `pnw_name_registry_v2.aleo` | `@admin` | 1 | 2026-03-26 | read everywhere; guard for others |
| `pnw_name_registrar_v5.aleo` | `@admin` | 1 | 2026-03-28, free paths 2026-10-15 | `register_*_free` at setup |
| `pnw_worker_profiles_v2.aleo` | `@admin` | 0 | 2026-03-26 | worker setup |
| `employer_profiles_v2.aleo` | `@admin` | 0 | 2026-03-26 | not called |
| `employer_license_registry.aleo` | `@noupgrade` | 0 | before 2026-03-12 | not used |
| `employer_agreement_v4.aleo` | `@admin` | 2 | 2026-04-01 | read; old offers |
| `employer_agreement_v5.aleo` | `@noupgrade` | 0 | 2026-10-24 | all new offers |
| `hewn_letters_v2.aleo` | `@noupgrade` | 0 | 2026-10-18 | all messages |
| `hewn_jobs_v1.aleo` | `@noupgrade` | 0 | 2026-10-19 | public job board |
| `hewn_cards_v1.aleo` | `@noupgrade` | 0 | 2026-10-25 | card at setup |
| `hewn_credentials_v1.aleo` | `@noupgrade` | 0 | 2026-10-25 | credentials |
| `pnw_router_v4.aleo` | `@admin` | 0 | 2026-04-01 | not called |

Also active but unused: `payroll_core_v2`, `paystub_receipts`, `payroll_audit_log`, `payroll_nfts_v2`, `credential_nft_v3`, `credential_nft_v4`, `audit_nft`. Legacy but still on chain: `pnw_name_registry.aleo` (v1), registrars v1-v4, agreements v2/v3, etc. Watched, not owned: `test_usdcx_stablecoin.aleo` (edition 2) and its imports. The app mirrors ids and pinned editions in `H:packages/config/src/programs.ts:6-68, 132-142` and refuses to sign if an `@admin` program is at an edition it doesn't list (`:118-131`).

All `@admin` programs share one admin address (`aleo1a2qje8...`, e.g. registry:239), which can change the logic of the registry, registrar, profiles and v4 in place (`P:CLAUDE.md:25-31`).

Doc drift inside the repos:
- `P:CLAUDE.md:85` and `P:src/layer1/README.md:22` say Hewn has not switched to v5 yet; the app's `OFFER_PROGRAM` is v5 (`chain/agreement_programs.ts:24`). Same for cards: `P:CLAUDE.md:88` says "not yet", the app has a card setup step (`books/setup.ts:40-49`).
- `H:docs/NAME_REGISTRY_MAP.md` (dated Oct 15) lists v4 as the agreement dependency and proposes a single name-service module `chain/names/`; that directory does not exist, and lookups are still spread over `name_registry.ts`, `directory.ts`, `business_registry.ts`, `account_kind.ts`, `work/employer_name.ts`.
- The manifest's `program_ids.layer1.employer_agreement` still points at v4, with v5 as a second key.

Mainnet plan (design docs, no code): `H:docs/MAINNET_NAMES.md`, `H:docs/NAME_REGISTRY_MAP.md`, `P:CLAUDE.md:154-160`.
- `.hewn` becomes a TLD in the Aleo Name Service (ARC-137, `aleo_name_service_registry.aleo`); requires the ANS team to run an admin-only `register_tld` with Hewn's registrar as owner. "A conversation, not code" (MAINNET_NAMES.md:23-26). Status of that conversation: unknown from the repos.
- Free tier = a random public name; paid tier = a chosen name priced by length in USDCx (proposed 1-3 chars $100+, 4 chars ~$20, 5+ chars 1 USDCx); no renewal or expiry; reserved names; one kind per wallet enforced on chain (MAINNET_NAMES.md:28-44).
- Fallback if ANS says no: own registry, same code (MAINNET_NAMES.md:51-59).
- Name id changes to ANS's formula (Poseidon2 over `{name: [u128; 4], parent}` then BHP256 hash then BHP256 commit), computed on chain so the id is bound to the text; names up to 64 bytes (NAME_REGISTRY_MAP.md:105-123, 89-92). So today's BLAKE3 name hashes will not carry over.
- A new `hewn_names.aleo` is to be the only program others ask (`assert_owner`, `assert_kind`), holding `kind_of`, `industry_of`, `kind_of_wallet` (NAME_REGISTRY_MAP.md:125-141). Not written yet. Open question recorded there: whether a Leo program can read another program's mappings in finalize (`:145-147`).
- Mainnet is a fresh deploy: nothing migrates; agreement, profile and credential programs get new versions (NAME_REGISTRY_MAP.md:155-157). `H:BUILD_PLAN.md:462-469`: no program upgradable on mainnet, or a multisig with timelock; open item. Third-party audit before anything holds real money (`P:CLAUDE.md:159-160`).
- All exit criteria in MAINNET_NAMES.md:61-77 are unticked.

---

## 6. For a standalone app (Kalux)

### 6.1 Aleo constraints that decide the options

- A deployed program is immutable unless its constructor is `@admin`, in which case the admin key can change logic inside existing functions and add things, but cannot remove anything or change a function's inputs/outputs or a finalize's inputs (`P:CLAUDE.md:20-31`). `@noupgrade` can never change; a change is a new program id.
- Program ids are global and first-come. To "redeploy under its own name" means a new id (for example `kalux_names_v1.aleo`) with its own, empty mappings. State does not come along.
- Imports are by program id and fixed at deploy. `hewn_jobs_v1`, `hewn_cards_v1`, `pnw_worker_profiles_v2` etc. are welded to `pnw_name_registry_v2.aleo`. Their headers say so: "a fork running its own registry can't post here" (`hewn_jobs_v1.aleo/src/main.leo:21-25`).
- Cross-program calls: any program may call another's public functions, so a Kalux program CAN call `pnw_name_registry_v2::assert_is_owner` / `assert_employer_owner` and `employer_agreement_v5::assert_pair_*`. Inside the callee `self.caller` is the calling program and `self.signer` is the user; the registry's write gate uses `self.caller` against `authorized_caller` (registry:64-68), so a Kalux program cannot register names in Hewn's registry, only the one registrar (or the admin) can. There is a single `authorized_caller` slot (registry:47).
- Each cross-program call makes its arguments public finalize inputs (name hash + address for the registry guards). That is why v5 dropped the registry call.
- Records belong to the program that defines them: only `employer_agreement_v5` can consume a v5 `FinalAgreement`. Another program can't take one as input; it has to use the pair-tag assertions.
- Limits (from `H:docs/ALEO_CONSTRAINTS.md:15-29`, which cites snarkVM source; not re-verified by me): 16 inputs and 16 outputs per transition, 31 functions and 64 imports per program, 32 fields per struct/record, 31 transitions per transaction, finalize cost cap 4 credits per function. Proofs that span many programs are a practical problem in Shield's prover (NAME_REGISTRY_MAP.md:149-153).
- Toolchain: the programs are Leo 4.0.0 syntax; Leo 4.4 refuses that source (`self.signer` became `std::ctx::signer()`, no `const` inside `program {}`) (`P:CLAUDE.md:123`). A fresh Kalux program would be written for the current Leo.
- Deploy cost seen on testnet: about 8.9 credits for `hewn_jobs_v1`, 21.6 for letters, 40.8 for `employer_agreement_v5` (manifest notes).
- Reads need no program at all: any app can read every mapping above over the explorer REST API.

### 6.2 Option A: reuse Hewn's deployed identity (same people, same names)

Kalux would CALL, as a user-signed transaction:
- `pnw_name_registrar_v5::register_worker_free` / `register_employer_free` to give a new user a name (same name space as Hewn).
- Optionally `hewn_jobs_v1` for postings (public, $1 USDCx to Hewn's treasury, business names only) and `hewn_letters_v2` for private messages.
- `employer_agreement_v5::create_offer` / `accept_offer` if a hire should become a Hewn-readable agreement.

Kalux would READ: registry and registrar mappings for lookup; `hewn_jobs_v1` mappings to list postings (`posting_count`, `posting_at`, `postings`, `posting_body`, `hewn_jobs_v1.aleo/src/main.leo:86-90`).

Kalux's own new programs (directory listings, reviews, bids) could import `pnw_name_registry_v2` and call its guards.

Risks: all of it is testnet only, on a test stablecoin; the registry, registrar and worker profiles are `@admin` under one key held by Hewn's owner; Hewn's stated plan is to abandon this registry at mainnet with a different name id formula, so anything Kalux stores keyed by today's name hash would not survive. The one-kind-per-wallet rule would have to be re-implemented in Kalux's client since the chain doesn't hold it. The app-side name/hash consistency check (`nameMatchesHash`) must also be copied or spoofed names will show.

### 6.3 Option B: Kalux deploys its own copies

Minimum to redeploy under new ids: a registry + registrar pair (or one merged program), then whatever depends on names (a jobs/directory program, cards, profiles). `employer_agreement_v5` has no imports and no admin, so it can either be used as is (shared agreements with Hewn) or copied verbatim under a new id.

If copying, fix what the code shows is weak:
- compute the name hash in the program from the name text, so hash and text can't disagree (registrar:125-136);
- enforce one kind per wallet on chain (registry:71-72 vs 105-106);
- make `assert_employer_owner` check `name_kind`, or add a separate worker guard, instead of relying on suffix 0 (registry:230-237);
- clear `employer_primary_name_of` on sellback (registry:148-173);
- decide the admin model up front (`@noupgrade` or multisig), since `@admin` on a registry means one key decides who passes every identity check;
- do not hardcode an unrotatable authority in a `@noupgrade` program (lic:15, 45);
- if profiles are wanted for selective disclosure, the current anchor design gives nothing to build on (section 2.1); it needs a real commitment to the fields and proving transitions.

### 6.4 Option C: wait for / build on the mainnet design

Target `hewn_names.aleo` (not yet written) or ANS directly. If `.hewn` becomes an ANS TLD, only Hewn's registrar can mint under it (MAINNET_NAMES.md:23-26); Kalux would resolve and check `.hewn` names through ANS's public mappings or through `hewn_names`, but could not issue them. Whether ANS accepts the TLD is undecided.

---

## 7. Not verified

- Nothing was checked against the live chain: on-chain editions, whether `authorized_caller` is actually set to the v5 registrar, and whether any business holds an approved license are all taken from the manifest/docs or unknown.
- The pnw_router `self.caller` failure is a code reading, not a test.
- I did not read `chain/agreement_records.ts`, `books/key_ring.ts`, `chain/terms.ts`, `chain/cards.ts`, the full `Profile.tsx`/`RegisterBusiness.tsx`, `H:docs/ZPASS.md`, `CUSTOMERS.md`, `JOB_BOARD.md`, or the v5 migration note; claims about ECDH/HKDF key derivation come from the v5 header comment and `agreement_programs.ts` comments.
- What a public fee reveals about the signer of `create_offer` / `accept_offer` was not traced.
- Network limits in 6.1 are quoted from Hewn's own constraints doc.
- ANS details (formula, `register_tld` being admin-only) are from Hewn's docs, not from ANS source.
