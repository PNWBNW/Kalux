# programs: Kalux's Leo programs

Ten programs, written for Leo 4.4.6, none deployed. Deploying is the owner's alone (CLAUDE.md,
K-12): it takes his admin key, which is never in a chat, a file or a log.

| Program | Does | Public state |
|---|---|---|
| `kalux_names_v1` | Who owns which name, and what kind of account it is | Each name's key (a hash of the name, never the name), its owner, kind, field of work and height; reservations and releases, by key |
| `kalux_letters_v1` | The post box: private records carrying sealed bytes | None |
| `kalux_jobs_v1` | The public job board | Postings, the board's indexes, two settings |
| `kalux_listings_v1` | The directory of business listings | Listings, the directory's indexes, two settings |
| `kalux_requests_v1` | Customers' requests, one field of work each, and businesses' sealed answers | Requests (no customer account), their answer keys, sealed answers and who gave them, the indexes, one setting |
| `kalux_cards_v1` | The card each account gets | One entry per name key: holder, issue height, shown |
| `kalux_opportunities_v1` | The public board of business-to-business opportunities | Opportunities, the board's indexes (all, by field, by business), two settings |
| `kalux_marks_v1` | Business marks: what a marker the admin adds checked about a business name's account, accepted by its holder | Every mark (holder, marker, check bits, domain, evidence commitment, heights, who ended it) and every marker, by key and account |
| `kalux_credentials_v1` | A business's word about work a person did for it | One entry per credential: the issuing account and an opaque id, the key of the issuer's business name, a status and two heights. Nothing about the person or the words |
| `kalux_reviews_v1` | Job offers, their private hand-off records, and reviews from an account that accepted a job offer from the business | Each review (business account, heights, revision, status, stars, tags, words), the business's reply, a per-business index, one setting, the list of partner apps. For an acceptance, only the last block it may land in. No acceptor account |

```
programs/
  kalux_names_v1/      src/main.leo, program.json, tests/, admin_tests/, signer_tests/, README.md
  kalux_letters_v1/    src/main.leo, program.json, tests/, signer_tests/, hello_tests/, README.md
  kalux_jobs_v1/       as kalux_names_v1
  kalux_listings_v1/   as kalux_names_v1
  kalux_requests_v1/   as kalux_names_v1
  kalux_cards_v1/      src/main.leo, program.json, tests/, README.md
  kalux_opportunities_v1/  src/main.leo, program.json, tests/, direct_tests/, admin_tests/, time_tests/, README.md
  kalux_marks_v1/      src/main.leo, program.json, tests/, signer_tests/, admin_tests/, marker_tests/, expiry_tests/, README.md
  kalux_credentials_v1/ src/main.leo, program.json, tests/, direct_tests/, README.md
  kalux_reviews_v1/    src/main.leo, program.json, tests/, signer_tests/, direct_tests/, admin_tests/, extension_tests/, admin_retire_tests/, README.md
  testing/             programs for the tests only, never deployed (see Tests)
  run_tests.py         runs every program's tests; CI runs it
  measure.py           measures every program against the deployment limits; CI runs it
```

Everything below is the contract the chain package's bindings are written from. A program's own
README says what it is for and what its tests cover.

## Encodings

Shared with `packages/chain`.

- **A name** is lowercase ASCII: `a` to `z`, `0` to `9` and the hyphen; 3 to 31 characters; it
  starts and ends with a letter or digit; no two hyphens in a row. On chain it is one `field`: the
  name's bytes read as a little-endian unsigned integer (the first character is the least
  significant byte). `kalux_names_v1` checks this rule in the circuit of `register` and
  `claim_reserved`, so no other field can be registered. The app still checks it on every read.
- **A name's key** is what `kalux_names_v1` stores a name under, and the only form of a name its
  public state holds:

  ```
  key = the first 31 bytes of SHA3-256( "KALUX::NAME_KEY::v1" || the name's 31 bytes ),
        read as a little-endian unsigned integer (a field below 2^248)
  ```

  where the name's 31 bytes are its characters followed by zero bytes, and the tag is its 19
  ASCII bytes. `kalux_names_v1` computes it in the circuit of `register` and `claim_reserved`,
  `kalux_jobs_v1` in the circuit of `post`, and the app in the browser (`packages/chain`,
  `name_key.ts`, with `@noble/hashes`' SHA3-256 through `packages/crypto`). **Chosen here:**
  SHA3-256, because both Leo (`SHA3_256::hash_to_bits_raw`) and the app's existing
  dependencies compute it, and it is a published standard (FIPS 202); Keccak-256 would also have
  worked. BHP256 and Poseidon, Aleo's own hashes, would need the Provable
  SDK's WebAssembly in the browser, which is not a dependency. Ten test vectors (3, 5, 11, 17 and
  31 characters, digits and hyphens) are computed in TypeScript and asserted on both sides: by
  `kalux_names_v1`'s Leo tests, which register each name and then check it by its key
  (`tests/test_kalux_names_v1_keys.leo` and the others in `tests/`), and by
  `packages/chain/src/programs/name_key.test.ts`, which also checks that every vector appears in
  those Leo files and that both programs carry the tag byte for byte. Reservations
  take keys, so the admin publishes hashes, never a list in a program.
- **Packed bytes**: a byte string cut into 31-byte chunks; each chunk is one `field`, its bytes
  read as a little-endian unsigned integer; the last chunk may be shorter. Unused fields are
  `0field`. The true length in bytes travels beside the array as a `u16`. To the programs packed
  bytes are opaque: they check the length against the capacity, nothing else. They do not check
  that a field holds at most 31 bytes or that fields past the length are zero; the app must, on
  every read. `kalux_marks_v1` also checks that every field past the length's fields is 0; it does
  not check the bytes inside them.
- **A P-256 public key** is 33 bytes (compressed), packed by the same rule into `[field; 2]`
  (31 bytes, then 2 bytes). `kalux_jobs_v1` checks its shape (below), not that it is a point on the
  curve.
- **A lookup id** (32 bytes, `lookupId` in `packages/crypto`) travels as `[field; 2]`, packed by the
  same rule: the first field holds bytes 0 to 30, the second field byte 31. It must not be all
  zeros. **Chosen here** over a `u128` pair so that every byte string in the programs uses the one
  packing rule.
- **Heights** are `u32` block heights. Wherever a number of days becomes blocks, a day is 28,800
  blocks, which is 24 hours only at one block every 3 seconds. While blocks come faster, a period
  runs shorter in 24-hour days: testnet made a block about every 2.18 seconds over the 28,800
  blocks before 2026-12-08, so a day of blocks was about 17.4 hours, 30 days about 22, and 365
  days about 265. The length of a day is Joshua's choice before the one deployment (docs/plan/PLAN.md).

## kalux_names_v1

Who owns which name, and what kind of account it is. Free. First come, first served.

Rules it holds:

- **One name per account at a time.** The owner of a name is the caller of `register`: an
  account signing for itself, or a program calling this one.
- **An account's kind is for good.** `account_kind` is set by an account's first registration and
  never cleared, so an account that registered as a business can only ever hold business names,
  and a person's account only person names, even after a release. This is how "a wallet is a
  business or a person, never both" holds on chain. A person's account serves both the worker and
  the customer side of the app; the chain does not tell them apart.
- **No transfers.** There is no function that moves a name from one account to another. A sold or
  stolen name is an impersonation tool, so v1 has none.
- **A released name is held for 365 days** (`RELEASE_HOLD_BLOCKS` = 10,512,000 blocks). Inside
  the hold only the account that released it may register it again; after it, anyone may.
  **Chosen here**: 365 days of 28,800 blocks (a year only at 3 s a block; see Heights), so people
  who used to write to that name have time to learn it changed hands before a newcomer can take it.
- **`released[key]` survives a later registration.** Each `release` sets it to the releasing
  account and the height, and nothing removes it: a later registration of the name, by the same
  account or another, leaves it in place, and only the next release of the name overwrites it.
  So an entry in `released` does not mean the name is free (whether it is held is `owner_of`); the
  hold always counts from the name's most recent release, and only matters while nobody holds the
  name; and the account that last released a name stays public beside the name's key, even while
  another account holds it, for as long as the program runs.
- **Names are not a public directory** (`docs/plan/PLAN.md`, decision 12, settled by Joshua on 2026-12-04).
  `register` and `claim_reserved` take the name as a private input, check it in the circuit, and
  compute its key there (Encodings, "A name's key"). Every mapping is keyed by the key, `name_of`
  holds the key, and nothing public holds the name. There is no way to register a name under a key
  that is not its hash: the key is not an input, it is computed from the name in the same proof
  that checks the name. Someone who knows a name computes its key and looks it up, and the chain
  holds no list of names. The limit: the key is an unsalted hash, and every key is public beside
  its account, so a key can be matched to a name by hashing guesses. Python's `hashlib` on one CPU
  core computes about a million keys a second (measured 2026-12-04), so every name of up to 6
  characters (2.6 billion) takes under an hour, up to 7 (98 billion) about a day, and longer names
  fall to more hardware or to a list of words and people's names. Treat a name as findable by
  anyone who might guess it (What is public).
- **Registration starts closed** (**chosen here**, after the review of 2026-12-04). `register`
  refuses every name until the admin calls `open_registration()`, which sets
  `registration_open[0u8]` to true for good; nothing closes it again (short of an upgrade, The
  admin). Without it, anyone could register a name on the reserved list, which is public, in the
  blocks between the deployment and the admin's reservations, or while a `reserve_many` call
  showing its keys waits to be accepted. `claim_reserved`, `reserve`, `reserve_many`,
  `reserve_for` and `unreserve` work before opening. The gate had to be in the first edition: an
  upgrade could add it later, but not before the first registrations.
- **Reserved names** cannot be registered by anyone while reserved. The admin reserves keys, one
  (`reserve`) or up to 16 (`reserve_many`) a call, and so publishes hashes, never names; the list
  of names is the app's. It can reserve only a key nobody holds and no release hold covers, so a
  reservation never takes a name from its owner, or a released name from the account that may
  still take it back. The admin unreserves keys, and can register a reserved name to its own
  account (`claim_reserved`; it stays reserved, so if the admin releases it, nobody else can take
  it). Like any account, the admin holds one name at a time and its first registration fixes its
  kind for good: **only one of the plain reservations can ever be used by the admin**, and the
  others are only blocked.
- **A name reserved for one account** (`reserve_for`, `docs/plan/PLAN.md` decision 13): only that account
  may register it, and only as a business: `register` refuses it as a person's name, even from
  that account (since 2026-12-04, one assert in `register`'s on-chain code;
  `admin_tests/test_kalux_names_v1_admin_kept.leo`). For everyone else it is reserved. The assert
  covers the kept key only: the account it was kept for can still register another name as a
  person first, which fixes its kind, and the kept name then stays unregistered. This is how a well-known business gets the
  name kept back for it, once the admin has checked who it is. `reserve_for` replaces a plain
  reservation of the key, under the same rules (nobody holds it, no release hold covers it), and
  `unreserve` clears either kind. The reservation stays after that account registers the name, so
  if it releases the name, the name stays its alone (after the hold too) until the admin
  unreserves it. `claim_reserved` does not take a name reserved for one account, and `reserve` and
  `reserve_many` refuse one.
- **`reserve_many` takes 16 keys** (**chosen here**). A zero key is an empty slot and is skipped;
  at least one slot must hold a key. A key `reserve` would refuse (someone holds it, a release hold
  covers it, or it is reserved for one account) is skipped too and left as it is (**chosen
  here**): one such key, for example a name someone registered after opening, no longer keeps the
  other 15 from being reserved. It still never reserves over a held name, a hold or a reservation
  for one account. The admin reads `reserved` afterwards to see which keys it reserved. Each slot
  is one write to `reserved`, and Leo allows 32 writes in one block, so 32 would fit. With 32
  slots the compiled program was 80.01 KB instead of 67.13 KB (Leo 4.4.6, 2026-12-04, before the
  gate), and a deployment pays mostly for its size; every call also carries all its slots, empty
  or not. A `reserve_many` call paid 0.019780 credits on a local devnode (Sizes, measured).

### Interface

Constants: `KIND_BUSINESS = 1u8`, `KIND_PERSON = 2u8`, `BLOCKS_PER_DAY = 28_800u32`,
`RELEASE_HOLD_BLOCKS = 365 * BLOCKS_PER_DAY`, `NAME_KEY_TAG` (the 19 bytes of
`KALUX::NAME_KEY::v1`), `RESERVE_BATCH = 16u32`, `NOBODY` (the zero address).

```
struct NameInfo { kind: u8, field_of_work: u8, registered_at: u32 }
struct Release  { by: address, height: u32 }

mapping owner_of:     field   => address    // key => the name's owner
mapping name_of:      address => field      // owner => the key of its name (removed on release)
mapping info:         field   => NameInfo   // key => kind, field of work, height (removed on release)
mapping account_kind: address => u8         // account => its kind, for good
mapping reserved:     field   => bool       // key => true while reserved for nobody
mapping reserved_for: field   => address    // key => the one account that may register it
mapping released:     field   => Release    // key => who released the name last, and when
mapping registration_open: u8 => bool       // 0u8 => true once the admin has opened registration
```

| Function | Inputs | Output | Who | Fails when |
|---|---|---|---|---|
| `register` | `name: field` (private), `kind: u8`, `field_of_work: u8` | `Final` | Anyone; the caller becomes the owner | Registration is not open yet; the name breaks the rule above; `kind` is not 1 or 2; a business with field of work 0 or a person with any other; the key is reserved, reserved for another account, reserved for the caller and `kind` is not 1 (business), taken, or inside another account's hold; the caller holds a name; the caller's kind is the other one |
| `release` | none | `Final` | The owner | The caller holds no name |
| `open_registration` | none | `Final` | The admin, directly | Not a direct call from the admin (a second call changes nothing) |
| `reserve` | `key: field` | `Final` | The admin, directly | Not a direct call from the admin; the key is 0; someone holds it; it was released less than 365 days ago; it is reserved for one account |
| `reserve_many` | `keys: [field; 16]` (0 is an empty slot) | `Final` | The admin, directly | Not a direct call from the admin; every slot is 0. A key that fails a `reserve` rule is skipped, not reserved, and the call goes on |
| `reserve_for` | `key: field`, `account: address` | `Final` | The admin, directly | Not a direct call from the admin; the key is 0; `account` is the zero address; someone holds the key; it was released less than 365 days ago |
| `unreserve` | `key: field` | `Final` | The admin, directly | Not a direct call from the admin; the key is not reserved, for nobody or for one account |
| `claim_reserved` | `name: field` (private), `kind: u8`, `field_of_work: u8` | `Final` | The admin, directly; the admin's account becomes the owner | Not a direct call from the admin; the name breaks the rule; its key is not reserved for nobody (a key reserved for one account is refused); any `register` rule but the reservation (so a second name, or the other kind, fails) |
| `assert_business` | `key: field`, `account: address` | `Final` | Anyone, mostly other programs | `account` does not own the name with that key, or it is not a business name |
| `assert_person` | `key: field`, `account: address` | `Final` | Anyone, mostly other programs | `account` does not own the name with that key, or it is not a person's name |

Every input is public unless marked private. A key is any field; only one computed from a valid
name can ever be held, since `register` and `claim_reserved` compute it themselves.

Field of work: a business names a code from 1 to 255, its meaning the app's list; a person names 0.

Other programs check names either by calling `assert_business` / `assert_person` in their
on-chain code (a second program call in the same proof), or by reading `owner_of` and `info` by
key directly in their on-chain code, which is not a call. `kalux_jobs_v1` reads, so every Kalux
function stays a single program call, which is what Shield proves (`docs/architecture/ARCHITECTURE.md`).

## kalux_letters_v1

The post box. A letter is a private record owned by its recipient, carrying bytes the app has
already sealed (`packages/crypto`, `seal`). No mapping, no on-chain code, no public state at all.

### Interface

Constants: `LETTER_BYTES = 992u16` (32 fields), `PAGE_BYTES = 7936u16` (256 fields),
`MAX_PAGES = 16u8`.

```
record Letter {            // a whole short message
    owner: address,
    lookup: [field; 2],
    length: u16,           // 1 to 992
    body: [field; 32],
}

record Page {              // one page of a longer message
    owner: address,
    lookup: [field; 2],    // the same on every page of one message
    page: u8,              // 0 to pages - 1
    pages: u8,             // 1 to 16
    length: u16,           // this page's bytes, 1 to 7,936
    body: [field; 256],
}
```

| Function | Inputs (all private) | Outputs | Fails when |
|---|---|---|---|
| `send` | `to: address`, `lookup: [field; 2]`, `length: u16`, `body: [field; 32]` | `(Letter, Letter)`: one owned by `to`, one owned by the signer (the sender's copy) | `to` is the zero address; `lookup` is all zeros; `length` is 0 or above 992 |
| `send_page` | `to: address`, `lookup: [field; 2]`, `page: u8`, `pages: u8`, `length: u16`, `body: [field; 256]` | `Page` owned by `to` (no copy to the sender) | `to` is the zero address; `lookup` is all zeros; `pages` is 0 or above 16; `page` is not below `pages`; `length` is 0 or above 7,936 |
| `send_many` | `to: [address; 8]`, `lookup: [field; 2]`, `length: u16`, `body: [field; 32]` | 8 `Letter`s, one owned by each `to[i]`, and a ninth owned by the signer | any `to[i]` is the zero address; `lookup` is all zeros; `length` is 0 or above 992 |
| `hello` | `to: address`, `lookup: [field; 2]`, `length: u16`, `body: [field; 256]` | `(Hello, Hello)`: one owned by `to`, one owned by the signer (the sender's copy); both name the signer as `from` | `to` is the zero address; `lookup` is all zeros; `length` is 0 or above 7,936; the caller is not the signer (a program in the middle) |

```
record Hello {             // the first message of a conversation, the answer to it, or an application
    owner: address,
    from: address,         // the transaction's signer, set by the program
    lookup: [field; 2],
    length: u16,           // 1 to 7,936
    body: [field; 256],
}
```

- Nothing in a record's fields names its sender. A reader that needs to know who wrote must learn
  it from the envelope (only the two parties hold its key) or from what the wallet reports.
- A `Hello` is the one record that does: `hello` sets `from` to the transaction's signer
  (`std::ctx::signer()`), which no input chooses, and `hello` refuses any caller but the signer
  (`assert_eq(std::ctx::caller(), signer);`): a program in the middle is refused. Without that
  check any program could call `hello` from inside a function of its own, with a recipient and
  bytes its author chose, and the record would name whoever signed that transaction as the sender
  of a hello they never wrote (Shield shows the top-level program being signed, not the call
  inside it). Tested as deployed (a call from a program, through `testing/kalux_party_letters`
  and through `testing/kalux_party_claim`, a third-party program, are all refused), in a pass
  where the test program stands in for the signer (Tests), and with `leo run` on the committed
  program. The app sends the first message of a conversation, its answer and an application
  this way, and takes a hello as from a name only when `from` holds the name. The cost: the
  recipient keeps a record, made by this program, proving which account sent it, so it cannot be
  denied.
- `send_many` with fewer than eight recipients: the app fills the unused places with the
  signer's own address. Record owners are encrypted, so nothing on chain shows how many of the
  eight are real. Eight, not fifteen (16 outputs is the most a function may have): the measured
  fee of `send_many` is 0.0569 credits, close to eight single `send`s (8 x 0.0067 = 0.0537), so
  answering a few people costs little more than answering them one by one; fifteen places would
  make every short fan-out pay for fifteen.
- A long message: the app cuts the sealed bytes into pages of at most 7,936 bytes, sends each with
  `send_page` under one lookup id, and the reader joins them by `page` once it holds all `pages`.
  One page per transaction, one wallet approval each. The number of pages shows the message's
  size to within 7,936 bytes to anyone who can link the transactions (What is public).
- The program has no admin function, but it has an admin: the constructor is `@admin`, so the
  admin can upgrade it during the beta (The admin). An upgrade cannot change a function's inputs
  or outputs, but it can change what a function does with future letters, for example whom the
  sender's copy is given to. Letters already sent are records and do not change. The app's
  pinned-edition check is what notices an upgrade (K-09).

### Capacities, measured

Measured 2026-12-04 by deploying `kalux_letters_v1` to a local `leo devnode` (Leo 4.4.6) and
executing each function with every field at its largest value (31 bytes of 0xff) and the largest
lengths. The fee is what the transaction paid; the size is the transaction's execution size in
bytes, recovered from the fee (`size` up to 5,000 bytes, then `size² / 5000` microcredits; one
value fits each fee exactly).

| Function | Carries | Execution size | Fee (credits) |
|---|---|---|---|
| `send` | 992 bytes, two records | 5,792 bytes | 0.006709 |
| `send_page` | 7,936 bytes, one record | 21,241 bytes | 0.090236 |
| `send_many` | 992 bytes, nine records | 16,868 bytes | 0.056905 |

`hello` (added 2026-12-04) has not been executed on a devnode; its fee is not measured. It carries
as much as `send_page` and makes two records, so it will cost more than `send_page`. It can be
called only directly by the signing account, so no program can wrap it.

- **One short letter:** 992 bytes of sealed envelope. An envelope adds 29 bytes to the packed
  message (`packages/crypto`, `ENVELOPE_OVERHEAD`), so a packed message of up to 963 bytes fits.
- **One page:** 7,936 bytes. **The largest letter:** 16 pages, 126,976 bytes.
- **packages/crypto's largest message** (64 KiB before compression) seals to at most 65,566 bytes
  (`MAX_ENVELOPE_BYTES`). At worst (nothing compresses) that needs **9 pages** (8 x 7,936 =
  63,488 is too few; 9 x 7,936 = 71,424 is enough): 9 transactions, 9 approvals, about 0.81
  credits at today's fee rule.

### What it cannot do, and what the app must therefore do

There is no public state, so there is nothing on chain to count, rate-limit or moderate. Anyone
can send any record to any address, under any lookup id, with any bytes. A recipient's app must
tolerate junk from strangers: records under lookup ids it never made, bodies that do not open,
lengths that do not match, pages that never complete, the same page twice. It finds the records it
expects by their lookup id, opens them with the conversation's key, and ignores everything else.

## kalux_jobs_v1

The public job board. Postings are public on purpose. Nothing about an applicant ever touches this
program: an application is a sealed letter (`kalux_letters_v1`) to the posting's owner, sealed to
the hiring key the posting carries.

Since 2026-12-04 the hiring key is hybrid: the posting's `hiring_key` is its P-256 half, and the
`hiring_kems` mapping (`PostingKey => HiringKem`, `{ alg: u8, length: u16, words: [field; 51] }`)
holds its ML-KEM encapsulation key under the same key. `post` and `update` take it as one
more public input, `hiring_kem`, after `hiring_key`, and fail too unless it is `alg` 1 with
`length` exactly 1,184 (ML-KEM-768) or `alg` 2 with `length` exactly 1,568 (ML-KEM-1024, accepted
since 2026-12-04, deploy-once D4, so a later app can move to it without an upgrade). 51 fields
hold 1,581 bytes. The app seals applications with ML-KEM-768 only for now: it shows a posting
with an ML-KEM-1024 key and says applying to it is not open in this app yet, and refuses to seal
to it (`hiring_key_not_supported`). An
application is sent with `kalux_letters_v1`'s `hello`, so it names the applicant's account
(kalux_letters_v1, the bullet on `Hello`).

### Interface

Constants: `KIND_BUSINESS = 1u8` (kalux_names_v1's), statuses `OPEN = 1u8`, `CLOSED = 2u8`,
`REMOVED = 3u8`, `BLOCKS_PER_DAY = 28_800u32`, `MAX_DAYS = 30u8`, `BODY_BYTES = 1488u16`
(48 fields), settings keys `OPEN_CAP = 0u8` and `POSTING_FEE = 1u8`, `DEFAULT_OPEN_CAP = 25u64`,
`MAX_OPEN_CAP = 1000u64`, the hiring key's `KEM_ML_KEM_768 = 1u8` (`KEM_768_BYTES = 1184u16`) and
`KEM_ML_KEM_1024 = 2u8` (`KEM_1024_BYTES = 1568u16`), and the currencies `facts_ok` accepts,
`CURRENCY_NONE = 0u8` and `CURRENCY_USD_CENTS = 1u8`.

```
struct Facts {
    work_kind: u8,      // 1 full-time, 2 part-time, 3 seasonal, 4 contract, 5 temporary, 6 apprenticeship
    place: u8,          // 1 on site, 2 remote, 3 hybrid
    pay_type: u8,       // 0 not shown, 1 an hour, 2 a day, 3 a week, 4 a month, 5 a year, 6 for the whole job
    currency: u8,       // 0 none (exactly when pay_type is 0), 1 US dollars in cents; 2 USDCx and 3 to 255 held (refused)
    pay_min: u64,       // in the currency's smallest unit; 0 when pay_type is 0
    pay_max: u64,       // at least pay_min and at least 1 when pay_type is not 0; 0 when it is
    field_of_work: u8,  // 1 to 255
}

struct Posting {
    business: field,         // the business name (encoded as above), published by the posting
    business_key: field,     // its key in kalux_names_v1, computed from `business` by `post`
    poster: address,         // the account that posted it
    work_kind: u8, place: u8, pay_type: u8, currency: u8, pay_min: u64, pay_max: u64, field_of_work: u8,
    hiring_key: [field; 2],  // P-256 public key for this posting, packed
    posted_at: u32,
    updated_at: u32,
    expires_at: u32,         // expired from this height on
    status: u8,              // 1 open, 2 closed, 3 removed
}

struct Body { length: u16, words: [field; 48] }   // title, place and description, packed and compressed by the app
struct PostingKey { poster: address, id: field }  // a posting's key: its poster's account and the id the app chose
struct BusinessSlot { poster: address, index: u32 }

mapping postings:       PostingKey   => Posting  // (poster, id) => the posting
mapping bodies:         PostingKey   => Body     // (poster, id) => its body
mapping board_count:    u8           => u32      // 0u8 => how many postings were ever made
mapping board_at:       u32          => PostingKey // i => key of the i-th posting ever made, from 0
mapping business_count: address      => u32      // business account => how many it ever made
mapping business_at:    BusinessSlot => field    // (account, i) => id of its i-th posting; its key is (account, id)
mapping open_count:     address      => u32      // business account => its postings with status open
mapping settings:       u8           => u64      // OPEN_CAP (unset: 25), POSTING_FEE (unset: 0)
```

| Function | Inputs (all public) | Output | Who | Fails when |
|---|---|---|---|---|
| `post` | `posting_id: field`, `business: field`, `facts: Facts`, `hiring_key: [field; 2]`, `hiring_kem: HiringKem`, `days: u8`, `body: Body`, `valid_until: u32` | `Final` | The account that owns the business name in kalux_names_v1 | The block height is past `valid_until`; `posting_id` is 0; a fact out of range (with the currency: not 0 exactly when `pay_type` is 0, or not 1 when pay is shown); a bad key shape; a hiring KEM that is not `alg` 1 with 1,184 bytes or `alg` 2 with 1,568; `days` not 1 to 30; `body.length` not 1 to 1,488; the posting fee setting is not 0; `business` has a bit set above its 31 bytes; the caller does not own the name with `business`'s key, or it is not a business name (0 or any field that is not a registered name finds nothing); the caller already used the id; the caller already holds the cap of open postings |
| `update` | `posting_id: field`, `facts: Facts`, `hiring_key: [field; 2]`, `hiring_kem: HiringKem`, `days: u8`, `body: Body` | `Final` | The account that posted it, while it still owns the name | A fact out of range (the currency as in `post`); a bad key shape; a hiring KEM as in `post`; `days` not 1 to 30; `body.length` not 1 to 1,488; the caller has no posting with that id; it is not open, or has expired; the caller no longer owns the business name, or it is no longer a business name. It does not check `posting_id` against 0 (no posting has id 0, since `post` refuses it, so an id of 0 fails as no posting), the posting fee setting or the open-posting cap |
| `close` | `posting_id: field` | `Final` | The account that posted it | The caller has no posting with that id; it is not open (an expired open posting can be closed) |
| `remove` | `poster: address`, `posting_id: field` | `Final` | The admin, directly | Not a direct call from the admin; `poster` has no posting with that id; it is already removed |
| `set_open_cap` | `cap: u64` | `Final` | The admin, directly | Not a direct call from the admin; `cap` not 1 to 1,000 |
| `set_posting_fee` | `fee: u64` | `Final` | The admin, directly | Not a direct call from the admin |

- **The business name** is published by the posting, so `post` takes it in the clear and computes
  its key in the circuit exactly as kalux_names_v1 does (Encodings, "A name's key"); the
  ownership check in its on-chain code reads kalux_names_v1's `owner_of` and `info` by that key.
  The key is computed, never an input, so when a posting is posted or updated, its poster owns
  the name. After the poster releases the name, the posting still shows it until it is closed or
  expires, and the app marks it not held (A posting whose name changed hands). The posting keeps both the name (for the board) and the key (for `update`'s check and for
  readers). The name's form is not checked again in `post`: only a valid name can be registered,
  so any other field finds no owner.
- **The id** is chosen by the app (any non-zero field the account has not used yet), and it is the
  account's own: a posting's key is the poster's account and the id (`PostingKey`), and `update`
  and `close` build it from their caller. Two accounts may use the same id, and no account can
  take an id first to make another account's `post` fail. The app knows the key before the
  transaction lands, for example to work out the application lookup id.
- **The last block a post may land in** (`valid_until`, added 2026-12-04 before any deployment):
  the post is refused in a block above it. A transaction can wait to be included for as long as
  the network keeps it, and a post's fee is public with nothing spent that a second transaction
  could use up, so without a bound an app that lost Shield's answer could never know a post would
  not still land. With it, once the chain is past `valid_until` and the posting is not there,
  that post never landed and never will. The app sets it 1,200 blocks (an hour at 3 seconds a
  block, about 45 minutes at the pace measured on testnet) after the height it reads before
  asking Shield (`app/src/post/README.md`). `update` and `close` take no bound: nothing kept in
  the vault depends on whether they land.
- **Expiry**: `expires_at = height + days x 28,800`, so at most 30 days ahead. `update` sets it
  again from the height of the update, so a business keeps a posting up by updating it before it
  expires. An expired posting keeps status open until its owner closes it, and it **counts
  against the open-posting cap until then**; the app shows it as expired.
- **The hiring key's shape**: the first field's lowest byte is 0x02 or 0x03 and nothing is set
  above its 31 bytes; the second field holds at most 2 bytes.
- **The currency** (since 2026-12-04, deploy-once D5): `currency` is a code from one table shared
  with every program that shows money (`packages/core/src/currency.ts`): 0 none, 1 US dollars in
  cents, 2 USDCx in its smallest unit (six decimals), 3 to 255 held. `facts_ok` accepts 0 exactly
  when `pay_type` is 0, and 1 when pay is shown; it refuses 2 to 255. Code 2 is held until the
  app shows USDCx pay: an upgrade can widen `facts_ok` then without changing any input. The
  posting form offers US dollars only, and the board and the posting page name the currency.
  Kalux never moves the pay itself; the currency only says what the amounts are in.
- **Reading the board without a server**: read `board_count[0u8]`, then `board_at[n - 1]`,
  `board_at[n - 2]` and so on for newest first, a page at a time, and `postings[key]` and
  `bodies[key]` for each key. A business's own postings: `business_count[account]`, then
  `business_at[{ poster: account, index: i }]` for each id, and the key
  `{ poster: account, id: id }`. A business is found by name through kalux_names_v1's
  `owner_of`, read by the name's key.
- **A posting whose name changed hands**: postings stay under the account that made them. If a
  business releases its name and, after the hold, another account registers it, the old postings
  still say that name. The app shows a posting only while `owner_of[posting.business_key]` is
  `posting.poster`.
- **The open-posting cap**: 25 by default, **chosen here** as more than a small business holds
  open at once. The admin can set it from 1 to 1,000. It limits one account, not one person:
  names and accounts cost nothing in v1, so someone with many business accounts can hold 25 open
  postings with each (Known limits).
- **No fee in v1, deliberately.** Fee amounts and where fees go are open (`docs/plan/PLAN.md`, open
  decisions 1 to 3). The program imports no token program and moves no money. `settings[1u8]`
  (the posting fee) is 0 until the admin sets it, and `post` refuses to run unless it is 0, so an
  upgrade can add a paid path without changing `post`'s inputs. Until then, setting it to
  anything else stops new postings.

### Sizes and fees, measured

Leo's deployment summary for the local devnode deployment of 2026-12-04 (Leo 4.4.6), every
function's cost worked out by Leo from a run of it. `post` (with a 48-field body: every field is
stored whole, so the size does not depend on the bytes), `close`, `remove` and `set_open_cap`
were then executed on the devnode, each accepted with the fee below (The admin):

| Function | Execution cost (credits) | Of which storage | Of which on-chain work | Executed |
|---|---|---|---|---|
| `post` | 0.018770 | 0.006470 | 0.012300 | Yes |
| `update` | 0.014979 | 0.006153 | 0.008826 | No |
| `close` | 0.003749 | 0.001404 | 0.002345 | Yes |
| `remove` | 0.003908 | 0.001475 | 0.002433 | Yes |
| `set_open_cap` | 0.001775 | 0.001319 | 0.000456 | Yes |
| `set_posting_fee` | 0.001781 | 0.001325 | 0.000456 | No |

A posting's body holds 1,488 bytes after packing and compression.

**The table is from before names became keys.** After it, measured on 2026-12-04 by the review of
this change (Leo 4.4.6, a local devnode, the development account as admin in a copy): `post` paid
0.019023 credits, and `leo synthesize` gives `post` 202,621 constraints and `update` 48,074.
`post` hashes the business name with SHA3-256 in its circuit and stores one more field
(`business_key`). The compiled program is 43.94 KB (it was 21.97 KB). The other functions were not
executed again.

## kalux_listings_v1

The directory of business listings. A listing is what a business says about itself: a packed body
(headline, area, description, written by the app) and whether it is taking clients. Listings are
public on purpose, like postings.

### Interface

Constants: `KIND_BUSINESS = 1u8` (kalux_names_v1's), statuses `LISTED = 1u8`, `WITHDRAWN = 2u8`,
`REMOVED = 3u8`, `BODY_BYTES = 1488u16` (48 fields), `NAME_KEY_TAG` (kalux_names_v1's, as bytes),
settings keys `OPEN_CAP = 0u8` and `LISTING_FEE = 1u8`, `DEFAULT_OPEN_CAP = 5u64`,
`MAX_OPEN_CAP = 100u64`.

```
struct Listing {
    business: field,        // the business name (encoded as above), published by the listing
    business_key: field,    // its key in kalux_names_v1, computed from `business` by `publish`
    poster: address,        // the account that published it
    field_of_work: u8,      // copied from the name's entry in kalux_names_v1 by `publish`
    taking_clients: bool,
    listed_at: u32,
    updated_at: u32,
    status: u8,             // 1 listed, 2 withdrawn, 3 removed
}

struct Body { length: u16, words: [field; 48] }
struct ListingKey { poster: address, id: field }
struct BusinessSlot { poster: address, index: u32 }
struct FieldSlot { field_of_work: u8, index: u32 }

mapping listings:       ListingKey   => Listing
mapping bodies:         ListingKey   => Body
mapping board_count:    u8           => u32         // 0u8 => how many listings were ever published
mapping board_at:       u32          => ListingKey  // i => key of the i-th, from 0
mapping field_count:    u8           => u32         // field of work => how many were ever published in it
mapping field_at:       FieldSlot    => ListingKey  // (field, i) => key of the i-th in that field
mapping business_count: address      => u32         // account => how many it ever published
mapping business_at:    BusinessSlot => field       // (account, i) => id of its i-th listing
mapping open_count:     address      => u32         // account => its listings with status listed
mapping settings:       u8           => u64         // OPEN_CAP (unset: 5), LISTING_FEE (unset: 0)
```

| Function | Inputs (all public) | Who | Fails when |
|---|---|---|---|
| `publish` | `listing_id: field`, `business: field`, `taking_clients: bool`, `body: Body` | The account that owns the business name | `listing_id` is 0; `body.length` not 1 to 1,488; `business` has a bit set above its 31 bytes; the listing fee setting is not 0; the caller does not own the name with `business`'s key (0, or any field that is not a registered name, finds nothing); the name is not a business name; the caller already used the id; the caller already holds the cap of listed listings |
| `update` | `listing_id: field`, `taking_clients: bool`, `body: Body` | The account that published it, while it still owns the name | `body.length` not 1 to 1,488; the caller has no listing with that id; it is not listed; the caller no longer owns the name, or it is no longer a business name; the name's field of work is no longer the listing's |
| `withdraw` | `listing_id: field` | The account that published it (it need not still own the name) | No listing with that id; it is not listed |
| `remove` | `poster: address`, `listing_id: field` | The admin, directly | Not a direct call from the admin; no such listing; already removed |
| `set_open_cap` | `cap: u64` | The admin, directly | Not a direct call from the admin; `cap` not 1 to 100 |
| `set_listing_fee` | `fee: u64` | The admin, directly | Not a direct call from the admin |

- **The business name** is taken in the clear and hashed in the circuit, exactly as `kalux_jobs_v1`
  does; the ownership check reads kalux_names_v1's `owner_of` and `info` by that key.
- **The field of work is not an input** (**chosen here**): `publish` copies it from the name's
  entry in kalux_names_v1, so a listing starts in the field its business registered. A business
  that releases its name and takes it back in another field leaves its old listings listed under
  the old field until it withdraws them; the app hides them (below). `update` refuses if that
  field has changed (it can change only if the name was released and registered again);
  `test_hop_keeps_old` records the case.
- **Ids** are per account, as for postings: the key is the poster's account and the id.
- **The cap** counts listings with status listed, 5 per account by default (**chosen here**: a
  business needs few), settable from 1 to 100. `withdraw` and `remove` free a place. Like the
  posting cap, it limits one account, not one person (Known limits).
- **No expiry.** A listing stays listed until its owner withdraws it or the admin removes it. The
  app shows a listing only while `owner_of[listing.business_key]` is `listing.poster` and
  `info[listing.business_key].field_of_work` is `listing.field_of_work` (the chain package's
  `readListing` returns `held` only then).
- **No fee in v1**, as in `kalux_jobs_v1`: `publish` runs only while `settings[LISTING_FEE]` is 0.
- **Reading the directory**: `board_count[0u8]` and `board_at[i]` for every listing,
  `field_count[f]` and `field_at[{f, i}]` for one field of work, `business_count[account]` and
  `business_at[{account, i}]` for one business, then `listings[key]` and `bodies[key]`.

## kalux_requests_v1

Customers' requests for work, one field of work each, and businesses' sealed answers.

### What "only one field of work can read" can mean without a server

Slice 11 asks for a request only one field of work can read. To seal a request's words to "the
businesses in field 7", every such business would need a key nobody else has. Without a server
there is nobody to hand that key out, and anybody can register a business name in any field for
free, so anybody who wants the key can become a holder of it. A request sealed that way would be
readable by whoever chose to register in that field, while the page claimed it was private (K-04).
So this program does not claim it. What it builds instead:

| Property | Built | How |
|---|---|---|
| A request is listed in exactly one field of work | Yes | `post` takes one field; the per-field index has it once |
| Only businesses in that field can answer | Yes, on chain | `answer` reads the caller's own name (`name_of`, then `info`) and requires a business name in the request's field. This sorts answers by field; it does not keep anyone out: a business name in any field is free, and a business can move its name to another field at once (release, then register it again), so one account can answer in every field (`test_answer_two_fields_hop`) |
| Nothing names the customer | Yes, with one limit | The customer's account is never an input and never stored. A request is keyed by its id, a hash of a secret the customer's vault keeps; `post` and `close` take the secret as a private input. The transaction still shows who paid its fee when the fee is public. The app must send `post` and `close` with a private fee (packages/wallet FeeChoice "private") and must not fall back to a public one; a fee Shield sponsors names Shield's payer instead |
| Only the customer can close it | Yes | `close` takes the same secret and recomputes the id in its circuit |
| Answers are readable only by the customer | Yes, in the app (#31), not on chain | The request carries a public answer key made for it alone (sized for a hybrid key up to P-256 and ML-KEM-1024). The app makes it as P-256 and ML-KEM-768 together, and the business's app seals its answer to it, bound to the key of the answering business's name, so a reply copied from another business does not open (`app/src/requests/README.md`). The program stores whatever bytes it is given and checks none of this |
| A request's words are readable only by its field | **No** | Anyone who reads the chain can read a request's body. The app shows a request only on its field's board, and must tell the customer before posting that the words are public and keep anything that names them out of the body; details go in a conversation after a business answers |
| Which business answered which request is hidden | **No** | The answering account and its name's key are stored with each answer |

### Interface

Constants: `KIND_BUSINESS = 1u8`, statuses `OPEN = 1u8`, `CLOSED = 2u8`, `REMOVED = 3u8`,
`BLOCKS_PER_DAY = 28_800u32`, `MAX_DAYS = 30u8`, `BODY_BYTES = 1488u16` (48 fields),
`MIN_KEY_BYTES = 33u16`, `KEY_BYTES = 1612u16` (52 fields), `REPLY_BYTES = 2976u16` (96 fields),
`REQUEST_ID_TAG` (`KALUX::REQUEST_ID::v1` as 21 bytes), settings key `REQUEST_FEE = 0u8`.

```
struct Request {
    field_of_work: u8,   // 1 to 255: the one field whose businesses may answer
    posted_at: u32,
    updated_at: u32,
    expires_at: u32,     // no answer from this height on
    status: u8,          // 1 open, 2 closed, 3 removed
}

struct Body      { length: u16, words: [field; 48] }   // title, area, description, packed by the app
struct AnswerKey { length: u16, words: [field; 52] }   // the public key answers are sealed to
struct Reply     { length: u16, words: [field; 96] }   // an answer's sealed bytes
struct Answer    { business_key: field, answered_at: u32, length: u16, words: [field; 96] }
struct AnswerRef  { request: field, business: address }
struct AnswerSlot { request: field, index: u32 }
struct FieldSlot  { field_of_work: u8, index: u32 }

mapping requests:     field      => Request    // request id => the request
mapping bodies:       field      => Body
mapping answer_keys:  field      => AnswerKey
mapping board_count:  u8         => u32        // 0u8 => how many requests were ever posted
mapping board_at:     u32        => field      // i => id of the i-th
mapping field_count:  u8         => u32
mapping field_at:     FieldSlot  => field
mapping answers:      AnswerRef  => Answer     // (request, business account) => its answer
mapping answer_count: field      => u32        // request id => how many answers it got
mapping answer_at:    AnswerSlot => address    // (request, i) => the account of its i-th answer
mapping settings:     u8         => u64        // REQUEST_FEE (unset: 0)
```

A request's id: the first 31 bytes of SHA3-256(`REQUEST_ID_TAG` || the secret's 31 bytes,
little-endian), read as a little-endian number, as kalux_names_v1 makes a name's key. The secret is
a field from 1 to 2^248 - 1 (31 random bytes); anything else fails. The chain package's
`requestId` computes the same, and the tests hold two vectors on both sides.

| Function | Inputs | Who | Fails when |
|---|---|---|---|
| `post` | `private secret: field`, `public field_of_work: u8`, `public answer_key: AnswerKey`, `public days: u8`, `public body: Body` | Anyone | The secret is 0 or has a bit set above its 31 bytes; `field_of_work` is 0; `answer_key.length` not 33 to 1,612; `days` not 1 to 30; `body.length` not 1 to 1,488; the request fee setting is not 0; a request with that id exists |
| `close` | `private secret: field` | Whoever holds the secret | The secret is 0 or too wide; no request with its id; it is not open (an expired open request can be closed) |
| `answer` | `public request: field`, `public reply: Reply` | An account holding a business name in the request's field | `reply.length` not 1 to 2,976; no such request; it is not open; the height is at or past `expires_at`; the caller holds no name; its name is not a business's; its field is not the request's; it already answered this request |
| `remove` | `public request: field` | The admin, directly | Not a direct call from the admin; no such request; already removed |
| `set_request_fee` | `public fee: u64` | The admin, directly | Not a direct call from the admin |

- **Sizes.** The answer key holds 1,612 bytes: one algorithm byte, a compressed P-256 key (33) and
  an ML-KEM-1024 encapsulation key (1,568) are 1,602, with 10 to spare. The program checks only
  the length (33 to 1,612); the layout is the app's. The app sends crypto's hybrid offer with
  ML-KEM-768: 1 + 33 + 1,184 = 1,218 bytes. A reply holds 2,976 bytes: for example an ML-KEM-1024
  ciphertext (1,568) and 1,408 bytes of sealed message. The app's reply is the hybrid answer with
  ML-KEM-768 (1,122 bytes) and then the sealed envelope.
- **Expiry**: `expires_at = height + days x 28,800`; nothing extends it. An expired request takes no
  answers and keeps status open until the customer closes it; the app shows it as expired.
- **One answer per account per request.** Answers are never edited or removed: after `remove`
  nobody can answer or close the request, and the answers already given stay stored.
- **No fee in v1**: `post` runs only while `settings[REQUEST_FEE]` is 0. Decision 2 (a one-cent fee
  on requests) would add a public payment, and a public fee names the account that paid it; a paid
  path has to keep that in mind.

## kalux_cards_v1

The card each account gets, shown on its profile. One public entry per name key: the account that
issued it, the height it was issued at (where the account's time on this app counts from) and
whether its holder shows it. The picture is never stored; the app draws it from the name and the
height. Nothing counts anything an account does (K-03, decision 7).

```
struct Card { holder: address, issued_at: u32, shown: bool }

mapping cards: field => Card   // name key => the card
```

| Function | Inputs (all public) | Who | Fails when |
|---|---|---|---|
| `issue` | `shown: bool` | Any account holding a name | The caller holds no name (`name_of[caller]` unset); the card for its name is already the caller's |
| `set_shown` | `shown: bool` | The card's holder, while it holds the name | The caller holds no name; there is no card for its name; the card is not the caller's; the card is already as asked |

- **No name is an input** (**chosen here**): both functions read the caller's own key from
  kalux_names_v1's `name_of`, so a person's name never appears in a transaction, and only the
  account that holds a name can issue or switch its card.
- **A name that changes hands**: the card stays under the key and still names the old holder. The
  new holder's `issue` replaces it with a card of its own. An account that releases its name and
  takes it back keeps its first card and height. The app draws a card only while it is shown and
  `owner_of[key]` (kalux_names_v1) is its holder.
- **Hiding is not erasing.** `set_shown(false)` asks every honest app not to draw the card; the
  issue is a public transaction and stays in the chain's history.
- No admin function, no fee, no money. The constructor is `@admin`, so the admin can upgrade it
  during the beta.

## kalux_opportunities_v1

The public board of business-to-business opportunities: work to subcontract, capacity to offer,
supplies wanted or offered, a partnership, a referral. An opportunity is public on purpose, posted
under a business name its poster owns, as a job posting is. Nothing about a business that responds
ever touches this program: a response is one signed `hello` (`kalux_letters_v1`) to the
opportunity's poster, its words sealed to the hybrid response key the opportunity carries. So
there is no `respond` function, no response is stored and none is counted. No money moves here
(`docs/plan/PLAN.md`, decision 17): the program imports no token program.

### Interface

Constants: `KIND_BUSINESS = 1u8` (kalux_names_v1's), statuses `OPEN = 1u8`, `CLOSED = 2u8`,
`REMOVED = 3u8`, `BLOCKS_PER_DAY = 28_800u32`, `MAX_DAYS = 30u8`, `BODY_BYTES = 1488u16`
(48 fields), `KEM_ML_KEM_768 = 1u8` with `KEM_768_BYTES = 1184u16`, `KEM_ML_KEM_1024 = 2u8` with
`KEM_1024_BYTES = 1568u16`, `CURRENCY_NONE = 0u8`, `CURRENCY_USD = 1u8`, `NAME_KEY_TAG`
(kalux_names_v1's, as bytes), settings keys `OPEN_CAP = 0u8` and `OPPORTUNITY_FEE = 1u8`,
`DEFAULT_OPEN_CAP = 10u64`, `MAX_OPEN_CAP = 1000u64`.

```
struct Facts {               // what `update` may change; the field of work is not in it
    kind: u8,        // 1 subcontracting, 2 supply, 3 partnership, 4 referral, 5 other
    direction: u8,   // 1 offering, 2 seeking
    place: u8,       // 1 on site, 2 remote, 3 either
    value_type: u8,  // 0 not shown, 1 for the whole job, 2 an hour, 3 a month, 4 a year, 5 a unit
    currency: u8,    // 0 when no value is shown; 1 US dollars, in cents; 2 to 255 held
    value_min: u64,  // in the currency's smallest unit; 0 when no value is shown
    value_max: u64,  // at least value_min and at least 1 when a value is shown; 0 when not
}

struct Opportunity {
    business: field,          // the poster's business name (encoded as above), published by the opportunity
    business_key: field,      // its key in kalux_names_v1, computed from `business` by `post`
    poster: address,          // the account that posted it
    kind: u8, direction: u8, place: u8, value_type: u8, currency: u8, value_min: u64, value_max: u64,
    field_of_work: u8,        // 0 any field, or 1 to 255; set by `post` and never changed
    response_key: [field; 2], // the P-256 half of the response key, packed (33 bytes)
    posted_at: u32,
    updated_at: u32,
    expires_at: u32,          // expired from this height on
    status: u8,               // 1 open, 2 closed, 3 removed
}

struct ResponseKem { alg: u8, length: u16, words: [field; 51] }   // the ML-KEM half; kalux_jobs_v1's HiringKem layout
struct Body { length: u16, words: [field; 48] }                   // title, area and description, packed by the app
struct OpportunityKey { poster: address, id: field }              // its poster's account and the id the app chose
struct BusinessSlot { poster: address, index: u32 }
struct FieldSlot { field_of_work: u8, index: u32 }

mapping opportunities:  OpportunityKey => Opportunity     // (poster, id) => the opportunity
mapping bodies:         OpportunityKey => Body            // (poster, id) => its body
mapping response_kems:  OpportunityKey => ResponseKem     // (poster, id) => the ML-KEM half of its response key
mapping board_count:    u8             => u32             // 0u8 => how many opportunities were ever posted
mapping board_at:       u32            => OpportunityKey  // i => key of the i-th, from 0
mapping field_count:    u8             => u32             // field of work (0 = any) => how many were ever posted for it
mapping field_at:       FieldSlot      => OpportunityKey  // (field, i) => key of the i-th posted for that field
mapping business_count: address        => u32             // business account => how many it ever posted
mapping business_at:    BusinessSlot   => field           // (account, i) => id of its i-th; its key is (account, id)
mapping open_count:     address        => u32             // business account => its opportunities with status open
mapping settings:       u8             => u64             // OPEN_CAP (unset: 10), OPPORTUNITY_FEE (unset: 0)
```

| Function | Inputs (all public) | Output | Who | Fails when |
|---|---|---|---|---|
| `post` | `id: field`, `business: field`, `field_of_work: u8`, `facts: Facts`, `response_key: [field; 2]`, `response_kem: ResponseKem`, `days: u8`, `body: Body`, `valid_until: u32` | `Final` | The account that owns the business name in kalux_names_v1, signing for itself | The caller is not the signer (a program in the middle); `id` is 0; a fact out of range (below); a bad P-256 key shape; `response_kem` is not algorithm 1 with length 1,184 or algorithm 2 with length 1,568; `days` not 1 to 30; `body.length` not 1 to 1,488; `business` has a bit set above its 31 bytes; the block height is past `valid_until`; the opportunity fee setting is not 0; the caller does not own the name with `business`'s key, or it is not a business name (0, a person's name, a released or reserved name, or any field that is not a registered name finds nothing); the caller already used the id; the caller already holds the cap of open opportunities |
| `update` | `id: field`, `facts: Facts`, `response_key: [field; 2]`, `response_kem: ResponseKem`, `days: u8`, `body: Body`, `valid_until: u32` | `Final` | The account that posted it, signing for itself, while it still owns the name | The caller is not the signer; a fact out of range; a bad key shape or ML-KEM half; `days` not 1 to 30; `body.length` not 1 to 1,488; the caller has no opportunity with that id (another account's is not found, and neither is id 0); the block height is past `valid_until`; it is not open, or has expired; the caller no longer owns the business name, or it is no longer a business name. It does not check the fee setting or the cap |
| `close` | `id: field`, `valid_until: u32` | `Final` | The account that posted it (it need not still own the name) | The caller has no opportunity with that id; the block height is past `valid_until`; it is not open (an expired open one can be closed) |
| `remove` | `poster: address`, `id: field` | `Final` | The admin, directly | Not a direct call from the admin; `poster` has no opportunity with that id; it is already removed |
| `set_open_cap` | `cap: u64` | `Final` | The admin, directly | Not a direct call from the admin; `cap` not 1 to 1,000 |
| `set_opportunity_fee` | `fee: u64` | `Final` | The admin, directly | Not a direct call from the admin |

- **The facts** (`facts_ok`): `kind` 1 to 5; `direction` 1 or 2; `place` 1 to 3. A value is either
  not shown (`value_type` 0, `currency` 0, both amounts 0) or shown (`value_type` 1 to 5,
  `currency` 1, `value_max` at least `value_min` and at least 1).
- **The currency** is the one code table `kalux_jobs_v1` shares (`docs/plan/PLAN.md`, decision 21): 0 none,
  required when no value is shown; 1 US dollars, in cents; 2 USDCx, in its smallest unit, held;
  3 to 255 held. Only 0 and 1 are accepted today. The member is in `Facts` now because an upgrade
  can widen the check and can never change an input.
- **The field of work** is an input of `post` alone, outside `Facts`, and any `u8`: 0 means open
  to businesses of any field and is indexed under field 0; 1 to 255 are the app's list. `update`
  has no field input, so an opportunity never moves to another field's index; a business that
  wants another field closes and posts again. The field is a filter for readers, not a gate: the
  poster's own field does not limit which field it posts for, and nothing here limits who
  responds.
- **Only an account posts.** `post` and `update` hold
  `assert_eq(std::ctx::caller(), std::ctx::signer());`, as `kalux_letters_v1`'s `hello` does, so a
  program in the middle is refused even when it owns a business name. Responses go to the poster's
  address as private records, and a program's address has no view key, so nobody could read the
  responses to a program's opportunity. `close` takes any caller; no program can have anything to
  close. `kalux_jobs_v1` has no such check.
- **The response key** is hybrid, as a posting's hiring key: `response_key` is its P-256 half
  (first field's lowest byte 0x02 or 0x03 and nothing above its 31 bytes; at most 2 bytes in the
  second field; not checked to be on the curve), and `response_kems` holds its ML-KEM half under
  the same key. `update` may replace both halves; the chain keeps only the new key, so the
  poster's app must keep every key an opportunity ever had to open responses sealed to an old one.
- **The last block a call may land in** (`valid_until`): `post`, `update` and `close` each take
  it and are refused in a block above it. Here, unlike `kalux_jobs_v1` (whose `update` and
  `close` take no bound), all three need it. A signed call that did not land stays valid for as
  long as its checks would pass, and anyone who kept it (a node, the proving service) can send it
  again. Without a bound, an old `update` could land after a newer one and put back older words
  and an older response key, the one case `update` exists to end (a key that leaked); an old
  `close` could close for good an opportunity its poster decided to keep. With the bound, once
  the chain is past `valid_until` that call never lands. Until then it still can, in any order
  with a newer one: the app sets `valid_until` 1,200 blocks (an hour at 3 seconds a block, about
  45 minutes at the pace measured on testnet) ahead, sends no second change to an opportunity
  while an earlier one may still land, and reads the chain's key after
  `valid_until` before it tells anyone which key is current. Found in review on a local devnode
  (2026-12-06) with the text before the bound: a kept `update` landed 21 blocks after a newer one
  and replaced its key. The bound itself is tested only at its far sides (0, 3 and the highest
  `u32`), since a test cannot pick its height; on that devnode a `post` bounded at 241 landing in
  242 was rejected and one bounded at 243 landing in 243 accepted, and `update` and `close` hold
  the same line.
- **The business name, the id and expiry** work exactly as in `kalux_jobs_v1` (above): the name
  in the clear and its key computed in the circuit; ids per account;
  `expires_at = height + days x 28,800`, set again by `update`; an expired opportunity keeps
  status open and counts against the cap until its poster closes it.
- **The cap**: 10 open opportunities per account by default (a business holds fewer open
  opportunities than job postings), settable by the admin from 1 to 1,000. It limits one account,
  not one owner (Known limits).
- **No fee in v1.** `settings[1u8]` (the opportunity fee) is 0 until the admin sets it, and `post`
  refuses to run unless it is 0, so an upgrade can add a paid path to posting without changing
  `post`'s inputs. Responding is never charged here: it does not touch this program.
- **Reading the board without a server**: `board_count[0u8]` and `board_at[i]` for every
  opportunity; `field_count[f]` and `field_at[{f, i}]` for one field, where a reader showing field
  n merges it with field 0; `business_count[account]` and `business_at[{account, i}]` for one
  business; then `opportunities[key]`, `bodies[key]` and `response_kems[key]`. The app shows an
  opportunity only while `owner_of[opportunity.business_key]` (kalux_names_v1) is
  `opportunity.poster`.

### Sizes, measured

`leo build` and `leo synthesize` (Leo 4.4.6, 2026-12-06). The compiled program is 46.14 KB
(47,243 bytes of Aleo instructions).

| Function | Constraints | Variables |
|---|---|---|
| `post` | 238,294 | 278,999 |
| `update` | 82,746 | 103,046 |
| `close` | 13,313 | 18,374 |
| `remove` | 13,299 | 18,377 |
| `set_open_cap` | 11,447 | 16,918 |
| `set_opportunity_fee` | 11,318 | 16,884 |
| All | 370,417 | 452,598 |

The committed text has not been deployed, even on a local devnode, so it has no measured fee.
The text before `update` and `close` took `valid_until` (45.91 KB, 369,387 constraints) was
deployed on a local devnode in review on 2026-12-06: deployment 31.803869 credits; `post`
0.040229, `remove` 0.004141, `set_open_cap` 0.001793 and `set_opportunity_fee` 0.001807 credits a
call, four functions whose text has not changed since; `update` 0.034327 and `close` 0.003982,
each before its one more input. In that run the owner's direct `remove`, `set_open_cap` and
`set_opportunity_fee` were accepted and a second account's rejected; an `update` landing at
`expires_at` was rejected and a `close` after it accepted.

`post` hashes the business name with SHA3-256 in its circuit and takes the 51-field ML-KEM half
and the 48-field body as public inputs.

## kalux_marks_v1

Business marks (`docs/plan/PLAN.md`, Later, "a verified business mark"; decided 2026-12-04). A mark is a
public statement by a **marker**, an account the admin adds, that at a given block it checked some
facts about the business account that holds a name, or for which the admin keeps it
(`kalux_names_v1` `reserve_for`). It says what was checked, never more. The holder accepts it on
chain before the app shows it. No fee, no fee setting, no money; nothing here moves funds.

```
struct Mark {
    holder: address,     // the account the mark is for
    by: address,         // the marker that made it
    checks: u8,          // bits, below
    domain_len: u16,     // 0 when neither domain bit is set; else 4 to 253
    domain: [field; 9],  // the domain, lowercase ASCII, packed bytes (Encodings); 0 past the length
    evidence: field,     // the salted commitment to the marker's record; never 0
    marked_at: u32,      // block height
    expires_at: u32,     // marked_at + days * 28,800
    accepted_at: u32,    // 0 until the holder accepts it
    ended_at: u32,       // 0 while it stands; the height it was ended
    ended_by: address,   // the zero address while it stands; else who ended it
}
struct Marker { added_at: u32, void_from: u32 }  // void_from = 4294967295 while trusted

mapping marks:   field   => Mark     // name key => its latest mark
mapping markers: address => Marker   // marker account => when added, and from when its marks are void
```

**Check bits.** The app knows 1 (the business's website, `https://<domain>/.well-known/kalux.txt`,
names this account), 2 (the DNS TXT record `_kalux.<domain>` names it), 4 (the marker judged the
domain the organisation's own) and 8 (a business with this name is in a public business register).
The program requires at least one bit; bit 4 only with bit 1 or 2; bits 1 and 2 only with a domain,
and a domain only with bit 1 or 2. It accepts any other bit (16 to 128), so a new kind of check
needs no upgrade; the app shows no mark holding a bit it does not know.

**The evidence commitment** is the first 31 bytes of SHA3-256("KALUX::MARK_EVIDENCE::v1" || a
32-byte random salt || the record), read as a field like a name key. The record (what the marker
saw, how it read it, the business's contact) stays in the marker's own vault; the program checks
only that the commitment is not 0.

| Function | Inputs (all public) | Who | Fails when |
|---|---|---|---|
| `add_marker` | `marker: address` | The admin, directly | Not a direct call from the admin; `marker` is the zero address; `markers` already holds it, trusted or retired (an address is added once, ever) |
| `retire_marker` | `marker: address`, `void_from: u32` | The admin, directly | Not a direct call from the admin; `marker` was never added; `void_from` is not below the stored one (it only moves earlier); `void_from` is above the current height |
| `mark` | `key: field`, `account: address`, `checks: u8`, `domain_len: u16`, `domain: [field; 9]`, `evidence: field`, `days: u16` | A trusted marker, signing for itself | The caller is not the signer; the caller is not a trusted marker (`void_from` not MAX, or never added); `account` is the caller; `key` 0; `account` the zero address; `evidence` 0; `days` 0 or above 400; the check-bit rules; `domain_len` 1 to 3 or above 253; a domain field past the length's fields not 0. On chain: the key is held and not by `account` as a business name, or nobody holds it and `reserved_for[key]` is not `account`; `account_kind[account]` is person; the key's mark has not ended, has not expired, was made by another marker who is still trusted, and the caller is not the admin |
| `unmark` | `key: field` | A trusted marker, signing for itself | The caller is not the signer; not a trusted marker; no mark for the key; it already ended, by an end that counts (below); it was made by another marker who is still trusted, and the caller is not the admin |
| `accept_mark` | `checks: u8`, `domain_len: u16`, `domain: [field; 9]`, `evidence: field`: what the holder read in the mark | The mark's holder, signing for itself | The caller is not the signer; it holds no name (`name_of[caller]`); its name is not a business name; no mark for its key; the mark's holder is another account; the mark's `checks`, `domain_len`, `domain` or `evidence` is not the input's; it is already accepted, ended (by any end, one that does not count included), or expired (height at or above `expires_at`) |
| `drop_mark` | none | The mark's holder, any caller | It holds no name; no mark for its key; the mark's holder is another account; it already ended, by an end that counts (below) |

- **Signing for itself** (**chosen here**, from the design): `mark`, `unmark` and `accept_mark` read
  the caller in one line and require it to equal `std::ctx::signer()`. A program is never a signer,
  so no program can mark or accept, even one the admin adds by mistake, and a name a program holds
  can never show a mark. `drop_mark` has no such check (the design's table lists none): it can only
  end the caller's own mark, which harms nobody.
- **The admin** is `std::ctx::program_owner()`. To mark or end at all it must add itself as a
  marker; as the admin it may then also end or replace another trusted marker's mark. So a stolen
  marker key can mark keys with no standing mark, and end or replace its own marks and retired
  markers', never a standing mark of another trusted marker.
- **A renewal is a new mark**: the same marker marks the key again, `accepted_at` goes back to 0,
  and the holder accepts again.
- **The holder accepts what it read** (decided 2026-12-06, after review; the design had no
  inputs): `accept_mark` takes the mark's `checks`, `domain_len`, `domain` and `evidence` as the
  holder's app read them, and the mark in the mapping must hold exactly those. A marker can
  replace its own mark at any time, so without this a marker, or a stolen marker key, could put
  another domain in the mark after the holder read it and before the accept landed, and the
  holder would have accepted a domain it never saw. With it that accept fails. The inputs repeat
  what is already public. They do not include the marker, the days or the heights: a mark
  replaced by one with the same checks, domain and evidence is accepted.
- **An end records only who ended it**: `ended_by` is the holder when the holder ended it, by
  `drop_mark` or, if the holder is itself a trusted marker, by `unmark`; otherwise a marker ended
  it. No reason is public; it is in the marker's evidence record.
- **An end that does not count** (decided 2026-12-06, after review): an end made by a marker, not
  the holder, whose `void_from` is at or below the end's height (`ended_at`). The admin makes it so
  by retiring that marker from a height at or below the end, which is what it does when a marker
  key was stolen and used to end marks. The app ignores such an end, so the mark can show again;
  `unmark` and `drop_mark` therefore take the mark as not ended, and a trusted marker (by
  `unmark`'s other rules) or the holder can end it. `accept_mark` does not: a mark ended before
  its holder accepted it stays unaccepted, and needs a new mark. `mark`'s rule for replacing a
  mark needs no such case, since an ended mark can always be replaced.
- **Retirement is permanent and reaches back**: `retire_marker` voids every mark and end the marker
  made at or after `void_from`, with no write to `marks`; the app reads `markers` for that. A
  retired marker's marks can be ended or replaced by any trusted marker.
- **Nothing here decides whether a mark shows.** Expiry, a name changing hands, a retired marker and
  an end by a key after it was voided all happen without a write to `marks`. The app shows a mark
  only when its own rules (`markStanding`, packages/chain, slice M2) say so: accepted, not ended
  (or ended by a voided marker), before `expires_at`, the shown account the holder and the current
  owner of a business name, its marker trusted at `marked_at`, every bit known and the domain one
  the app could have written.
- **No name is an input** of the holder's functions: the key is read from `name_of[caller]`. `mark`
  takes the key, never the name; the marker's app computes it from the name in the business's token.

### How it is tested

Four `leo test` passes and one `leo run` pass (`run_tests.py`; Tests):

- **As deployed** (`tests/`, `signer_tests/`): every admin, marker and holder call made by a test
  program or through `kalux_party_marks` is refused. As deployed no marker can be added from a test,
  so these calls would fail on chain too; the run-directly pass shows the caller check is what
  refuses them.
- **The admin's functions** (`admin_tests/`): the admin check reads the signer, in this program and
  in `kalux_names_v1`'s copy.
- **Markers and holders** (`marker_tests/`): `MARKER_LINE` reads the signer
  when the caller is a test program of `marker_tests/` (so the test program's calls are the
  admin's), `MARKER_CHECK` also lets `kalux_party_marks` and `kalux_party_marks_two` through (two
  markers that are not the admin), and `HOLDER_CHECK` also lets the test programs and those two
  through (holders). One file runs as a throwaway signer that is never a marker. The admin check
  reads the signer in `kalux_names_v1`'s copy, as in the admin pass; in this program's copy it
  reads the signer only when the caller is one of the test programs (`ADMIN_LINE_MARKER`), so an
  admin call sent through `kalux_party_marks` keeps that program as its caller. That is how
  `retire_marker`'s admin check is tested with a marker in place: as deployed no marker exists,
  so there every `retire_marker` fails for want of one, whatever the admin check does.
- **A mark at its expiry** (`expiry_tests/`): a test is one height, so none can wait for a mark to
  expire. This pass is the marker pass with one more line changed in the copy: the day
  (`const BLOCKS_PER_DAY: u32 = 28_800u32;`) becomes 0 blocks, so a mark expires at the height it
  is made. Then `accept_mark` is refused (the height is not below `expires_at`), another trusted
  marker may replace the mark, and `unmark` and `drop_mark` still end it. The runner fails unless
  it finds the day's line exactly once.
- **Run directly**: `leo run` on the committed program shows `mark`, `unmark` and `accept_mark`
  passing their circuits for the signer and refused by `assert.eq self.caller self.signer` through
  `kalux_party_marks`; `drop_mark` passes through it.

## kalux_credentials_v1

A business's word about work a person did for it, or a licence or skill it stands behind: a
credential. The words, the person and their account stay off chain; this program holds one public
entry per credential so that a reader who is shown some of the words can check that the account
holding a business name issued it, and whether it has since replaced or withdrawn it. The design
is Joshua's choices of 2026-12-04 (issuer public, business names only, the worker asks first, no
fee setting, signer only).

```
struct CredentialKey { issuer: address, id: field }
struct Credential    { issuer_key: field,  // the key of the business name the issuer held at issue
                       status: u8,         // 1 active, 2 replaced, 3 withdrawn
                       issued_at: u32,
                       changed_at: u32 }   // the height of the last status change

mapping credentials: CredentialKey => Credential
```

| Function | Inputs (all public) | Output | Who | Fails when |
|---|---|---|---|---|
| `issue` | `id: field` | `Final` | An account holding a business name, signing its own transaction | The caller is not the signer (a program in the middle); `id` is 0; the signer holds no name (`name_of[signer]` unset); the name is not a business's (`info[key].kind` is not 1); the signer already used the id, active, replaced or withdrawn. Stores `{ issuer_key: key, status: 1, issued_at: h, changed_at: h }` under `{ issuer: signer, id }` |
| `revoke` | `id: field`, `why: u8` | `Final` | The account that issued it, signing its own transaction | The caller is not the signer; `why` is not 2 (replaced) or 3 (withdrawn); the signer has no credential with that id (id 0 included: none is ever issued); it is not active. Sets `status` to `why` and `changed_at` to the height; `issuer_key` and `issued_at` stay. The signer need not still hold the name |

- **The id is opaque** (as designed): the app computes it in the browser as the
  first 31 bytes of `taggedHash(KALUX::CREDENTIAL_ID::v1, the issuer's address text, the holder
  commitment, the facts' root)`, read as a little-endian integer, so it is below 2^248. The program
  checks only that it is not 0. An id a reader cannot recompute never matches, so only the issuer
  loses by sending one. The holder commitment is `taggedHash(KALUX::CREDENTIAL_HOLDER::v1, the
  worker's address text, lock)`, with `lock = taggedHash(KALUX::CREDENTIAL_SECRET::v1, the
  worker's 32-byte secret)`. The business gets the lock in the worker's request, never the
  secret, and its app computes the commitment itself for the account it is talking to. The three
  tags are in `packages/crypto` and the formulas in `packages/core/src/credential_id.ts` (#48).
- **Signer only.** Both functions start with `let issuer: address = std::ctx::caller();` and
  `assert_eq(issuer, std::ctx::signer());`. So an entry always sits under an account a wallet
  signed for, never under a program, and no program can issue or revoke on an account's behalf.
- **Keyed by the issuer**, so no account can take an id first under another account, two issuers
  may use the same id, and only the issuing account can ever change an entry's status. A later
  holder of the same name (after the 365-day hold) is another account and cannot revoke it.
- **The name is checked at issue** in the on-chain code (`name_of`, then `info`); reading a
  mapping is not a call, so each function is one program call. The entry keeps the key the issuer
  held then, so a reader can hash the business name it was given and compare. Releasing the name
  later leaves the entry as it was.
- **Two reasons only.** `why` is 2 (a corrected or updated credential follows, such as an end
  date) or 3 (withdrawn). No free reason: a public reason beside a guessable worker could say
  something about that person. A revoke is final; nothing sets a credential back to active.
- No admin function, no fee and no fee setting, no money, no records, no counters (K-03). The
  constructor is `@admin`, so the admin can upgrade it during the beta.

### Checked on a local devnode

`leo test` cannot tell `issued_at` from `changed_at` after a revoke: every call in a test sees
one height (Tests). A `revoke` that writes the current height over `issued_at`, and one that
leaves `changed_at` as it was, each pass all three passes (both tried in a copy, 2026-12-06).
What checks the two heights is a run on a local devnode, made by the review of this program on
2026-12-06: Leo 4.4.6, the committed program with the development account as admin in a copy,
each call a transaction an account signed (the commands are under The admin, "Direct calls
only").

| Signed by | Call | Leo's result | Read afterwards |
|---|---|---|---|
| The development account, holding a business name | `issue(5field)`, in block 30 | Transaction accepted | `credentials[{ issuer, 5field }]` = `{ issuer_key: the name's key, status: 1u8, issued_at: 30u32, changed_at: 30u32 }` |
| The same account | `revoke(5field, 2u8)`, 8 blocks later | Transaction accepted | `status: 2u8, issued_at: 30u32, changed_at: 38u32`: the issue's height kept, the revoke's recorded |
| The same account | `issue` and `revoke` through `kalux_party_credentials`, deployed there for this | Refused by `assert.eq self.caller self.signer` | |

The devnode's log of that run also shows the chain rejecting a second `revoke` of an id, an
`issue` of an id already used, an `issue` from an account with no name and from one holding a
name that is not a business's, and a `revoke` from an account that had not issued the id. Fees
are under Deployment sizes, measured.

## kalux_reviews_v1

Reviews from an account that accepted a job offer from the business (the reviews design of
2026-12-04, slice R1, with Joshua's answers of the same day: R-1 A, R-5 A, R-6 A, R-8 A, R-9 A, R-11 A, R-12 A,
R-13 B, R-14 A), and the job offers that come before them, with the private hand-off an
accepted offer gives each side (`docs/architecture/HANDOFF.md`, part 3; slice H2). Kalux never
moves money for a job: there is no payment path here. The ticket is minted when the acceptor
accepts (signs) the business's offer, and so are the two hand-off records a partner app would make
its agreement from; the partner side is being built, and no partner app takes a hand-off yet.

**Changed for the hand-off (2026-12-16, slice H2), before any deployment.** `offer` takes four
more private inputs, the kind, the terms hash, the partner id and a spare `ext`, and the offer id
binds all of them; `extend` (new, no on-chain code) moves an offer's deadline later with a private
slip; `accept` takes the onward account and mints `JobAccepted` (wider) and `Accepted` (new) beside
the ticket; `accept_extended` (new) accepts with a slip; `add_partner` and `retire_partner` (new,
admin) keep the `partners` list. `review`, `revise`, `withdraw`, `reply`, the admin's removals, the
review mappings and the job id are as they were.

**Changed after its review (2026-12-06), before any deployment, where the design had it
otherwise.** Both change a function's inputs, which no upgrade can do later:

- *The job id is made at acceptance, with a salt from the customer.* In the design the business
  alone fixed the job id (its nonce, the customer, itself), so a business that sent a later offer
  to the same customer with a nonce it had used before gave the new job the old job's id; the
  customer could accept it and the ticket could never be used. Now `offer` computes an **offer
  id** and `accept` takes a private `salt` and computes the **job id** from the offer id and
  that salt. The ticket and `JobAccepted` carry both.
- *The offer's deadline is no longer public* (R-5 A said `accept` publishes only the deadline, a
  whole day). A reader could pair a review with the acceptances that carried the same deadline,
  and while few offers share a day that is one transaction and so the acceptance's exact height,
  which R-5 A set out to hide; and nothing held a deadline to a whole day. Now `accept` and
  `review` each take a public `valid_until`, the last block the call may land in, as
  `kalux_jobs_v1`'s `post` does; the circuit checks it against the deadline or the end of the
  review window, which stay private.

### What "a real customer" can mean on a public chain

Names are free, so any check of the form "the reviewer holds a name" or "the reviewer is another
account" costs a cheater nothing. What the program builds, and what it does not:

| Property | Built | How |
|---|---|---|
| A review traces back to an act of the business itself | Yes | Only `offer` makes a `JobOffer`, and it sets `business` to its caller, which must be the signer. A stranger the business never sent an offer to cannot review it |
| The business cannot hold back or cancel a review once its offer is accepted | Yes, with a fresh salt | `accept` mints the `ReviewTicket` to the customer in the same transaction; no function cancels a ticket or an offer (R-12 A). The ticket's job id is computed in `accept` from the offer id and the customer's salt, so an offer that repeats an earlier offer's nonce still gets a job id of its own (`test_later_job_same_nonce`). The customer's app must make the salt at random for each acceptance: the same offer id with the same salt is the same job id, and its second review is refused |
| The business cannot review itself from its own account | Yes | `offer` refuses `to` equal to the business (the signer) |
| The business cannot review itself from other accounts | **No** | One other account can accept any number of offers, and its reviews cannot be told apart from different customers' reviews |
| Some work was done, or money changed hands | **No** | Accepting comes before any work; a stranger who talks the business into an offer can review it for 365 days of 28,800 blocks after the deadline (about 265 days at 2.18 s) whether or not work follows |
| The customer is not named | Yes, with limits | The customer's account is never an input of on-chain code and never stored; each review sits under its own job id. The business knows it, Shield's proving service sees it when it proves, a partner app either side opens its account in can work it out from the records, and timing can point to it (What is public) |
| One review per job | Yes | `reviews` is keyed by the job id, for good (a withdrawn or removed review keeps its id taken), and the ticket is spent |
| A person's account is never reviewed | Yes, on chain | `review` requires `account_kind[business]` to be business (R-8 A) |
| Reviews follow the account, not the name | Yes | They are indexed by the business account, whose kind is for good; releasing or changing the name does not shed them |

### Interface

Constants: `KIND_BUSINESS = 1u8`, statuses `SHOWN = 1u8`, `WITHDRAWN = 2u8`, `REMOVED = 3u8`,
`REVIEW_WINDOW = 10,512,000` blocks (365 days), `MAX_ACCEPT_BY = 4,284,455,295`
(4,294,967,295 - `REVIEW_WINDOW`), `TEXT_BYTES = 992u16` (32 fields), `MAX_REVISIONS = 1u8`,
`OFFER_ID_TAG` (`KALUX::OFFER_ID::v1`, its 19 ASCII bytes read as a little-endian number),
`JOB_ID_TAG` (`KALUX::JOB_ID::v1`, its 17 bytes read the same way), `HANDOFF_TAG`
(`KALUX::HANDOFF::v1`, its 18 bytes read the same way; `programs/tags.py` reproduces all three),
settings key `OFFER_FEE = 0u8`, the kinds of offer `OFFER_JOB = 1u8` (a business to a worker),
`OFFER_CUSTOMER_WORK = 2u8` (to a customer), `OFFER_BUSINESS = 3u8` (to another business), and a
partner's status `PARTNER_ACTIVE = 1u8`, `PARTNER_RETIRED = 2u8`.

```
record JobOffer     { owner, business: address, offer_id: field, accept_by: u32, about: [field; 2], kind: u8, terms: field, partner: u16, ext: field }  // to the acceptor
record OfferCopy    { owner, to: address, offer_id: field, accept_by: u32, about: [field; 2], kind: u8, terms: field, partner: u16, ext: field }        // to the business
record Extension    { owner, business: address, offer_id: field, accept_by: u32 }                     // to the acceptor: a slip
record ReviewTicket { owner, business: address, offer_id: field, job: field, accept_by: u32 }         // to the acceptor
record JobAccepted  { owner, offer_id: field, job: field, onward: address, kind: u8, terms: field, partner: u16, handoff: field, accept_by: u32, ext: field }  // to the business
record Accepted     { owner, business: address, offer_id: field, kind: u8, terms: field, partner: u16, handoff: field, accept_by: u32, ext: field }  // to the onward account
record Authored     { owner, job: field, revision: u8 }                                               // to the author

struct OfferSeed   { tag: field, nonce: field, to: address, business: address, about: [field; 2], kind: u8, terms: field, partner: u16, ext: field }
struct JobSeed     { tag: field, offer_id: field, salt: field }
struct HandoffSeed { tag: field, offer_id: field, salt: field, partner: u16 }

struct Review { business: address, reviewed_at: u32, updated_at: u32, revision: u8, status: u8, stars: u8, tags: u8 }
struct Text   { length: u16, words: [field; 32] }
struct Reply  { revision: u8, replied_at: u32, status: u8, length: u16, words: [field; 32] }
struct Slot   { business: address, index: u32 }

mapping reviews:        field   => Review   // job id => its review (one per job)
mapping texts:          field   => Text     // job id => the review's words
mapping replies:        field   => Reply    // job id => the business's reply
mapping business_count: address => u32      // business account => reviews ever written about it
mapping business_at:    Slot    => field    // (business account, i) => job id of its i-th review
mapping settings:       u8      => u64      // OFFER_FEE (unset: 0)
mapping partners:       u16     => u8       // partner id => 1 active, 2 retired (unset: never added)
```

A review's status: 1 shown, 2 withdrawn by its author, 3 removed by the admin. A reply's: 1 shown,
2 hidden with its review, 3 removed by the admin.

Three values, all hashes computed in a circuit. No app computes them: each side reads them from
its records. The vectors of `docs/architecture/HANDOFF.md`, part 3, are reproduced by `leo run` in
`run_tests.py` (`RUN_CASES`).

- **An offer id** is `Poseidon2::hash_to_field(OfferSeed { tag: OFFER_ID_TAG, nonce, to, business,
  about, kind, terms, partner, ext })`, a hash of everything the offer says but its deadline,
  computed in `offer`, where `nonce` is 31 random bytes the business's app keeps in its vault. It
  is in every record of the program but `Authored`, and never public. `to` and `business` keep
  two offers to different accounts from sharing an id (so a business cannot aim one offer id at a
  customer and at a second account of its own); the nonce keeps anyone from guessing it. Two
  `JobOffer` records with one offer id say the same thing to the same account, but perhaps for
  the deadline: they are one offer sent twice, and a slip of one fits the other. The same nonce
  with other terms, another kind, another partner or another `about` is another offer id, so a
  slip made for one offer fits no offer that repeats its nonce with other words. The deadline is
  left out because `extend` moves it. Vector: the development account's offer to
  `aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e`, nonce 1, about `[5, 6]`,
  kind 1, terms 7, partner 1, ext 0, at any deadline:
  4789406928350222026576190517900899091729473532562865541202801203123680007546; with kind 3 and
  partner 0: 6214954155848722596794230187838650348808838216177528721872684698236008541910.
- **A job id** is `Poseidon2::hash_to_field(JobSeed { tag: JOB_ID_TAG, offer_id, salt })`, computed
  in `accept`, where `salt` is a field the customer's app makes at random for that acceptance.
  It is the key of `reviews`, `texts` and `replies`, so it is public once the review is written.
  It is in `ReviewTicket`, `JobAccepted` (how the business learns which review is which job's,
  beside the `offer_id` that ties it to its offer) and `Authored`. Neither party alone decides
  it: only the acceptor holds a `JobOffer` with that offer id, and only the acceptor chooses the
  salt. Nobody else can test "was this review written by account X": that takes the offer id and
  the acceptor's salt. The offer id is also in the hand-off records, so a partner app may hold
  it; the salt is in no record. Vector: offer id 42, salt 11:
  1007147596968686612292308277191498622892254344920810329600999833975213885214.
- **A hand-off value** is `Poseidon2::hash_to_field(HandoffSeed { tag: HANDOFF_TAG, offer_id,
  salt, partner })`, computed in `accept` and `accept_extended` from the same offer id and salt
  as the job id, with the partner id. It is in `JobAccepted` and `Accepted`, never public. The tag
  differs from the job id's, so a review, which makes the job id public, cannot be matched to a
  hand-off value without the offer id and the salt. Vector: offer id 42, salt 11, partner 1:
  1504842731326826015442021835462365573717257937773414786561182812262553851474; partner 2:
  5525852553302835511858454873586227058816930020962469411524814897197025870503. Both acceptances
  give the same values.

**Chosen here:** Poseidon2, the cheaper of the two hashes Leo 4.4.6 offers for `hash_to_field` on
a struct: `offer` is 78,303 constraints with Poseidon2 and 82,681 with BHP256, `accept` 84,790
and 86,781 (all measured, `leo synthesize`, 2026-12-06).

| Function | Inputs | Outputs | Who | Fails when |
|---|---|---|---|---|
| `offer` | `private to: address`, `private nonce: field`, `private accept_by: u32`, `private about: [field; 2]`, `private kind: u8`, `private terms: field`, `private partner: u16`, `private ext: field` | `JobOffer` to `to`, `OfferCopy` to the business, `Final` (no arguments) | The business, directly | Not a direct call; `to` is the zero address or the business itself; `accept_by` above `MAX_ACCEPT_BY`; `kind` not 1 to 3; `terms` is 0; `ext` is not 0; the nonce is 0 or has a bit above its 31 bytes; on chain: the offer fee setting is not 0. `partner` is not checked (the list is the apps' to read) |
| `extend` | `copy: OfferCopy`, `private accept_by: u32` | `Extension` to `copy.to`, a new `OfferCopy` to the business, the same but for `accept_by`; no `Final` | The copy's owner (the business), directly | Not a direct call; the record is not the signer's, or was spent; `accept_by` not later than `copy.accept_by`, or above `MAX_ACCEPT_BY`. Reads no height (so it also revives an offer past its deadline) and not the offer fee setting |
| `accept` | `offer: JobOffer`, `private salt: field`, `private onward: address`, `public valid_until: u32` | `ReviewTicket` to the acceptor, `JobAccepted` to `offer.business`, `Accepted` to `onward`, each with `offer.accept_by`; `Final` taking only `valid_until` | The offer's owner, directly | Not a direct call; the record is not the signer's (the network refuses it), or was spent; `onward` is the zero address or `offer.business`; `valid_until` is past `accept_by`; on chain: the height is past `valid_until` |
| `accept_extended` | `offer: JobOffer`, `slip: Extension`, `private salt: field`, `private onward: address`, `public valid_until: u32` | The same three records as `accept`, each with `slip.accept_by`; `Final` taking only `valid_until` | The owner of both records, directly | As `accept`; and the slip is for another offer id, from another business, or not later than `offer.accept_by`; `valid_until` is past `slip.accept_by` |
| `review` | `ticket: ReviewTicket`, `public stars: u8`, `public tags: u8`, `public text: Text`, `public valid_until: u32` | `Authored` (revision 0) to the author, `Final` | The ticket's owner, directly | Not a direct call; stars not 1 to 5; text over 992 bytes; `valid_until` is past `accept_by + REVIEW_WINDOW`; on chain: the height is past `valid_until`; the job has a review already (shown, withdrawn or removed); `account_kind[business]` is unset or not business |
| `revise` | `authored: Authored`, `public stars`, `public tags`, `public text` | `Authored` (revision 1), `Final` | The author, directly | As `review` for the fields; `authored.revision` is already 1; on chain: the review is not shown; it was revised already |
| `withdraw` | `authored: Authored` | `Final` | The author, directly | Not a direct call; on chain: the review is not shown (withdrawn or removed). Sets status 2, clears the words, stars and tags; hides and clears the reply |
| `reply` | `public job: field`, `public text: Text` | `Final` | The business account the review is about, directly | Not a direct call; text empty or over 992 bytes; on chain: no review; the review is not shown; the caller is not `review.business`; a reply to this revision exists already, shown or removed by the admin |
| `remove` | `public job: field` | `Final` | The admin, directly | Not a direct call from the admin; no review; already removed. Sets status 3, clears as `withdraw` does |
| `remove_reply` | `public job: field` | `Final` | The admin, directly | Not a direct call from the admin; no reply; already removed. Sets its status 3 and clears its words |
| `set_offer_fee` | `public fee: u64` | `Final` | The admin, directly | Not a direct call from the admin. Any value but 0 stops new offers, as `set_request_fee` stops requests; not `extend` or an acceptance of an offer already made |
| `add_partner` | `public id: u16` | `Final` | The admin, directly | Not a direct call from the admin; `id` is 0; `partners` has an entry for `id` (active or retired: an id is added once, ever). Sets it to 1 |
| `retire_partner` | `public id: u16` | `Final` | The admin, directly | Not a direct call from the admin; `partners[id]` is not 1. Sets it to 2, for good |

- **Direct calls only.** Every function a person signs starts with
  `assert_eq(std::ctx::caller(), std::ctx::signer());`, eight in all: `offer`, `extend`, `accept`,
  `accept_extended`, `review`, `revise`, `withdraw`, `reply`. The business is the caller of `offer`
  and `reply`, which that line makes the signer, so a program the business signs for something
  else cannot make offers or replies in its name. The acceptor is the owner of the record spent
  (only its owner can spend it), and so is the business of the `OfferCopy` `extend` spends; the
  same line keeps a program either signs from spending their records. For `reply` the line is a
  second guard: a program in the middle is never the review's business anyway.
- **The hand-off records.** Each acceptance mints three records whatever the partner id, 0
  included, so the chain shows no difference between an offer with a partner and one without.
  `onward` is the account the acceptor names to take the hand-off to the partner app: its own by
  default, never the zero address or the business. `Accepted` carries no job id and no member
  naming the acceptor, and is its own record so that writing a review, which spends the ticket,
  does not use up the hand-off. Neither hand-off record is spent by any function. The program
  checks no account kinds; the apps do (`docs/architecture/HANDOFF.md`, part 5).
- **Deadlines.** The business cannot withdraw an offer or shorten its deadline; it can extend it,
  any number of times, each time with a slip. `extend` does not read the block height, and nothing
  on chain stops it after an acceptance (an acceptance does not spend the `OfferCopy`): such a slip
  fits nothing unless the same offer landed twice. `accept_extended` takes exactly one unspent slip
  for this offer from this business, later than the offer's own deadline; an older slip still
  works until its own, earlier deadline. The same offer signed again with another deadline is a
  second copy with the same offer id, each acceptable to its own deadline; a slip fits any copy
  whose deadline is earlier than the slip's.
- **The partner list** (`partners`) is the admin's, one entry per partner app, nothing per offer,
  per acceptance or per account. `offer` does not read it: the apps do (part 9 of the hand-off).
- **No fee in v1** (R-13 B): `offer`'s on-chain code takes no arguments and only checks that
  `settings[OFFER_FEE]` is 0, so the setting is a stop switch for new offers and nothing new
  becomes public. `extend` and the acceptances do not read it. A paid path would come by an
  upgrade that changes the logic inside `offer`.
- **The deadline** (`accept_by`) is private: it is in the offer, its copy, each slip, the ticket
  and the two hand-off records, and never an argument of on-chain code. The ticket's is the
  deadline the acceptance used, the slip's after `accept_extended`, so the review window then runs
  from the slip's. The app picks a whole number of days, 1 to 365 (part 5 of the hand-off); the
  program checks only the overflow bound and takes any height (`test_deadline_any_height`), which
  no longer shows.
- **The last block a call may land in** (`valid_until`, on `accept`, `accept_extended` and
  `review`): a public height the acceptor's app names. The circuit holds it to the deadline the
  acceptance uses (`accept`, `accept_extended`) or to `accept_by + REVIEW_WINDOW` (`review`), and
  the on-chain code refuses once the height is past
  it, so an acceptance still lands by the deadline and a review inside its window, and neither
  bound is shown. The app names a block a fixed number ahead of the height it reads (1,200, about
  45 minutes at the pace measured on testnet, 2.18 seconds a block on 2026-12-08), as it does for `kalux_jobs_v1`'s `post`, and refuses before Shield is asked once that
  block would not be below the bound, so it never names the bound. As with `post`, once the chain is past
  `valid_until` a call that has not landed never will, so the page can say "This offer can no
  longer be accepted" for certain.
- **The same offer twice to the same acceptor** (the same nonce and the same words) gives the
  same offer id twice. Both offers can be
  accepted. With a salt of its own, each acceptance has its own job id and both reviews go in
  (`test_same_nonce_same_customer`; also when the second offer comes after the first job was
  reviewed, `test_later_job_same_nonce`, or its review withdrawn,
  `test_later_job_after_withdrawal`). With the same salt both tickets carry the same job id and
  the second review is refused (`test_review_job_twice_fails`), also after the first was
  withdrawn (`test_rereview_withdrawn_fails`): that is the customer's app's doing, not the
  business's.
- **A text's length is not tied to its words.** `length` is checked against 992 and nothing more,
  so a review or a reply can carry bytes past its length, and a rating alone (length 0) can carry
  words (`test_words_past_length_kept`). They are public like the rest. A reader shows the first
  `length` bytes only; a later upgrade can add the check, since it changes no input.
- **One reply per revision, for good**: a reply the admin removed still counts as the reply to
  that revision (`test_rereply_removed_fails`); the business can reply again once the review is
  revised (`test_reply_after_removed_reply`).
- **Withdrawal and removal** clear the mappings, never the chain's history. A reply the admin
  removed keeps status 3 when its review is withdrawn or removed. The index keeps the job id, so a
  reader counts a withdrawn or removed review as left out.
- **An upgrade** (R-14 A, `@admin`) can change the logic inside every function, including what a
  ticket already issued allows; it cannot change their inputs or outputs.

### How the direct calls are tested

In `leo test` every call comes from a test program, so as deployed every function above refuses
every call (`tests/`, `signer_tests/`). `run_tests.py` adds a pass of its own for each program in
`DIRECT_FUNCTIONS`, against a copy in which the line above, found exactly eight times, also lets the
test programs of the folder being run and `kalux_party_reviews` call (`DIRECT_STAND_IN`): they
stand in for accounts that sign for themselves. In that pass the test program and
`kalux_party_reviews` are the business accounts, and the signer, the development account, is the
customer, whose calls the test program makes for it (only the signer can spend the records it
owns). `kalux_relay_reviews`, a program in the middle, is never a stand-in, so it is refused there
too. The admin's functions run the same way, with the admin check also reading the signer when
the caller is one of `admin_tests/`' test programs and the caller otherwise (`ADMIN_LINE_MARKER`,
as in `kalux_marks_v1`'s), so an admin call through `kalux_party_reviews` is refused by the admin
check while the owner signs. `retire_partner` needs an id that was added, and only the owner can
add one, so a pass of its own, the retire pass (`admin_retire_tests/`, `RETIRE_LINES`), runs on the
admin pass's copy with `add_partner`'s admin check removed, found exactly once there: a signer who
is not the owner adds an id, and `retire_partner`'s admin check alone refuses its retiring it,
beside the same two calls signed by the owner, which work. And `leo run`, on the program as committed, runs `offer` directly
(the development account signs; the `JobOffer` names it as `business`) and through
`kalux_relay_reviews` (refused by `assert.eq self.caller self.signer`).

In `leo test` the business is a test program, so no test can spend its `OfferCopy`, and a test is
one transaction signed by one account. So `extend` and `accept_extended` run in a third pass, the
extension pass (`extension_tests/`), on the direct-call copy with two more lines of `offer`
changed, each found exactly once there (`EXTENSION_LINES`): the business is the signer, and an
offer to oneself is let through. The signer is then business and acceptor, and one test offers,
extends and accepts. Every must-fail test there stands beside a passing twin that differs by the
one input under test.

`leo run` also shows what a call hands to its on-chain code, which `leo test` cannot read. The
runner (`DIRECT_PUBLIC`) runs `accept`, `accept_extended` and `review` on hand-written records
with deadlines of 403,201 and 806,401 and fails unless each acceptance's on-chain arguments are
exactly `[valid_until]` and `review`'s are `valid_until`, the job id, the business account, the
stars, the tags and the text, with the deadlines, the salt and the offer id nowhere among them.
From the built program it reads the public shape (`PUBLIC_SHAPE`): `offer` hands its on-chain code
nothing, `extend` has no on-chain code, each acceptance hands exactly `valid_until`, no input of
the four is public but `valid_until`, and they make 2, 2, 3 and 3 records whatever the partner id.
`programs/tags.py` reproduces the three domain tags from their bytes. And `RUN_CASES` runs each
function of the hand-off with hand-written records, the committed program unchanged: the vectors
of the offer id, the job id and the hand-off value (part 3 of `docs/architecture/HANDOFF.md`) must
come out as written, and each refusal must come from the instruction named, which the runner
finds at the index Leo reports in the built program (`assert.neq onward offer.business`), or from
the network because a record is not the signer's, or, through `kalux_relay_reviews`, from the
caller check of the function named. That is how a refusal that needs two accounts, a slip or a
copy of another business's, is shown: `leo test` has one signer.

Where each refusal by caller is proven. As deployed no review can exist (`offer` refuses every
call in `leo test`), so `tests/` shows the caller check alone only for `offer`, `set_offer_fee`
and `add_partner`; its calls to `reply`, `remove` and `remove_reply` are on a job with no review,
and its two to `retire_partner` on an id that was never added, so they would be refused anyway. With a review and a reply in place: `reply` through
`kalux_relay_reviews` (`test_reply_relayed_fails`), and `remove` and `remove_reply` from a
program in the middle while the program's owner signs, in the direct-call pass, where the admin
check is as committed (`test_remove_in_the_middle_fails`, `test_remove_reply_middle_fails`,
`test_remove_party_middle_fails`, `test_reply_removal_party_fails`, with the control
`test_review_and_reply_exist`). `add_partner` and `retire_partner` through `kalux_party_reviews`
while the owner signs, with the id active, in the admin pass (`test_add_party_fails`,
`test_retire_party_fails` in `admin_tests/test_reviews_partners.leo`). Another signer is refused
in the admin pass (`admin_tests/test_reviews_admin_other.leo`), and for `retire_partner`, with the
id active, in the retire pass (`admin_retire_tests/test_reviews_retire_other.leo`).

## Deployment sizes, measured

`python3 -I programs/measure.py --leo <path to leo 4.4.6>` runs `leo build` and `leo synthesize`
for every program as committed, `kalux_letters_v1` first, one at a time, in a temporary copy, and
sums the constraints and variables of every key a deployment carries: one per function and one
translation key per record. It fails over any limit below, and when a function or a record has no
key, so nothing skipped passes as small. It marks a sum at 90% of a limit or more as near.
`--self-test` checks the checks without Leo, with cases that must fail. CI's `leo` job runs both and
writes the tables to the run's summary. `--write-readme` regenerates the section between the
two marker lines below; nothing else in this file is generated. CI runs the measurement with
`--check-readme`, which fails when that section's rows differ from the new counts.
A full run took 751 seconds on 4 cores on 2026-12-07, `kalux_letters_v1` alone 407 of them,
and that program's synthesis peaked at about 11.4 GB of memory.

### The limits

The network checks a deployment against limits written in snarkVM. Testnet passed
`ConsensusVersion::V23` at height 22,079,000 on 2026-11-30 (the block's own
timestamp; it read 22,303,664 on 2026-12-07; v4.13.1 stops at V22). Every snarkVM release that
knows V23 has the four limits below: v5.0.0-rc.1
(commit `d861c382`, 2026-11-25), v5.0.0 (tag `v5.0.0`, commit `33ed5c81`, 2026-12-01, which
snarkOS v5.0.0 pins exactly) and v5.1.0-rc.1 (commit `4cd94986`, pinned by snarkOS v5.1.0-rc.1,
2026-12-04). Which one the validators run cannot be read from the explorer. Files and lines are
v5.0.0's:

| Limit | Value | Where it is written | Where it is checked |
|---|---|---|---|
| Constraints, all keys of one deployment | 4,194,304 (`1 << 22`) | `console/network/src/lib.rs:202`, `MAX_DEPLOYMENT_CONSTRAINTS_V2`, from V19 | `synthesizer/process/src/stack/deploy.rs:257-275`, on `num_combined_constraints()` (functions plus record translations, `ledger/block/src/transaction/deployment/mod.rs:258`) |
| Variables, all keys of one deployment | 4,194,304 (`1 << 22`) | `console/network/src/lib.rs:199`, `MAX_DEPLOYMENT_VARIABLES_V2`, from V19 | The same lines, on `num_combined_variables()` (`deployment/mod.rs:219`): the number at the end of each verifying key's bytes, which is what `leo synthesize` reports as "Variables" (checked on `kalux_cards_v1`'s two keys, 2026-12-07) |
| Program size | 2,048,000 bytes | `console/network/src/lib.rs:271-275`, `MAX_PROGRAM_SIZE`, from V16 | `synthesizer/program/src/lib.rs:1257-1271`, `check_program_size`, on the length of the program's text |
| Deployment transaction | 2,304,000 bytes | `console/network/src/lib.rs:321-325`, `MAX_TRANSACTION_SIZE`, from V16 | Estimated here, not measured: a deployment transaction needs a key to build. The estimate is snarkVM's own formula for this limit (`lib.rs:318-319`): 2,367 + program size + (673 + 58) x (functions + records) |

The counts come from the snarkVM inside Leo 4.4.6 (4.12.0). A deployment carries the counts its
deploying Leo synthesized, so measure again with the Leo that will deploy if it is not 4.4.6.
`leo build` reports a program's size as KB of 1,024 bytes against "2000.00 KB", the same limit.
Two things the script does not check: the size of each plaintext type (bounded at deployment
since V20, and destinations since V23), and V24, which snarkVM v5.1.0-rc.1 schedules on testnet
at height 22,366,000 (about 2026-12-08 at 2.2 seconds a block): from it, a deployment in a
block inside a freeze window voted into `aleo_protocol_controls.aleo/freeze[0u8]` (start <=
height < end, at most 201,600 blocks) is rejected and its fee charged.

<!-- measure.py: begin (generated by `python3 -I programs/measure.py --write-readme`; do not edit by hand) -->

Measured 2026-12-16 with `programs/measure.py` (leo 4.4.6 (fcbebc7 HEAD) features=[noconfig]; `leo build` and `leo synthesize`, the programs as committed). Limits from snarkVM v5.0.0, the same in every release that knows V23 (v5.0.0-rc.1 to v5.1.0-rc.1); where each is written is in "The limits" above, in programs/README.md. Run time: 665 seconds for 10 programs.

| Program | Program size (bytes) | Deployment, estimated (bytes) | Functions, records | Constraints | Of 4,194,304 | Variables | Of 4,194,304 |
|---|---|---|---|---|---|---|---|
| `kalux_letters_v1` | 4,511 | 11,995 | 4, 3 | 4,011,253 | 95.6% | 4,190,393 | 99.9% |
| `kalux_names_v1` | 69,735 | 79,412 | 10, 0 | 441,901 | 10.5% | 556,598 | 13.3% |
| `kalux_jobs_v1` | 46,114 | 52,867 | 6, 0 | 367,822 | 8.8% | 446,917 | 10.7% |
| `kalux_listings_v1` | 28,510 | 35,263 | 6, 0 | 293,144 | 7.0% | 348,018 | 8.3% |
| `kalux_requests_v1` | 27,590 | 33,612 | 5, 0 | 498,050 | 11.9% | 571,682 | 13.6% |
| `kalux_cards_v1` | 1,328 | 5,157 | 2, 0 | 22,500 | 0.5% | 31,681 | 0.8% |
| `kalux_opportunities_v1` | 47,243 | 53,996 | 6, 0 | 370,417 | 8.8% | 452,598 | 10.8% |
| `kalux_marks_v1` | 8,671 | 15,424 | 6, 0 | 88,320 | 2.1% | 118,371 | 2.8% |
| `kalux_credentials_v1` | 1,679 | 5,508 | 2, 0 | 25,081 | 0.6% | 35,004 | 0.8% |
| `kalux_reviews_v1` | 15,343 | 32,330 | 13, 7 | 948,268 | 22.6% | 1,161,703 | 27.7% |

The program size limit is 2,048,000 bytes, the deployment transaction limit 2,304,000 bytes; the largest program here is 69,735 bytes (3.4% of its limit).

**Within 10% of a limit:**

- kalux_letters_v1: constraints 4,011,253 is 95.6% of the limit of 4,194,304 (183,051 to spare)
- kalux_letters_v1: variables 4,190,393 is 99.9% of the limit of 4,194,304 (3,911 to spare)

Constraints and variables of every key a deployment carries (a function's, or a record's translation key):

| Program | Key | Kind | Constraints | Variables |
|---|---|---|---|---|
| `kalux_letters_v1` | `send` | function | 219,966 | 236,166 |
| `kalux_letters_v1` | `send_page` | function | 765,924 | 791,282 |
| `kalux_letters_v1` | `send_many` | function | 863,598 | 917,243 |
| `kalux_letters_v1` | `hello` | function | 1,346,114 | 1,381,612 |
| `kalux_letters_v1` | `Letter` | record | 62,882 | 69,948 |
| `kalux_letters_v1` | `Page` | record | 376,272 | 396,994 |
| `kalux_letters_v1` | `Hello` | record | 376,497 | 397,148 |
| `kalux_names_v1` | `register` | function | 168,744 | 206,168 |
| `kalux_names_v1` | `release` | function | 10,766 | 15,312 |
| `kalux_names_v1` | `reserve` | function | 11,769 | 16,357 |
| `kalux_names_v1` | `open_registration` | function | 10,766 | 15,796 |
| `kalux_names_v1` | `reserve_many` | function | 22,024 | 28,021 |
| `kalux_names_v1` | `reserve_for` | function | 12,788 | 17,624 |
| `kalux_names_v1` | `unreserve` | function | 11,766 | 16,458 |
| `kalux_names_v1` | `claim_reserved` | function | 168,744 | 206,456 |
| `kalux_names_v1` | `assert_business` | function | 12,267 | 17,255 |
| `kalux_names_v1` | `assert_person` | function | 12,267 | 17,151 |
| `kalux_jobs_v1` | `post` | function | 237,791 | 277,950 |
| `kalux_jobs_v1` | `update` | function | 82,214 | 101,968 |
| `kalux_jobs_v1` | `close` | function | 12,278 | 16,855 |
| `kalux_jobs_v1` | `remove` | function | 12,779 | 17,416 |
| `kalux_jobs_v1` | `set_open_cap` | function | 11,447 | 16,486 |
| `kalux_jobs_v1` | `set_posting_fee` | function | 11,313 | 16,242 |
| `kalux_listings_v1` | `publish` | function | 199,417 | 227,037 |
| `kalux_listings_v1` | `update` | function | 45,390 | 52,516 |
| `kalux_listings_v1` | `withdraw` | function | 12,798 | 17,724 |
| `kalux_listings_v1` | `remove` | function | 12,779 | 17,621 |
| `kalux_listings_v1` | `set_open_cap` | function | 11,447 | 16,682 |
| `kalux_listings_v1` | `set_listing_fee` | function | 11,313 | 16,438 |
| `kalux_requests_v1` | `post` | function | 233,428 | 263,216 |
| `kalux_requests_v1` | `close` | function | 165,091 | 190,091 |
| `kalux_requests_v1` | `answer` | function | 76,452 | 85,479 |
| `kalux_requests_v1` | `remove` | function | 11,766 | 16,458 |
| `kalux_requests_v1` | `set_request_fee` | function | 11,313 | 16,438 |
| `kalux_cards_v1` | `issue` | function | 11,250 | 15,738 |
| `kalux_cards_v1` | `set_shown` | function | 11,250 | 15,943 |
| `kalux_opportunities_v1` | `post` | function | 238,294 | 278,999 |
| `kalux_opportunities_v1` | `update` | function | 82,746 | 103,046 |
| `kalux_opportunities_v1` | `close` | function | 13,313 | 18,374 |
| `kalux_opportunities_v1` | `remove` | function | 13,299 | 18,377 |
| `kalux_opportunities_v1` | `set_open_cap` | function | 11,447 | 16,918 |
| `kalux_opportunities_v1` | `set_opportunity_fee` | function | 11,318 | 16,884 |
| `kalux_marks_v1` | `add_marker` | function | 11,785 | 16,527 |
| `kalux_marks_v1` | `retire_marker` | function | 12,294 | 17,217 |
| `kalux_marks_v1` | `mark` | function | 22,315 | 28,242 |
| `kalux_marks_v1` | `unmark` | function | 11,772 | 16,310 |
| `kalux_marks_v1` | `accept_mark` | function | 19,388 | 24,659 |
| `kalux_marks_v1` | `drop_mark` | function | 10,766 | 15,416 |
| `kalux_credentials_v1` | `issue` | function | 12,807 | 17,732 |
| `kalux_credentials_v1` | `revoke` | function | 12,274 | 17,272 |
| `kalux_reviews_v1` | `offer` | function | 103,427 | 119,228 |
| `kalux_reviews_v1` | `extend` | function | 96,614 | 117,610 |
| `kalux_reviews_v1` | `accept` | function | 143,642 | 172,792 |
| `kalux_reviews_v1` | `accept_extended` | function | 164,501 | 200,562 |
| `kalux_reviews_v1` | `review` | function | 75,624 | 92,478 |
| `kalux_reviews_v1` | `revise` | function | 72,500 | 88,813 |
| `kalux_reviews_v1` | `withdraw` | function | 29,532 | 39,744 |
| `kalux_reviews_v1` | `reply` | function | 33,718 | 39,930 |
| `kalux_reviews_v1` | `remove` | function | 11,766 | 16,406 |
| `kalux_reviews_v1` | `remove_reply` | function | 11,766 | 16,694 |
| `kalux_reviews_v1` | `set_offer_fee` | function | 11,313 | 16,294 |
| `kalux_reviews_v1` | `add_partner` | function | 11,265 | 16,142 |
| `kalux_reviews_v1` | `retire_partner` | function | 11,265 | 16,286 |
| `kalux_reviews_v1` | `JobOffer` | record | 28,461 | 34,057 |
| `kalux_reviews_v1` | `OfferCopy` | record | 28,508 | 33,966 |
| `kalux_reviews_v1` | `Extension` | record | 19,247 | 24,318 |
| `kalux_reviews_v1` | `ReviewTicket` | record | 20,754 | 25,911 |
| `kalux_reviews_v1` | `JobAccepted` | record | 30,393 | 36,118 |
| `kalux_reviews_v1` | `Accepted` | record | 27,298 | 32,940 |
| `kalux_reviews_v1` | `Authored` | record | 16,674 | 21,414 |

<!-- measure.py: end -->

`kalux_letters_v1` is held by its variables, not its constraints: on 2026-12-07 it had 3,911
variables to spare of 4,194,304, against 183,051 constraints. Any change to it, however small,
must be measured again before it is deployed, and a snarkVM that counts one of its circuits a
little differently could put it over.

### Earlier measurements, and fees

The table and paragraphs below are as each was written at the time; the generated section above
is current. Fees are not measured by the script: a fee is paid only by a deployment.

From the same local devnode deployments (sizes and constraints as measured then):

| Program | Program size | Constraints, all functions | Deployment fee (credits) |
|---|---|---|---|
| `kalux_names_v1` | 68.10 KB | 441,901 | About 47.2 (see below) |
| `kalux_letters_v1` | 3.63 KB | 2,288,642 | 11.18 |
| `kalux_jobs_v1` | 44.91 KB | 366,792 | 30.511620 at 43.94 KB; not measured since |
| `kalux_listings_v1` | 27.84 KB | 293,144 | Not measured |
| `kalux_requests_v1` | 26.94 KB | 498,050 | Not measured |
| `kalux_cards_v1` | 1.30 KB | 22,500 | Not measured |
| `kalux_opportunities_v1` | 46.14 KB | 370,417 | Not measured for this text (31.80 for the text before `update` and `close` took `valid_until`; Sizes, measured, above) |
| `kalux_marks_v1` | 8.47 KB | 88,320 | Not measured |
| `kalux_credentials_v1` | 1.64 KB | 25,081 | 3.474085 |
| `kalux_reviews_v1` | 10.37 KB | 509,740 | Not measured |

`kalux_letters_v1`'s row is from the deployment of 2026-12-04; its compiled program has not
changed since. The `kalux_jobs_v1` row, and the names figures below, were measured on 2026-12-04
by the review of the change that made names keys (Leo 4.4.6, a local devnode, the development
account as admin in a copy). At that review `kalux_names_v1` was 67.13 KB, 431,135 constraints
(540,802 variables), and its deployment paid 47.163937 credits. Since then it gained the
registration gate (`open_registration`, 10,766 constraints, and one mapping) and the skipping
`reserve_many`: its constraint count above is from `leo synthesize` after that change, and its
size from `leo build`; its deployment fee was not measured again and will be a little higher,
since a deployment pays mostly for its size.

Constraints per function of `kalux_names_v1` (`leo synthesize`, 2026-12-04, after the gate):
`register` and `claim_reserved` 168,744 each (the name check and SHA3-256), `reserve_many` 22,024,
`reserve_for` 12,788, `assert_business` and `assert_person` 12,267 each, `reserve` 11,769,
`unreserve` 11,766, `release` and `open_registration` 10,766 each. The circuit of each function
but `open_registration` is the same as at the review; the gate and the skip are on-chain code,
which the constraints do not count.

Fees paid on the devnode at the review, before the gate: `register` 0.004769 credits (its input
shows on chain as `private ciphertext1…`), `release` 0.003394, `reserve` 0.002390, `reserve_many`
0.019780, `reserve_for` 0.003037. The owner's direct `reserve`, `reserve_many` and `reserve_for`
were accepted, and `reserved` and `reserved_for` read back as set. `register` now reads one more
mapping in its on-chain code and `reserve_many` checks each key before writing it, so their fees
will be a little different; neither has been paid since. `kalux_names_v1` is large because the
name check is one long straight-line closure (31 bytes, each checked bit by bit), and SHA3-256 as
well.
`kalux_letters_v1`'s constraint count is mostly the 256-field `Page`: 2,288,642 of the
4,194,304 a deployment allows.

With `hello` and its `Hello` record (2026-12-04, `leo synthesize`, Leo 4.4.6), `kalux_letters_v1`
counts 4,011,247 constraints of the 4,194,304 a deployment allows: 183,057 to spare, so the
program has no room for another function of this size. Per function: `send` 219,966, `send_page`
765,924, `send_many` 863,598, `hello` 1,346,108; the records' translations: `Letter` 62,882,
`Page` 376,272, `Hello` 376,497. `kalux_jobs_v1` gained the `hiring_kems`
mapping and the ML-KEM check in `post` and `update`; its size and constraints were not measured
again. Neither deployment fee was measured again.

With the kept-name assert in `kalux_names_v1` and the ML-KEM-1024 hiring key and the currency in
`kalux_jobs_v1` (deploy-once slice S1, 2026-12-04, `leo build` and `leo synthesize`, Leo 4.4.6,
each program measured before and after the change from the same copy):

| Program, function | Constraints before | After | Variables before | After |
|---|---|---|---|---|
| `kalux_names_v1` `register` | 168,744 | 168,744 | 206,168 | 206,168 |
| `kalux_jobs_v1` `post` | 236,226 | 236,761 | 275,990 | 276,877 |
| `kalux_jobs_v1` `update` | 82,194 | 82,214 | 101,596 | 101,968 |

`register` is unchanged because the new assert is in its on-chain code, which the constraints do
not count. `post` and `update` grow by the `currency` input and its check, and the second
accepted hiring key. Every other function of both programs is unchanged: `kalux_names_v1`
`claim_reserved` 168,744 (206,456 variables), `reserve_many` 22,024, `reserve_for` 12,788,
`assert_business` and `assert_person` 12,267 each, `reserve` 11,769, `unreserve` 11,766, `release`
and `open_registration` 10,766 each; `kalux_jobs_v1` `remove` 12,779, `close` 12,278,
`set_open_cap` 11,447, `set_posting_fee` 11,313. In all, `kalux_names_v1` counts 441,901
constraints (556,598 variables) and `kalux_jobs_v1` 366,792 (445,844 variables; it was 366,237 and
444,585). The compiled programs: `kalux_names_v1` 67.97 KB before, 68.10 KB after;
`kalux_jobs_v1` 44.60 KB before, 44.91 KB after (the table's 43.94 KB, from the review of names as
keys, was before the hybrid hiring key). Neither deployment fee was measured again.

With `hello` refusing any caller but the signer (the same day, `leo synthesize`, Leo 4.4.6):
`hello` 1,346,114 constraints (1,381,612 variables), six more than before; every other function
and record translation is unchanged. `kalux_letters_v1` counts 4,011,253 constraints, 183,051 to
spare, and its compiled program is 4.41 KB.

The `kalux_listings_v1`, `kalux_requests_v1` and `kalux_cards_v1` rows are from `leo build` and
`leo synthesize` (Leo 4.4.6, 2026-12-04); none of the three has been deployed, even on a local
devnode, so no fee has been paid. Constraints per function: `kalux_listings_v1` `publish` 199,417
(SHA3-256 of the name), `update` 45,390, `withdraw` 12,798, `remove` 12,779, `set_open_cap`
11,447, `set_listing_fee` 11,313; `kalux_requests_v1` `post` 233,428 and `close` 165,091 (SHA3-256
of the secret), `answer` 76,452 (the 96-field reply), `remove` 11,766, `set_request_fee` 11,313;
`kalux_cards_v1` `issue` and `set_shown` 11,250 each.

`kalux_marks_v1` (`leo build` and `leo synthesize`, Leo 4.4.6, 2026-12-06, with `accept_mark`'s
inputs; not deployed, even on a local devnode, so no fee paid): compiled program 8,671 bytes.
Constraints and variables per function: `mark` 22,315 and 28,242, `accept_mark` 19,388 and 24,659,
`retire_marker` 12,294 and 17,217, `add_marker` 11,785 and 16,527, `unmark` 11,772 and 16,310,
`drop_mark` 10,766 and 15,416. In all 88,320 constraints and 118,371 variables. (Before
`accept_mark` took inputs, 2026-12-05: 7,777 bytes, `accept_mark` 10,772 and 15,513.)

The `kalux_credentials_v1` row's size and constraints are from `leo build` and `leo synthesize`
(Leo 4.4.6, 2026-12-04; the compiled program is 1,679 bytes). Per function: `issue` 12,807
constraints (17,732 variables), `revoke` 12,274 constraints (17,272 variables). Its fee is from
the local devnode deployment of 2026-12-06 by the review of the program (kalux_credentials_v1,
"Checked on a local devnode"): 3.474085 credits, of which 2.412000 for storage, 0.060085 for
synthesis, 1.000000 for the name and 0.002000 for the constructor. Leo's summary of that
deployment gives `issue` 0.002717 credits (0.001418 storage, 0.001299 on-chain work) and `revoke`
0.002540 (0.001427 and 0.001113); both were then executed there and accepted. One comment in the
program has changed since; the compiled program has not.

The `kalux_reviews_v1` row is from `leo build` and `leo synthesize` (Leo 4.4.6, 2026-12-06, the
development account as admin in a copy, after the offer id, the salt and `valid_until`); it has
not been deployed, even on a local devnode. 10,622 bytes compiled. Constraints (variables) per
function: `offer` 78,303 (92,953), `accept` 84,790 (105,667), `review` 75,624 (92,478), `revise`
72,500 (88,813), `reply` 33,718 (39,930), `withdraw` 29,532 (39,744), `remove` 11,766 (16,406),
`remove_reply` 11,766 (16,694), `set_offer_fee` 11,313 (16,294), 409,312 in all; the records'
translations: `JobOffer` 22,722 (27,969), `OfferCopy` 22,776 (27,874), `ReviewTicket` 20,754
(25,911), `JobAccepted` 17,502 (22,387), `Authored` 16,674 (21,414), 100,428 in all. With BHP256
in place of Poseidon2 for both ids, `offer` is 82,681 (98,976) and `accept` 86,781 (109,295).
Before the review's changes (2026-12-05): 10,143 bytes, `offer` 78,255, `accept` 74,911,
`review` 73,519, 494,706 in all.

With the hand-off (`docs/architecture/HANDOFF.md`, part 3; `measure.py`, Leo 4.4.6, 2026-12-16;
not deployed, even on a local devnode): 15,343 bytes, 13 functions and 7 records, 948,268
constraints (22.6%) and 1,161,703 variables (27.7%), as part 3 ("Aleo's limits") measured it.
`offer` 103,427, `extend` 96,614, `accept` 143,642, `accept_extended` 164,501, `add_partner` and
`retire_partner` 11,265 each; `JobOffer` 28,461, `OfferCopy` 28,508, `Extension` 19,247,
`JobAccepted` 30,393, `Accepted` 27,298; the rest unchanged.

## What is public, and to whom

Everyone can read every public mapping and every public input of every transaction, through any
explorer, for good. Every transaction also shows the program and function called, the number and
size of its outputs, and its fee: a public fee names the account that paid it; a private fee or a
fee paid by a sponsor does not.

### kalux_names_v1

| What | Where | What it reveals | To whom |
|---|---|---|---|
| A name's key and its owner | `owner_of`, `name_of`, the key and caller `register` passes to its on-chain code | That this account holds the name with this key, and from when. Anyone can list every key with its account, and match a key to its name by hashing guesses (Rules, "Names are not a public directory") | Everyone |
| The name itself | `register`'s and `claim_reserved`'s private input | Nothing on chain: the input is encrypted for the transaction | The signer. But anyone can hash a guessed name and compare keys, so a short or common name, a business name a posting publishes, or a name on a public list (the reserved names) is as good as public. A person who wants a name nobody finds by guessing picks one nobody would guess |
| Kind and field of work | `info`, `register`'s inputs | Whether the account is a business or a person; a business's field | Everyone |
| An account's kind, kept after release | `account_kind` | That an account once held a name of that kind | Everyone |
| Releases | `released`, `release`'s caller | Who released which name, and when | Everyone |
| Whether registration is open | `registration_open`, the `open_registration` transaction | When the admin opened registration | Everyone |
| Reservations | `reserved`, `reserved_for`, the inputs of `reserve`, `reserve_many`, `reserve_for` and `unreserve` | Which keys the admin keeps, and for which account. The names behind them are public too, by the app's published list (`packages/core`) | Everyone |
| The sequence of a person's registrations and releases | The transactions themselves | When a person's account registered, released or changed its name | Everyone. Each is one event; no mapping keeps a running count |

No mapping counts a person's activity. The only number kept per account is `account_kind`, a
kind, not a count.

### kalux_letters_v1

| What | Where | What it reveals | To whom |
|---|---|---|---|
| That a letter, a page or a fan-out was sent | The function name | Which of the three. `send` means at most 992 bytes; a run of `send_page` transactions shows the message's size to within 7,936 bytes when they can be linked (a public fee names the payer; timing may link them too); `send_many` shows a message to up to 8 people | Everyone |
| How many records | The transaction's outputs | 2, 1 or 9, fixed by the function | Everyone |
| Recipient, lookup id, length, page, pages, body | Private inputs and record fields | Nothing: inputs are encrypted for the transaction, records for their owner | The recipient (and the sender for its copy), through their view key |
| The sender | The fee, when it is a public fee paid by the sender | The sender's account and the time of sending | Everyone. A private fee or a sponsor's fee hides it |
| Who received a letter | Record owners are encrypted | Nothing | Only the owner's view key finds its records |
| Who sent a hello | The `from` field of both `Hello` records | The signing account | The recipient and the sender (through their view keys), and whoever they show the record to. Not public on chain: the field is inside the encrypted records |

There is no mapping, so nothing on chain counts anyone's letters.

### kalux_jobs_v1

| What | Where | What it reveals | To whom |
|---|---|---|---|
| A posting: business name, poster account, facts (with the pay's currency), hiring key, body, heights, status | `postings`, `bodies`, `post` and `update` inputs, the caller in the on-chain call | Everything in the posting | Everyone. Postings are public on purpose |
| The board's order | `board_count`, `board_at` | How many postings were ever made, in what order | Everyone |
| A business's postings | `business_count`, `business_at`, `open_count` | How many postings a business made and has open | Everyone. A business's postings are public by nature; no person's activity is counted |
| Moderation | `remove`'s input, the status | That the admin removed a posting, and when | Everyone |
| Settings | `settings` | The open-posting cap and the fee setting | Everyone |
| A posting's ML-KEM encapsulation key (ML-KEM-768, or ML-KEM-1024) | `hiring_kems`, `post` and `update` inputs | The ML-KEM half of the posting's hiring key and which of the two it is; public, like the P-256 half | Everyone. Public on purpose: applicants seal to it |
| Applicants | Nowhere | Nothing: applications are letters | Nobody |

### kalux_listings_v1

| What | Where | What it reveals | To whom |
|---|---|---|---|
| A listing: business name, its key, poster account, field of work, taking clients, body, heights, status | `listings`, `bodies`, `publish` and `update` inputs | Everything in the listing | Everyone. Listings are public on purpose |
| The directory's order | `board_count`, `board_at`, `field_count`, `field_at` | How many listings were ever published, in each field, in what order | Everyone |
| A business's listings | `business_count`, `business_at`, `open_count` | How many listings a business published and has listed | Everyone. No person's activity is counted |
| Moderation, settings | `remove`'s inputs, the status, `settings` | That the admin removed a listing; the cap and fee setting | Everyone |

### kalux_requests_v1

| What | Where | What it reveals | To whom |
|---|---|---|---|
| A request's words | `bodies`, `post`'s input | Everything the customer wrote | Everyone. Not sealed (kalux_requests_v1, "What only one field of work can read can mean") |
| A request's field, heights, status, answer key | `requests`, `answer_keys`, `post`'s inputs | Which field it is in, when it was posted, closed or removed, when it expires | Everyone |
| Who posted it | Nowhere in public state; the secret is a private input | Nothing, except the fee payer of `post` and `close` when the fee is public | Whoever reads the transaction, for a public fee. So the app must send `post` and `close` with a private fee (packages/wallet FeeChoice "private") and must not fall back to a public one |
| Answers | `answers`, `answer_count`, `answer_at`, `answer`'s inputs | Which business account (and its name's key) answered which request, when, and the sealed reply's length; not what it says | Everyone; the words only to the holder of the answer key's private half |
| Settings | `settings` | The request fee setting | Everyone |

### kalux_cards_v1

| What | Where | What it reveals | To whom |
|---|---|---|---|
| A card | `cards` | That the account holding a name's key issued a card, at what height, and whether it shows it | Everyone. The name itself is never an input; the key can be matched to a name by guessing (Known limits) |

### kalux_opportunities_v1

| What | Where | What it reveals | To whom |
|---|---|---|---|
| An opportunity: business name, its key, poster account, kind, direction, place, value range and currency if shown, the field it is for, the P-256 half of its response key, body, heights, status | `opportunities`, `bodies`, `post` and `update` inputs, the caller in the on-chain call | Everything in the opportunity | Everyone. Opportunities are public on purpose |
| An opportunity's ML-KEM encapsulation key | `response_kems`, `post` and `update` inputs | The ML-KEM half of its response key; public, like the P-256 half | Everyone. Public on purpose: responders seal to it |
| The board's order, and each field's | `board_count`, `board_at`, `field_count`, `field_at` | How many opportunities were ever posted, for each field, in what order | Everyone |
| A business's opportunities | `business_count`, `business_at`, `open_count` | How many opportunities a business posted and has open | Everyone. Only an account holding a business name can post, so no person's activity is counted (K-03) |
| Moderation | `remove`'s inputs, the status | That the admin removed an opportunity, and when | Everyone |
| Settings | `settings` | The cap of open opportunities and the fee setting | Everyone |
| Who posted | The poster account in the opportunity; the fee payer of `post`, `update` and `close` | The business's account | Everyone. An opportunity names its poster anyway |
| Who responded, to which opportunity, how many did, what they wrote | Nowhere in this program | Nothing: a response is a `hello` (kalux_letters_v1, above), which shows only that some hello was sent | Nobody through this program. The poster and the responder hold the records |

### kalux_marks_v1

| What | Where | What it reveals | To whom |
|---|---|---|---|
| A mark: holder, marker, check bits, domain, heights, who ended it | `marks`, `mark`'s inputs, `accept_mark`'s inputs (the mark's checks, domain and evidence commitment again), the callers of `accept_mark`, `drop_mark` and `unmark` | That a marker made these checks about this account and name key, when, whether the holder accepted it, and whether a marker or the holder ended it | Everyone. Public on purpose |
| Every marked business, as a list | `marks`, every `mark` transaction | Each marked business's account, name key and domain; the token on the domain gives the name. Decision 12 (names are not a public directory) does not hold for a marked name | Everyone |
| The evidence commitment | `marks[key].evidence` | Nothing without the salt and the record | Everyone sees the number; only the marker, and whoever it shows the record to, can open it |
| Markers | `markers`, `add_marker`'s and `retire_marker`'s inputs | Which accounts may mark, when each was added, and from when a retired one's marks and ends are void | Everyone |
| Which marks a viewer checks | Reads of `marks`, `markers` and the names mappings | The keys and markers a viewer's app looked up | The explorer operator |

Nothing counts anything: no number of marks per marker or per business (K-03).

### kalux_credentials_v1

| What | Where | What it reveals | To whom |
|---|---|---|---|
| That an account issued a credential | `credentials` key and value, `issue`'s input, the caller in the on-chain call, a public fee | That this account, holding the business name with this key, issued some credential at this height. Anyone can list a business's issues and their heights. Not what kind, about whom, or what it says | Everyone |
| The id | The key, `issue`'s and `revoke`'s input | Nothing without the opening: a hash of secret-salted values (the facts' root, the holder commitment) | Everyone |
| A replace or a withdrawal | `status`, `changed_at`, `revoke`'s inputs | Which of the two, and when | Everyone |
| The person, their account, the words | Nowhere on chain | Nothing | The two parties, and whoever the person shows facts to |
| Timing | The issue height | Someone who knows who worked for a business, and when, may guess whom a credential is about from when it was issued | Everyone |

### kalux_reviews_v1

| What | Where | What it reveals | To whom |
|---|---|---|---|
| A review: business account, heights, revision, status, stars, tags, words | `reviews`, `texts`, `review`'s and `revise`'s public inputs | Everything in it. Withdrawal and removal clear the mappings; the chain's history keeps the words | Everyone |
| The business's reply | `replies`, `reply`'s inputs | Its words, until the review is withdrawn or removed | Everyone |
| How many reviews a business account has, in what order | `business_count`, `business_at` | A lower bound on how many reviewed jobs it had, and when. A business account only, never a person's (R-6 A). No mapping counts offers, extensions or accepted jobs, for a business or for anyone; the calls themselves can be counted across all of Kalux, never per account (the rows below) | Everyone |
| The last block an acceptance or a review may land in (`valid_until`) | The one on-chain argument of `accept` and of `accept_extended`; the first of `review`'s | What the acceptor's app named: always 1,200 blocks after the height it read, a little after the one the call landed in, which is public anyway. The app refuses before Shield is asked once that block would not be below the bound (the deadline the acceptance uses, which is the slip's when a slip is used, or the end of the review window), so it never names the bound | Everyone |
| An offer's deadlines (`accept_by`): its first and each extension's | Nowhere on chain: a private member of the offer, its copy, each slip, the ticket and the two hand-off records | Nothing from the chain, since the app never names one as a `valid_until` | The two parties, whoever holds the onward account, a partner app either side opens its account in, and Shield's proving service |
| That an `offer`, an `extend`, an `accept` or an `accept_extended` happened | The function name | That some offer was made, had its deadline moved later, or was accepted, and whether the accepted offer had been extended. Not who or to whom, when the fee is private. Anyone can count each across all of Kalux; while few accounts use it, the time of a call can point to a business known to be hiring | Everyone |
| The customer's account | Nowhere on chain: the records' owners are encrypted; the offer id is a hash with a secret nonce and is never public; the job id is a hash of it with the customer's salt | Nothing from the chain | The business (it made the offer), Shield's proving service while it proves, a partner app either side opens its account in (the business's `JobAccepted` holds the onward account, the acceptor's own unless it names another, beside the job id), and whoever holds the onward account: the network seals the signer's address into every record for its owner. Someone who knows when the customer hired the business may match the review's height |
| That two reviews share a customer | Nowhere | Nothing from the chain | The business, Shield's proving service, and a partner app either side opens its account in: the business's `JobAccepted` pairs each job id with an onward account, and the acceptor's tickets carry their job ids |
| Offers, copies, slips, tickets, hand-off records, authored records | Private records | Nothing | Their owners, through their view keys, and any app an owner connects with a grant on this program's records, a partner app included |
| The partner list | `partners`, `add_partner`'s and `retire_partner`'s inputs | Which partner apps are listed and since when. Nothing about any offer | Everyone |

The app must send every function a person signs with a private fee and never fall back to a public
one: a public fee names the account that paid it, so it would name the customer beside the review,
or the business beside each offer, or the acceptor beside the acceptance. The wallet refuses a
public fee on a call that spends a record (`extend`, both acceptances), and on `offer`, which
spends none, since chain's function table marks it private fee only (slice H6 of the hand-off);
the app keeps the rule too. The admin's
functions pay a public fee: they name the admin anyway.

## The admin

Each program's constructor is `@admin(address = "...")`, and that annotation is the only place
in a program the admin address is written (`run_tests.py` holds it too, to check the
annotations against it). At deployment the constructor checks that the program's owner, the
account that deploys it, is that address; the admin's functions check `std::ctx::program_owner()`
in their on-chain code. So the admin is the deploying account, and the two can never disagree.

Until the beta ends, the admin can upgrade each program. An upgrade can add functions, mappings,
records and imports and change the logic inside any function; it cannot remove anything or change
a function's inputs or outputs. So whoever holds the admin key decides what every program does
next, and the protections described here hold for the edition that is deployed. The app's
pinned-edition check is what notices an upgrade (K-09).

Inside the programs the admin can do exactly this, and nothing else:

| Program | The admin can | The admin cannot |
|---|---|---|
| `kalux_names_v1` | Open registration, once; reserve a key nobody holds and no release hold covers, one or 16 at a time, for nobody or for one account, and unreserve it; register a reserved name to its own account (one name at a time, like any account) | Take a name from its owner; reserve a key someone holds, or one inside a release hold; move a name between accounts; register a name for another account (`reserve_for` only lets that account register it, and only as a business); skip a hold set by someone else's release; close registration once opened; learn a name from its key other than by guessing, as anyone can |
| `kalux_letters_v1` | Nothing (it has no admin function) | Read a letter (the bytes are sealed under a key only the two parties hold); stop or remove one already sent |
| `kalux_jobs_v1` | Remove a posting; set the open-posting cap; set the posting fee | Edit a posting; post under a business's name; close a posting on its owner's behalf; touch an application |
| `kalux_listings_v1` | Remove a listing; set the cap of listed listings; set the listing fee | Edit a listing; publish under a business's name; withdraw a listing on its owner's behalf |
| `kalux_requests_v1` | Remove a request; set the request fee | Edit or close a request; learn who posted it from the program; read an answer; answer for a business |
| `kalux_cards_v1` | Nothing (it has no admin function) | Issue, switch or remove a card |
| `kalux_opportunities_v1` | Remove an opportunity; set the cap of open opportunities; set the opportunity fee (any value but 0 stops new posts) | Edit an opportunity; post under a business's name; close an opportunity on its poster's behalf; see or touch a response |
| `kalux_marks_v1` | Add a marker account (once ever, itself included); retire one from a height on, and move that height earlier; once it has added itself as a marker, end or replace any mark | Make a mark or end one without adding itself as a marker; add back a retired marker; accept or drop a mark for a business; mark a person's name, or a key held by another account or kept for nobody; set a fee (there is no fee setting) |
| `kalux_credentials_v1` | Nothing (it has no admin function) | Issue, replace or withdraw a credential; learn whom one is about or what it says |
| `kalux_reviews_v1` | Remove a review (its reply goes with it); remove a reply; set the offer fee (any value but 0 stops new offers); add a partner app to the list, once per id, and retire it for good | Write, revise or withdraw a review; reply for a business; cancel an offer, a slip or a ticket; add an id twice, or bring back a retired one; make or move a hand-off record; learn who wrote a review from the program |

### Direct calls only

Each admin function reads its caller, `let admin_caller: address = std::ctx::caller();`, and its
on-chain code checks `assert_eq(admin_caller, std::ctx::program_owner());`. A direct call from the
owner's account passes. A call made by a program does not, even inside a transaction the admin
signs, because the caller is then that program's address. So when the admin key signs a
transaction for some other program, that program cannot reach these functions along the way.
Everyone else is identified by the caller as well, so no program can register, release, post,
update or close on a person's behalf. (The admin's own `register` and `post` calls go through the
same functions as anyone's.)

Both sides are checked:

- **Refused when a program calls, in `leo test` (CI).** In `leo test` the development account
  signs and deploys, so it is the owner, and every call comes from a test program.
  `tests/test_kalux_names_v1_admin_check.leo` and `tests/test_kalux_jobs_v1_admin_check.leo`
  call each admin function from the test program, and `open_registration`, `reserve`,
  `reserve_many`, `reserve_for` and `set_posting_fee` also through a program in the middle (`kalux_party_names`,
  `kalux_party_jobs`); every call must fail. Changing the check to read the signer makes the
  `reserve`, `remove`, `set_open_cap` and `set_posting_fee` tests fail (tried 2026-12-04), and the
  six `reserve`, `reserve_many` and `reserve_for` tests of `kalux_names_v1` (tried again 2026-12-04,
  after names became keys). `unreserve` and `claim_reserved` fail there for a second reason too
  (nothing can be reserved from a test program).
- **Accepted when the owner calls directly, and refused for anyone else, on a local devnode.**
  This cannot be done from `leo test`. On 2026-12-04, with Leo 4.4.6, the programs as they were
  then (names in the clear, before `reserve_many` and `reserve_for`, the development account in
  `@admin`) were deployed to a local devnode by the development
  account, and each function below was executed directly as a transaction:

  ```
  leo devnode start -s ./store -c
  # In kalux_jobs_v1/ (it deploys kalux_names_v1 first). PRIVATE_KEY is the development account's
  # key, which Leo prints in its own help; never a real key.
  export CONSENSUS_VERSION_HEIGHTS=0,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25
  leo deploy --broadcast -y --endpoint http://localhost:3030 --network testnet
  leo execute <function> <inputs> --broadcast -y --endpoint http://localhost:3030 --network testnet
  curl http://localhost:3030/testnet/program/<program>/mapping/<mapping>/<key>
  ```

  | Signed by | Call | Leo's result | Read afterwards |
  |---|---|---|---|
  | Owner | `kalux_names_v1` `reserve(kalux)` | Transaction accepted | `reserved[kalux]` = `true` |
  | Owner | `kalux_names_v1` `claim_reserved(kalux, 1u8, 1u8)` | Transaction accepted | `owner_of[kalux]` = the owner |
  | Owner | `kalux_jobs_v1` `post(1field, kalux, ..., 5u8, ...)` | Transaction accepted | `board_at[0u32]` = `{ poster: the owner, id: 1field }` |
  | Owner | `kalux_jobs_v1` `close(1field)`, one block later | Transaction accepted | the posting: `posted_at` 30, `updated_at` 31, `status` 2 |
  | Owner | `kalux_jobs_v1` `set_open_cap(5u64)` | Transaction accepted | `settings[0u8]` = `5u64` |
  | Owner | `kalux_jobs_v1` `remove(the owner, 1field)` | Transaction accepted | the posting's `status` = 3 |
  | A new account, given credits | `kalux_jobs_v1` `set_open_cap(9u64)` | Transaction rejected | `settings[0u8]` still `5u64` |
  | The same account | `kalux_names_v1` `reserve(ana)` | Transaction rejected | `reserved[ana]` unset |

  The `close` row also checks what `leo test` cannot: a status change records the height it was
  made at (`updated_at` 31, not the post's 30).

  After names became keys, the review of that change deployed both programs again (2026-12-04,
  same commands, the development account as admin in a copy): the owner's direct `reserve`,
  `reserve_many` and `reserve_for` were accepted, and `reserved` and `reserved_for` read back as
  set. A non-owner's refusal was not run again, and `open_registration`, added after that review,
  has not been run on a devnode: its direct call from the owner is untested outside `leo test`'s
  admin pass.

### How the admin's functions are tested

What the admin's functions do (a reservation blocking `register`, `remove` and the open count,
the cap, the fee setting) is tested in each program's `admin_tests/`. `run_tests.py` runs those in
a second pass, against a temporary copy of the program in which the line
`let admin_caller: address = std::ctx::caller();` reads `std::ctx::signer()` instead, so that
the development account, the owner, passes the check from a test program. It changes nothing
else, and fails unless it finds that exact line and the check beside it exactly once in each
admin function (six in `kalux_names_v1`: `open_registration`, `reserve`, `reserve_many`,
`reserve_for`, `unreserve`, `claim_reserved`; three in `kalux_jobs_v1`; three in
`kalux_listings_v1`: `remove`, `set_open_cap`, `set_listing_fee`; two in `kalux_requests_v1`:
`remove`, `set_request_fee`). So `admin_tests/` covers
every line of the admin functions except the one that reads the caller, and that line is covered
by the two checks above.

### How the registration gate is tested

`register` starts with `assert(registration_open.get_or_use(0u8, false));`, and only the admin can
open it, which no test program can do as deployed. So in every pass but one, `run_tests.py`
changes that one line, in the temporary copy, to read an unset gate as open (`true` in place of
`false`), and the tests that register names run. The exception is `kalux_names_v1`'s admin pass:
there the gate is as committed, and `admin_tests/test_kalux_names_v1_admin_gate.leo` checks that
`register` is refused before `open_registration` (by the test program, by another account, by the
account a name is reserved for, and after a batch of reservations) and works after it, and that
the admin can reserve and claim while registration is closed. The runner fails unless it finds
the gate line exactly once in `kalux_names_v1`, so removing or rewording it fails the run, and
`open_registration` refused through a program is tested as deployed (The admin, "Direct calls
only").

## Before deploying

1. **Names are keys** (`docs/plan/PLAN.md`, decision 12, settled 2026-12-04): `register` and
   `claim_reserved` take the name as a private input and the public state holds only its key.
   This had to be settled before deploying, since an upgrade can never change a function's inputs.
2. **The admin address** is Joshua's, `aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z`
   (given 2026-12-04). Each program names it once, in its constructor's annotation:

   | File | Line | What |
   |---|---|---|
   | `kalux_names_v1/src/main.leo` | 375 | `@admin(address = ...)` |
   | `kalux_letters_v1/src/main.leo` | 140 | `@admin(address = ...)` |
   | `kalux_jobs_v1/src/main.leo` | 411 | `@admin(address = ...)` |
   | `kalux_listings_v1/src/main.leo` | 292 | `@admin(address = ...)` |
   | `kalux_requests_v1/src/main.leo` | 286 | `@admin(address = ...)` |
   | `kalux_cards_v1/src/main.leo` | 68 | `@admin(address = ...)` |
   | `kalux_opportunities_v1/src/main.leo` | 465 | `@admin(address = ...)` |
   | `kalux_marks_v1/src/main.leo` | 307 | `@admin(address = ...)` |
   | `kalux_credentials_v1/src/main.leo` | 100 | `@admin(address = ...)` |
   | `kalux_reviews_v1/src/main.leo` | 607 | `@admin(address = ...)` |

   Before deploying, run `python3 -I programs/run_tests.py --leo <path to leo 4.4.6>`, as CI
   does. The tests run with the development account's address in its place, in a temporary copy
   only, so they pass with the real address committed (the compile also checks that the committed
   address is a valid Aleo address). The runner fails unless every annotation names exactly
   this address (`ADMIN_ADDRESS` in `run_tests.py`), so a change that puts back the development
   account (`aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px`, whose private key
   is printed in Leo's own help), or any other address, fails CI. `--release` is still accepted
   and changes nothing. It passed on 2026-12-04. Deploy exactly the committed text.
3. **Deploy from the admin's account.** The constructor checks that the program's owner (the
   account that deploys it) is the admin address, and the admin's functions then accept only
   direct calls from that account.
4. **Order:** `kalux_names_v1` first, then `kalux_jobs_v1` (it reads kalux_names_v1's mappings,
   so it imports it); `kalux_letters_v1` stands alone and can go at any time. The programs in
   `testing/` are never deployed, and nothing deployed imports them (they are `dev_dependencies`).
   `kalux_listings_v1`, `kalux_requests_v1` and `kalux_cards_v1` each import `kalux_names_v1`, so
   they go after it, in any order. None of the three has been deployed on a local devnode yet:
   do that first, as was done for the first three, and run each admin function by direct call
   from the owner and once from another account.
   `kalux_opportunities_v1` imports `kalux_names_v1` too and goes after it, in any order with the
   others. Its committed text has not been deployed on a local devnode (an earlier text was, in
   review: kalux_opportunities_v1, "Sizes, measured"): do that first, run each admin function by
   direct call from the owner and once from another account, and send one `update` and one
   `close` whose `valid_until` is the block before the one they land in, which must be rejected,
   and one each whose `valid_until` is the block they land in, which must be accepted. Also
   there: an `update` landing at `expires_at` must be rejected, and one by an account whose
   business name now belongs to another business.
   `kalux_credentials_v1` imports `kalux_names_v1` too and goes after it, beside them; it has no
   admin function. It was deployed on a local devnode by the review of 2026-12-06: `issue` and
   `revoke` were executed there by direct call and accepted, and refused through a program
   (kalux_credentials_v1, "Checked on a local devnode").
5. **Deploy, reserve every batch, then open registration.** Registration is closed when
   kalux_names_v1 is deployed, so nobody can register a name while the list goes in. Send the keys
   of the app's reserved list (`packages/core`), 16 to a `reserve_many` call, each slot a key from
   `nameKey` in `packages/chain` (`reserveManyInputs`). Read `reserved` back for every key: a key
   that could not be reserved is skipped, not reported. The admin can use only one reserved name
   for itself, because an account holds one name at a time; the rest are only blocked. If the
   admin account is to hold `kalux`, claim it as a business with `claim_reserved` (it works while
   registration is closed) before that account registers anything else, since an account's first
   registration fixes its kind for good. Then send `open_registration()`. Until then the app shows
   registration as not open. When a well-known business proves who it is, the admin moves its key
   to `reserve_for(key, its account)` (decision 13), and that account registers the name itself,
   as a business (`register` refuses it as a person's name).
6. **Record what was deployed** (program, edition, transaction) in the chain package's program
   table, which is what the app reads.
7. **The answer key's size.** The app's answer key is crypto's hybrid offer, 1 + 33 + 1,184 =
   1,218 bytes with ML-KEM-768 (#25, #31); with ML-KEM-1024, held as a second algorithm id and
   refused today, it would be 1 + 33 + 1,568 = 1,602. Both fit `kalux_requests_v1`'s `AnswerKey`
   of 1,612. Keep it so before deploying: `post` takes the key as an input, and an upgrade can
   never change a function's inputs.
8. **The currency and the ML-KEM-1024 hiring key are in** (2026-12-04, deploy-once D4 and D5):
   `Facts` and `Posting` carry `currency: u8`, and `hiring_kem` takes `alg` 2 at 1,568 bytes as
   well as `alg` 1 at 1,184. Both are in `post`'s and `update`'s inputs, so they had to be in
   before deploying. What `facts_ok` accepts (currency 0 and 1 today) is on-chain logic an
   upgrade can widen.
9. **`kalux_marks_v1`** imports `kalux_names_v1`, so it goes after it. It has not been deployed on
   a local devnode: before deploying, run there, as for the others, the owner's direct
   `add_marker` (accepted), a marker's direct `mark` (accepted), another account's `mark`
   (rejected) and the holder's direct `accept_mark` (accepted), and read `marks` back. Two more
   that need a second height, which no Leo test has: a marker ends a mark and is retired from a
   height above that end, and the holder's `drop_mark` is then refused (the end counts); retired
   again, from the end's own height, and `drop_mark` is accepted. After
   deploying, the admin adds the marker accounts; the admin account itself marks only if it adds
   itself.
10. **`kalux_reviews_v1`** imports `kalux_names_v1`, so it goes after it. It has not been deployed,
   even on a local devnode: first run there `offer`, `extend`, `accept`, `accept_extended`,
   `review` and `reply` by direct call, with two accounts (the business and the acceptor; `leo
   test` has one signer, so the extension pass makes one account both), an `accept`, an
   `accept_extended` and a `review` sent after their `valid_until` (each must be refused; `leo test`
   covers each refusal with a `valid_until` of 0, since its ledger sits at one height, and the
   circuit's bounds with a `valid_until` one block past them), and each admin function by direct
   call from the owner and once from another account, `add_partner` before any offer names a
   partner. Before deploying it, the wallet must have spent one of this app's records through
   Shield (the reviews design's slice R3, a testnet probe Joshua sends with `credits.aleo`
   `transfer_private` to himself), and two in one call for `accept_extended` (the probe's step 9,
   `credits.aleo` `join`, written in the hand-off's slice H6): no Kalux record has been spent
   through Shield yet, and `extend`, `accept`,
   `accept_extended`, `review`, `revise` and `withdraw` all take one or two.
11. **Measure, then deploy what was measured.** `python3 -I programs/measure.py --leo <the Leo
   that will deploy>` on the commit being deployed (Deployment sizes, measured): every program
   under 4,194,304 constraints and 4,194,304 variables, its text under 2,048,000 bytes. Check the
   network's consensus version and the limits against the snarkVM release it runs then (The
   limits); if they moved, change the numbers and their sources in `measure.py` first.
   `measure.py` does not check the register and plaintext size bound testnet applies to a
   deployment from V23 (`check_deployment_register_sizes`, snarkVM v5.0.0
   `synthesizer/process/src/stack/deploy.rs:276-280`), nor that the deploying Leo's snarkVM counts
   the circuits as Leo 4.4.6 does. A deployment to a local devnode at V23 or later, made with the
   Leo that will deploy, runs both checks.

## Tests

`python3 -I programs/run_tests.py --leo <path to leo 4.4.6>` runs every program's tests and fails
unless every test ran and passed. CI runs it (`.github/workflows/ci.yml`, job `leo`) with the
release zip of Leo 4.4.6, checked against its pinned SHA-256. `leo test` in a program's folder
runs `tests/` only, against the committed programs, so with kalux_names_v1's registration closed:
the tests that register names fail there, and pass only through `run_tests.py`.

Each program is tested in two passes (`run_tests.py`): **as deployed**, the committed program
with `tests/` and `signer_tests/`; and, for `kalux_names_v1`, `kalux_jobs_v1`, `kalux_listings_v1`
and `kalux_requests_v1`, **the admin's functions**, `admin_tests/` against a copy whose admin check reads the signer (The admin, "How the
admin's functions are tested"). In every pass but `kalux_names_v1`'s admin pass, the copy of
`kalux_names_v1` reads its unset registration gate as open (The admin, "How the registration gate
is tested").

| Program | Pass | Tests | Must work | Must fail |
|---|---|---|---|---|
| `kalux_names_v1` | As deployed | 66 | 17 | 49 |
| `kalux_names_v1` | Admin functions | 36 | 12 | 24 |
| `kalux_letters_v1` | As deployed | 27 | 8 | 19 |
| `kalux_jobs_v1` | As deployed | 60 | 10 | 50 |
| `kalux_jobs_v1` | Admin functions | 20 | 9 | 11 |
| `kalux_listings_v1` | As deployed | 42 | 11 | 31 |
| `kalux_listings_v1` | Admin functions | 14 | 6 | 8 |
| `kalux_requests_v1` | As deployed | 41 | 11 | 30 |
| `kalux_requests_v1` | Admin functions | 9 | 4 | 5 |
| `kalux_cards_v1` | As deployed | 16 | 6 | 10 |
| `kalux_opportunities_v1` | As deployed | 13 | 1 | 12 |
| `kalux_opportunities_v1` | Posted directly | 137 | 26 | 111 |
| `kalux_opportunities_v1` | Admin functions | 30 | 14 | 16 |
| `kalux_opportunities_v1` | Time passed | 8 | 5 | 3 |
| `kalux_marks_v1` | As deployed | 17 | 2 | 15 |
| `kalux_marks_v1` | Admin functions | 12 | 4 | 8 |
| `kalux_marks_v1` | Markers and holders | 97 | 34 | 63 |
| `kalux_marks_v1` | A mark at its expiry | 5 | 4 | 1 |
| `kalux_reviews_v1` | As deployed | 19 | 2 | 17 |
| `kalux_reviews_v1` | Called directly | 91 | 36 | 55 |
| `kalux_reviews_v1` | Admin functions, called directly | 33 | 11 | 22 |
| `kalux_reviews_v1` | The extension pass | 36 | 16 | 20 |
| `kalux_reviews_v1` | The retire pass | 3 | 2 | 1 |
| `kalux_credentials_v1` | As deployed | 10 | 2 | 8 |
| `kalux_credentials_v1` | Called by the signer | 31 | 8 | 23 |
| All | | 372 | 104 | 268 |

The table above was counted before the hello (2026-12-04). With it, `kalux_letters_v1` as deployed
has 37 tests (12 must work, 25 must fail: `tests/test_kalux_letters_v1_hello.leo` and one more
signer test), `kalux_jobs_v1` as deployed has 77 (13 and 64: `tests/test_kalux_jobs_v1_kem.leo`),
and all programs 236 (63 and 173).

With the caller check on `hello` (added after review, 2026-12-04), `kalux_letters_v1` has three
passes. **As deployed**: 32 tests (9 must work, 23 must fail): `tests/test_kalux_letters_v1_hello.leo`
now checks that `hello` is refused when a program calls it (the test program, `kalux_party_letters`
in the middle, `kalux_party_claim`), with a `send` from the same program as its control, and the
signer test calls `hello` through `kalux_party_letters` as another account, refused. **A hello
called directly** (`hello_tests/`): 13 tests (3 must work, 10 must fail), against a copy in which
the line `assert_eq(std::ctx::caller(), signer);` also lets the test programs of `hello_tests/` call
(`run_tests.py`, `HELLO_STAND_IN`); `from` is the signer, the input refusals, and a program in the
middle refused even there; one file runs as a throwaway signer. The runner fails unless it finds
that line exactly once. **Run directly**: `leo run` on the committed program, nothing changed:
`hello` called by the signer gives two records naming it as `from`, and `kalux_party_claim`'s
`claim` is refused by the caller check (`assert.eq self.caller self.signer`). With the check taken
out (tried 2026-12-04), the calls in five must-fail tests go through, so those tests fail and so
does the run.

`kalux_opportunities_v1` (added 2026-12-06; its three rows are not in the "All" row) has the
caller check of `hello` on `post` and `update`, `assert_eq(std::ctx::caller(), std::ctx::signer());`,
so it is tested as `kalux_letters_v1` is. **As deployed** (`tests/`): the committed program
refuses every `post` and `update` a test makes, from the test program and through
`kalux_party_opportunities`, and each admin function from a program. **Posted directly**
(`direct_tests/`): against a copy in which that line, once in each of the two functions, also lets
the folder's test programs and `kalux_party_opportunities` call (`run_tests.py`,
`POSTER_STAND_IN`), so they stand in for two signing accounts; one file runs as a throwaway
signer. **Admin functions** (`admin_tests/`): the same stand-in, the admin check reading the
signer, and kalux_names_v1's admin check reading the signer too, so two tests can reserve a name;
one file runs as a throwaway signer, so each admin function is shown refused for a signer who is
not the owner beside the same call signed by the owner, which works. **Time passed**
(`time_tests/`): each file alone, against a copy with the same stand-in and one more line
changed, which the runner must find exactly once: a day of 0 blocks in this program, so an
opportunity expires at the height it was posted at (`update` at `expires_at` must fail, `close`
works); or a release hold of 0 blocks in kalux_names_v1, so the second account registers a name
the first released (the old poster's `update` and `post` under it must fail, its `close` works,
the new owner posts). The runner fails unless it finds the caller check exactly twice. **Run directly**: `leo run` on
the committed program, nothing changed: `post` and `update` called by the signer run and name it
as the poster, and the same calls through `kalux_party_opportunities` are refused by the caller
check (`assert.eq self.caller self.signer`). With every check of the program taken out of a copy
but the caller check and the admin check (tried 2026-12-06, before the bound on `update` and
`close`, the time tests and the admin signer file were added), the calls of 104 of the 122
must-fail tests of `direct_tests/` and `admin_tests/` go through, so those tests fail and so does
the run. The other 18 are refused without a check of their own: seven find no opportunity under
the caller's key or the poster named (another account's, an unknown id, id 0), two lower an
open count that is already 0 (`close` twice, `close` after `remove`), and nine are the admin
check, which was left in.

`kalux_credentials_v1` has three passes, for the same reason as the hello: `issue` and `revoke`
refuse any caller but the signer, and every call in `leo test` comes from a program. **As
deployed** (`tests/`): 10 tests (2 must work, 8 must fail): every `issue` and `revoke` is refused,
from the test program holding a business name, through `kalux_party_credentials` with and
without a name of its own, and through `kalux_party_issuer`. **Called by the signer**
(`direct_tests/`): 31 tests (8 must work, 23 must fail), against a copy in which the line
`assert_eq(issuer, std::ctx::signer());` (once in each function) also lets the test program and
`kalux_party_issuer` call (`run_tests.py`, `SIGNER_STAND_IN`, `SIGNER_STAND_INS`), so they stand
in for two signing accounts; `kalux_party_credentials`, the program in the middle, is never let
through (the runner refuses a list that names it). **Run directly**: `leo run` on the committed
program, nothing changed: `issue(5field)` and `revoke(5field, 3u8)` called by the signer pass
their circuit with the signer as `issuer`, and the same calls through `kalux_party_credentials`
are refused by the caller check (`assert.eq self.caller self.signer`). `leo run` runs no on-chain
code. The runner fails unless it finds the signer line exactly twice. Tried 2026-12-04: letting
`kalux_party_credentials` stand in too makes `test_mid_issue_named_fails` fail (the other three
middle tests fail for a second reason as well: a party with no name, or no entry under its own
account, so for them the `leo run` refusal is what checks the caller line); taking out the kind
check makes `test_issue_person_name_fails` fail; accepting any `why` of 2 or more makes the
`why` 4 and 255 tests fail. Tried 2026-12-06: a `revoke` that writes the current height over
`issued_at`, and one that leaves `changed_at` as it was, each pass all three passes, because a
test has one height. The devnode run is what checks both heights (kalux_credentials_v1, "Checked
on a local devnode").

With the kept names and the currency (before the one deployment, 2026-12-06), `kalux_names_v1`'s
admin pass has 45 tests (18 must work, 27 must fail: `admin_tests/test_kalux_names_v1_admin_kept.leo`),
and `kalux_jobs_v1` as deployed has 104 (22 and 82: `tests/test_kalux_jobs_v1_currency.leo`, 15
tests, 7 more in `tests/test_kalux_jobs_v1_kem.leo` for ML-KEM-1024, and the 5 of
`tests/test_kalux_jobs_v1_bound.leo` for the last block a post may land in). The six programs
together have 402 tests (116 must work, 286 must fail).

**All ten, counted 2026-12-07** on the merged tree of the five round-nine slices (`run_tests.py`,
Leo 4.4.6, every pass green). These replace the partial totals above and below:

| Program | Tests | Must work | Must fail |
|---|---|---|---|
| `kalux_names_v1` | 111 | 35 | 76 |
| `kalux_letters_v1` | 45 | 12 | 33 |
| `kalux_jobs_v1` | 124 | 31 | 93 |
| `kalux_listings_v1` | 56 | 17 | 39 |
| `kalux_requests_v1` | 50 | 15 | 35 |
| `kalux_cards_v1` | 16 | 6 | 10 |
| `kalux_opportunities_v1` | 188 | 46 | 142 |
| `kalux_marks_v1` | 131 | 44 | 87 |
| `kalux_reviews_v1` | 107 | 34 | 73 |
| `kalux_credentials_v1` | 41 | 10 | 31 |
| All ten | 869 | 250 | 619 |

`kalux_reviews_v1` with the hand-off (`docs/architecture/HANDOFF.md`, part 3; counted 2026-12-16,
`run_tests.py`, Leo 4.4.6, every pass green): 177 tests (65 must work, 112 must fail) in four
passes, the rows of the first table, and so all ten 939 (281 and 658). Beside them, `leo run`
runs the cases of `RUN_CASES` (the vectors of part 3 and the refusals that need a record of
another account) and checks the public shape of the four functions of the hand-off.

`kalux_marks_v1` (2026-12-05; counts of 2026-12-06, after review) adds the rows above, counted in
neither the "All" row nor the 402, and three more passes: **markers and holders** (`marker_tests/`), **a mark at its
expiry** (`expiry_tests/`) and **run directly** (`leo run`); see kalux_marks_v1, "How it is
tested". Its party programs are `kalux_party_marks` and `kalux_party_marks_two`.

What the test framework can and cannot do, found by trying it:

- **On-chain code runs.** A test function returns `Final` and runs each call's on-chain part in
  order; a failed check fails the test. The jobs tests also read the mappings at the end, so the
  board's indexes and counters are checked, not just "it did not fail"; the names tests check
  their result through `assert_business` and `assert_person`; the letters tests read the fields of
  the records returned.
- **Cross-program reads and calls run.** kalux_jobs_v1's reads of kalux_names_v1's mappings are
  exercised by every posting test.
- **Every test is one transaction on a fresh ledger.** All its calls see the same block height,
  and the height cannot be moved. **Not covered by a test, for that reason:** a posting expiring
  (`update` refused after `expires_at`), a released name becoming free to others (or to a
  reservation) after the 365-day hold, and the height a status change records (checked once on
  the devnode instead, The admin). Both are a single comparison against a constant (`height < current.expires_at`;
  `height - last.height >= RELEASE_HOLD_BLOCKS`); the tests cover the side of each comparison
  that a single height can reach (an update before expiry works; a release inside the hold keeps
  others out).
- **One caller per program per test, and never an account.** The test program is the caller of
  everything it calls, so it is one account, and a direct call from an account cannot be made:
  that is why the admin's functions need the second pass and the devnode (The admin). The second account in a test is a program in `testing/` that calls
  kalux_names_v1 or kalux_jobs_v1 itself (`kalux_party_names`, `kalux_party_jobs`; `kalux_party_letters` and `kalux_party_claim` call kalux_letters_v1's `hello`, which must refuse them; and
  `kalux_party_listings`, `kalux_party_requests`, `kalux_party_cards` for the three later programs; `kalux_party_credentials` and `kalux_party_issuer` call kalux_credentials_v1: the first is the program in the middle, always refused; the second stands in for a second signing account in the pass called by the signer). They are test
  tools: never deployed, and not imported by anything that is.
- **One signer per test.** `leo test` signs with its development account unless a test names a
  private key (`@test(private_key = "...")`). No key may be committed (K-05), so the tests that
  need a signer other than the admin live in each program's `signer_tests/` with the placeholder
  `OTHER_SIGNER_PRIVATE_KEY`, and `run_tests.py` makes a new throwaway account for each run and
  fills the key in, in a temporary copy only.
- **A must-fail test only says that something failed**, not which check. So each must-fail test
  makes the same calls as a passing test with one thing changed (one fact out of range, another
  account, a second call), which keeps an unrelated mistake in the setup from passing it. Each
  `signer_tests/` file has a passing control test as its first test, run as the same throwaway
  signer as the refusals.

## Known limits

- **Names can be squatted.** Registration is free, first come, first served, with no limit
  across accounts: anyone can claim any number of good names, business or person, from throwaway
  wallets. Only the admin's reservations hold a name back. A transaction being broadcast shows the
  name's key, not the name, so taking a name first from what is broadcast needs the name to be
  guessed from its key.
- **A key can be matched to a name by guessing.** Hashing a candidate name gives its key: every
  name of up to 6 characters in under an hour on one CPU core, up to 7 in about a day. So a short
  or common name, a business name a posting publishes, and every name on the app's reserved list
  are as good as public. The keys hide only long names nobody would think to try.
- **Lookalike names.** `rn` and `m`, `0` and `o`, `1` and `l`, a hyphen or none: the programs
  treat every valid name as different and promise nothing about names that look alike. The app
  should warn on a near match before a person writes to or trusts a name.
- **The board can be flooded.** Posting is free in v1, and the open-posting cap is per account,
  while business accounts cost nothing; one person with many accounts can post 25 times with
  each. The app must rank or filter the board, and until a fee path is added the admin's `remove`
  is the only check on chain.
- **A program can hold a name.** Ownership follows the caller, so a program that calls `register`
  owns a name, and what that name does is whatever that program's code allows.
- **Expired postings count against the cap** until their owner closes them.
- **A request's words are public.** `kalux_requests_v1` lists a request under one field and lets
  only that field's businesses answer, but anyone can read its body (kalux_requests_v1). The
  customer's account is not stored; a public fee on `post` or `close` still names it, which is why
  the app must send both with a private fee and never fall back to a public one.
- **Any account can answer in any field.** The field check on answers sorts answers by field; it
  does not keep anyone out: a business name in any field is free, and a business can move its
  name to another field at once (release, then register it again), so one account can answer in
  every field.
- **A listing can outlive its field.** A business that releases its name and takes it back in
  another field keeps its old listings listed under the old field until it withdraws them; they
  hold places under its cap, and readers hide them by comparing the name's field in
  kalux_names_v1's `info` with the listing's.
- **Only lengths are checked.** The programs check only lengths; bytes the app could not
  have packed, and listing ids of 2^248 or more, are stored, and every reader skips them. A
  listing with such an id cannot be withdrawn through the chain package's builder, yet holds one
  of its account's places under the cap; only its own poster can make one.
- **Which business answered which request is public**, and so is the length of each answer.
- **The directory can be flooded** as the board can: listings are free in v1 and the cap (5) is
  per account.
- **Requests are not limited at all** on chain: `post` takes no account, so there is nothing to
  count per customer. The app must rank or filter, and the admin's `remove` is the only check.
- **A card can be matched to its name** by hashing guesses, as any key can, and shows when the
  account holding that name issued it.
- **Not covered by a test, for want of a second height:** a request taking no answers from
  `expires_at` on, and a card being replaced after its name changed hands (it needs the 365-day
  hold to pass).
- **A credential is its issuer's word, no more.** `kalux_credentials_v1` checks that the issuer
  holds a business name when it issues, nothing else: names are free, one person can hold a
  business wallet and a person wallet and vouch for themselves, and no relationship between the
  two is proven on chain. Vouching is public for the business: anyone can list what an account
  issued and when, and timing may let someone who knows the business guess whom. Only the
  issuing account can revoke, out of spite too, and a business that loses its wallet never can.
  `leo test` has one height, so it cannot tell `issued_at` from `changed_at` after a revoke; a
  local devnode run checked both (kalux_credentials_v1, "Checked on a local devnode").
- **Registration opens when the admin says so.** Until `open_registration`, nobody but the admin
  (through `claim_reserved`) can hold a name; once opened it stays open. A name added to the
  reserved list after opening can be registered by anyone who sees it first: the list is public,
  and so is each reservation's key while it waits to be accepted.
- **`register` stores no name, so the chain cannot show one.** Whoever shows a name keeps it:
  the account its own (in its vault), a conversation the name its hello carried, the board the
  name a posting publishes.
- **The admin key** can upgrade every program and run the admin's functions (The admin). The
  admin's functions accept only direct calls from it.
- **Block time**: every day in these programs is 28,800 blocks (24 hours at one block every 3
  seconds). Blocks come faster than that today (about 2.18 seconds on testnet, 2026-12-08), so
  holds, postings, offers, review windows and marks run shorter in 24-hour days: about 17 hours
  for each day of blocks. Slower blocks would make them longer.
- **Packed bytes are opaque** to the programs (Encodings).
- **Letters cannot be moderated, counted or limited** on chain, and nothing on chain is ever
  deleted: a letter, once sent, stays a record for good, readable by whoever holds its owner's
  view key.
- **A letter's size shows** through the function used and the number of pages (What is public).
- **A business can review itself through other accounts.** `kalux_reviews_v1` stops it only from
  its own account: one other account can accept any number of its offers, and those reviews look
  like any customer's. A review says only "from an account that accepted a job offer from this
  business"; it says nothing of work done or money paid.
- **A review's height can point to its author.** The review shows the block it was written at;
  someone who knows when a customer hired a business may match them. The offer's deadline and the
  acceptance are not tied to the review by anything public, as long as the app never names a bound
  as `valid_until` (it refuses 1,200 blocks, about 45 minutes at the measured pace, before either
  bound instead).
- **A review's two time limits are tested in halves, for want of a second height:** that
  `valid_until` cannot be past the deadline (`accept`) or the end of the window (`review`), in the
  circuit, and that the chain refuses a call past its `valid_until`, with a `valid_until` of 0
  (`test_accept_until_over_fails`, `test_accept_until_behind_fails`, `test_review_until_over_fails`,
  `test_review_until_behind_fails`, `test_accept_past_deadline_fails`). No test waits for a later
  block.
- **`postings`, `bodies`, `board_at`'s values and `business_at` use struct keys or values.** Over
  the node's REST interface a struct key is passed as a URL-encoded struct literal, for example
  `{poster: aleo1...,id: 1field}` (checked against the local devnode on 2026-12-04; not yet
  against a public explorer).
- **Responses to an opportunity are not checked by any program.** `kalux_letters_v1` takes a
  hello from anyone, so any account, a person's included, can send one under an opportunity's
  lookup id. "Business accounts only" for responses is the poster's app's check of the record's
  `from` against kalux_names_v1's `owner_of` and `info`, not a circuit's. A business name is free
  and unchecked: it shows that the account registered as a business, not that a business stands
  behind it.
- **The opportunities board can be flooded** as the job board can: posting is free in v1 and the
  cap (10) is per account. The admin's `remove` is the only check on chain.
- **An opportunity's field is a filter, not a gate**: any business posts for any field, and
  nothing on chain limits who responds.
- **Expired opportunities count against the cap** until their poster closes them. An
  opportunity expiring is tested only in a copy whose day has no blocks (Tests, "Time passed"):
  `leo test` has one height per test.
- **A change to an opportunity that did not land can still land until its `valid_until`**, in
  any order with a newer one, so for that long the poster's app cannot be sure which words and
  which response key the chain will hold; it reads them again once that block has passed. The
  bound is tested far from its edge only (0, 3 and the highest `u32`).
- **The committed `kalux_opportunities_v1` has not run on a devnode.** The text before `update`
  and `close` took `valid_until` did, in review (kalux_opportunities_v1, "Sizes, measured"). For
  the committed text, the admin functions accepting the owner's direct call and refusing another
  account's are tested through `leo test`'s admin pass (the same calls signed by the owner and by
  a throwaway account) and the as-deployed refusals; `post` and `update` taking a direct call are
  shown by `leo run`, which makes no proof and runs no on-chain code.
- **A mark is only as good as its marker** (`kalux_marks_v1`). A stolen marker key can mark
  businesses until the admin retires it; the program checks a domain's length only, not that it is
  a domain or passes the app's marking policy, and leaves which marks show to the app.
- **Marked businesses form a public list**: every mark's account, key and domain can be read by
  anyone.
- **A mark made for a kept name before its account registers** stays public beside that account
  and its domain even if the account then registers another name as a person (its kind was not
  yet set when it was marked); the app never shows it, and a marker can end it but not erase it.
- **An end that does not count cannot be accepted over** (`kalux_marks_v1`): if a stolen marker key
  ended a mark before its holder accepted it, `accept_mark` stays refused after the admin voids
  that key; a trusted marker marks the name again.
- **Not covered by a Leo test, for want of a second height** (`kalux_marks_v1`): a mark on a name
  that changed hands after the 365-day hold; and the height at which an end stops counting. Every
  test retires the marker from height 1, far below the end, so neither an end at exactly
  `void_from` (it does not count) nor an end below it (it counts) is tried; with `<=` made `<` in
  `no_end_counts` every test still passes (tried 2026-12-06). Before deploying, step 9. Expiry is
  covered by the expiry pass, with a day of 0 blocks (kalux_marks_v1, "How it is tested").
