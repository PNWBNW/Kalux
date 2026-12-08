// kalux_jobs_v1: the public job board.
//
// A posting is public on purpose: anyone can read it and filter on its facts. Nothing about an
// applicant ever reaches this program; an application is a sealed letter to the posting's owner,
// sealed to the hybrid hiring key the posting carries: a P-256 public key (in the posting) and an
// ML-KEM encapsulation key (in `hiring_kems`, under the same key as the posting).
//
//   post     a new posting under a business name the caller owns, landing no later than the
//            block the caller names (`valid_until`)
//   update   replaces an open posting's facts, hiring key (both halves), body and expiry (its owner only)
//   close    closes a posting for good (its owner only)
//   remove   the admin's moderation tool: the posting stays on chain, marked removed, and every
//            honest app hides it
//
// A posting is keyed by its poster's account and an id the app chooses (`PostingKey`), so each
// account has its own ids: no other account can take an id first and make a post fail.
//
// Who may post: the caller must own the business name in kalux_names_v1, read from that
// program's mappings in this program's on-chain code. Reading a mapping is not a call, so every
// function here is a single program call. A posting publishes its business name, so `post` takes
// the name in the clear and computes its key in the circuit, exactly as kalux_names_v1 does
// (`business_key`, below); the ownership check reads kalux_names_v1's mappings by that key. So
// when a posting is posted or updated, its poster owns the name. After the poster releases the
// name, the posting still shows it until it is closed or expires; the app marks such a posting
// as not held (packages/chain, jobs.ts).
//
// The board is read by index without a server: `board_count[0u8]` is how many postings were ever
// made, `board_at[i]` the key of the i-th, `postings[key]`, `bodies[key]` and `hiring_kems[key]`
// the posting. A
// business's own postings are indexed the same way under its account (`business_count`,
// `business_at`, which hold the ids).
//
// The admin is the program's owner, the account that deployed it, which the constructor's @admin
// annotation fixes. Its functions accept only a direct call from that account: a program calling
// them is refused, even in a transaction the admin signs.
//
// No fee in v1: fee amounts and where fees go are not decided. This program imports no token
// program and moves no money. `settings[POSTING_FEE]` is 0 today and `post` requires it to be 0, so
// a later upgrade can add a paid path without changing `post`'s inputs.

import kalux_names_v1.aleo;

// kalux_names_v1's kind for a business.
const KIND_BUSINESS: u8 = 1u8;

// A posting's status.
const OPEN: u8 = 1u8;
const CLOSED: u8 = 2u8;
const REMOVED: u8 = 3u8;

// One block every 3 seconds is 28,800 blocks a day. A posting is open for 1 to 30 of those days.
// While blocks come faster than one every 3 seconds, as they do on testnet (about 2.2 seconds on
// 2026-12-08, so a day of blocks is about 17 hours), a posting is up for fewer 24-hour days.
const BLOCKS_PER_DAY: u32 = 28_800u32;
const MAX_DAYS: u8 = 30u8;

// The body: title, location and description, packed and compressed by the app.
const BODY_BYTES: u16 = 1488u16; // 48 fields of 31 bytes

// The ML-KEM half of a hiring key. The algorithm ids are the app's (packages/crypto, hybrid.ts):
// 1 is P-256 with ML-KEM-768, whose encapsulation key is 1,184 bytes; 2 is P-256 with
// ML-KEM-1024, whose encapsulation key is 1,568 bytes (51 fields hold 1,581). Both are accepted,
// so moving to ML-KEM-1024 is a change to the app only; every other id is refused.
const KEM_ML_KEM_768: u8 = 1u8;
const KEM_768_BYTES: u16 = 1184u16;
const KEM_ML_KEM_1024: u8 = 2u8;
const KEM_1024_BYTES: u16 = 1568u16;

// The currency of a posting's pay, from the app's one code table (packages/core, currency.ts),
// which kalux_opportunities_v1 shares: 0 none (pay not shown), 1 US dollars in cents, 2 USDCx in
// its smallest unit, every other code held. `facts_ok` accepts 0 and 1 today; an upgrade can
// accept more without changing an input.
const CURRENCY_NONE: u8 = 0u8;
const CURRENCY_USD_CENTS: u8 = 1u8;

// "KALUX::NAME_KEY::v1" in ASCII: kalux_names_v1's domain tag for a name's key.
const NAME_KEY_TAG: [u8; 19] = [
    75u8, 65u8, 76u8, 85u8, 88u8, 58u8, 58u8, 78u8, 65u8, 77u8, 69u8, 95u8, 75u8, 69u8, 89u8, 58u8,
    58u8, 118u8, 49u8,
];

// Keys of `settings`.
const OPEN_CAP: u8 = 0u8;      // how many open postings one business may hold
const POSTING_FEE: u8 = 1u8;   // must be 0 for `post` to run
const DEFAULT_OPEN_CAP: u64 = 25u64;
const MAX_OPEN_CAP: u64 = 1000u64;

// What anyone filters on.
export struct Facts {
    work_kind: u8,     // 1 full-time, 2 part-time, 3 seasonal, 4 contract, 5 temporary, 6 apprenticeship
    place: u8,         // 1 on site, 2 remote, 3 hybrid
    pay_type: u8,      // 0 not shown, 1 an hour, 2 a day, 3 a week, 4 a month, 5 a year, 6 for the whole job
    currency: u8,      // 0 when pay is not shown; 1 US dollars in cents; 2 USDCx (held); 3 to 255 held
    pay_min: u64,      // in the currency's smallest unit; 0 when pay is not shown
    pay_max: u64,      // at least pay_min, and above 0 when pay is shown
    field_of_work: u8, // 1 to 255, the meaning the app's list
}

// The posting as the board holds it.
export struct Posting {
    business: field,       // the business name, encoded as in kalux_names_v1
    business_key: field,   // its key in kalux_names_v1, computed from `business` by `post`
    poster: address,       // the account that posted it
    work_kind: u8,
    place: u8,
    pay_type: u8,
    currency: u8,
    pay_min: u64,
    pay_max: u64,
    field_of_work: u8,
    hiring_key: [field; 2], // the business's P-256 public key for this posting: 33 bytes, packed
    posted_at: u32,
    updated_at: u32,
    expires_at: u32,       // the posting is expired from this height on
    status: u8,            // 1 open, 2 closed, 3 removed
}

// The ML-KEM encapsulation key of a posting's hiring key: its algorithm id, then the key packed
// as bytes, with its true length.
export struct HiringKem {
    alg: u8,
    length: u16,
    words: [field; 51],
}

// The packed body and its true length in bytes.
export struct Body {
    length: u16,
    words: [field; 48],
}

// A posting's key: the account that posted it and the id the app chose. Ids are per account.
export struct PostingKey {
    poster: address,
    id: field,
}

// A key of the per-business index.
export struct BusinessSlot {
    poster: address,
    index: u32,
}

// The key kalux_names_v1 stores `name` under, computed exactly as it does: the first 31 bytes of
// SHA3-256 over the tag and the name's 31 bytes, read as a little-endian unsigned integer. Fails
// when anything is set above the name's 31 bytes, so the key fixes the field: a posting's
// `business` is exactly the field its poster registered, never another field with the same bytes.
// The name's form is not checked again here: only a valid name can be registered, and the
// ownership check finds nothing under any other key.
fn business_key(name: field) -> field {
    let bits: [bool; 253] = Serialize::to_bits_raw(name);
    for k: u32 in 248u32..253u32 {
        assert(!bits[k]);
    }
    let input: [u8; 50] = [0u8; 50];
    for i: u32 in 0u32..19u32 {
        input[i] = NAME_KEY_TAG[i];
    }
    for i: u32 in 0u32..31u32 {
        let b: u8 = 0u8;
        for j: u32 in 0u32..8u32 {
            b = b + (bits[i * 8u32 + j] ? (1u8 << j) : 0u8);
        }
        input[19u32 + i] = b;
    }
    let digest: [bool; 256] = SHA3_256::hash_to_bits_raw(input);
    let out: [bool; 253] = [false; 253];
    for i: u32 in 0u32..248u32 {
        out[i] = digest[i];
    }
    return Deserialize::from_bits_raw::[field](out);
}

fn facts_ok(f: Facts) -> bool {
    let kind_ok: bool = f.work_kind >= 1u8 && f.work_kind <= 6u8;
    let place_ok: bool = f.place >= 1u8 && f.place <= 3u8;
    let field_ok: bool = f.field_of_work >= 1u8;
    let pay_ok: bool = f.pay_type == 0u8
        ? (f.currency == CURRENCY_NONE && f.pay_min == 0u64 && f.pay_max == 0u64)
        : (f.pay_type <= 6u8 && f.currency == CURRENCY_USD_CENTS && f.pay_max >= f.pay_min && f.pay_max >= 1u64);
    return kind_ok && place_ok && field_ok && pay_ok;
}

// A compressed P-256 point is 33 bytes: 0x02 or 0x03, then x. Packed, the first field holds the
// first 31 bytes (its lowest byte is the 0x02 or 0x03) and the second field the last 2 bytes.
// This checks that shape; it does not check that the point is on the curve (the app does).
fn hiring_key_ok(key: [field; 2]) -> bool {
    let first: [bool; 253] = Serialize::to_bits_raw(key[0u32]);
    let second: [bool; 253] = Serialize::to_bits_raw(key[1u32]);
    // The lowest byte is 0b0000001x.
    let ok: bool = first[1u32];
    for k: u32 in 2u32..8u32 {
        ok = ok && !first[k];
    }
    for k: u32 in 248u32..253u32 {
        ok = ok && !first[k];
    }
    for k: u32 in 16u32..253u32 {
        ok = ok && !second[k];
    }
    return ok;
}

// The algorithm is one this program accepts and the packed key is exactly its length. The words
// are opaque here, as a body's are: the app checks them on every read (FIPS 203's modulus check
// included).
fn hiring_kem_ok(k: HiringKem) -> bool {
    return (k.alg == KEM_ML_KEM_768 && k.length == KEM_768_BYTES)
        || (k.alg == KEM_ML_KEM_1024 && k.length == KEM_1024_BYTES);
}

fn body_ok(b: Body) -> bool {
    return b.length >= 1u16 && b.length <= BODY_BYTES;
}

fn days_ok(days: u8) -> bool {
    return days >= 1u8 && days <= MAX_DAYS;
}

program kalux_jobs_v1.aleo {
    // (poster, posting id) => the posting.
    mapping postings: PostingKey => Posting;
    // (poster, posting id) => its body.
    mapping bodies: PostingKey => Body;
    // 0u8 => how many postings were ever made.
    mapping board_count: u8 => u32;
    // i => the key of the i-th posting ever made, counting from 0.
    mapping board_at: u32 => PostingKey;
    // business account => how many postings it ever made.
    mapping business_count: address => u32;
    // (business account, i) => the id of its i-th posting (its key is that account and this id).
    mapping business_at: BusinessSlot => field;
    // business account => how many of its postings are open (expired ones count until closed).
    mapping open_count: address => u32;
    // OPEN_CAP and POSTING_FEE, set by the admin. Unset means the default: 25 and 0.
    mapping settings: u8 => u64;
    // (poster, posting id) => the ML-KEM half of its hiring key, set with the posting.
    mapping hiring_kems: PostingKey => HiringKem;

    fn post(
        public posting_id: field,
        public business: field,
        public facts: Facts,
        public hiring_key: [field; 2],
        public hiring_kem: HiringKem,
        public days: u8,
        public body: Body,
        public valid_until: u32,
    ) -> Final {
        assert_neq(posting_id, 0field);
        assert(facts_ok(facts));
        assert(hiring_key_ok(hiring_key));
        assert(hiring_kem_ok(hiring_kem));
        assert(days_ok(days));
        assert(body_ok(body));
        let name_key: field = business_key(business);
        let poster: address = std::ctx::caller();
        let key: PostingKey = PostingKey { poster: poster, id: posting_id };
        let open_for: u32 = (days as u32) * BLOCKS_PER_DAY;
        return final {
            // The last block this call may land in: past it, the post is refused, so once the
            // chain is past that block and the posting is not there, the call never landed.
            let height: u32 = std::ctx::block_height();
            assert(height <= valid_until);
            assert_eq(settings.get_or_use(POSTING_FEE, 0u64), 0u64);
            assert_eq(kalux_names_v1.aleo::owner_of.get(name_key), poster);
            assert_eq(kalux_names_v1.aleo::info.get(name_key).kind, KIND_BUSINESS);
            assert(!postings.contains(key));
            let open: u32 = open_count.get_or_use(poster, 0u32);
            assert((open as u64) < settings.get_or_use(OPEN_CAP, DEFAULT_OPEN_CAP));
            postings.set(key, Posting {
                business: business,
                business_key: name_key,
                poster: poster,
                work_kind: facts.work_kind,
                place: facts.place,
                pay_type: facts.pay_type,
                currency: facts.currency,
                pay_min: facts.pay_min,
                pay_max: facts.pay_max,
                field_of_work: facts.field_of_work,
                hiring_key: hiring_key,
                posted_at: height,
                updated_at: height,
                expires_at: height + open_for,
                status: OPEN,
            });
            bodies.set(key, body);
            hiring_kems.set(key, hiring_kem);
            let n: u32 = board_count.get_or_use(0u8, 0u32);
            board_at.set(n, key);
            board_count.set(0u8, n + 1u32);
            let mine: u32 = business_count.get_or_use(poster, 0u32);
            business_at.set(BusinessSlot { poster: poster, index: mine }, posting_id);
            business_count.set(poster, mine + 1u32);
            open_count.set(poster, open + 1u32);
        };
    }

    // Replaces an open, unexpired posting's facts, hiring key (both halves) and body, and sets it to expire
    // `days` from now. Only the account that posted it, while it still owns the business name.
    fn update(
        public posting_id: field,
        public facts: Facts,
        public hiring_key: [field; 2],
        public hiring_kem: HiringKem,
        public days: u8,
        public body: Body,
    ) -> Final {
        assert(facts_ok(facts));
        assert(hiring_key_ok(hiring_key));
        assert(hiring_kem_ok(hiring_kem));
        assert(days_ok(days));
        assert(body_ok(body));
        let poster: address = std::ctx::caller();
        let key: PostingKey = PostingKey { poster: poster, id: posting_id };
        let open_for: u32 = (days as u32) * BLOCKS_PER_DAY;
        return final {
            // Only the poster's own key: another account's posting is not found.
            let current: Posting = postings.get(key);
            let height: u32 = std::ctx::block_height();
            assert_eq(current.status, OPEN);
            assert(height < current.expires_at);
            assert_eq(kalux_names_v1.aleo::owner_of.get(current.business_key), poster);
            assert_eq(kalux_names_v1.aleo::info.get(current.business_key).kind, KIND_BUSINESS);
            postings.set(key, Posting {
                business: current.business,
                business_key: current.business_key,
                poster: poster,
                work_kind: facts.work_kind,
                place: facts.place,
                pay_type: facts.pay_type,
                currency: facts.currency,
                pay_min: facts.pay_min,
                pay_max: facts.pay_max,
                field_of_work: facts.field_of_work,
                hiring_key: hiring_key,
                posted_at: current.posted_at,
                updated_at: height,
                expires_at: height + open_for,
                status: OPEN,
            });
            bodies.set(key, body);
            hiring_kems.set(key, hiring_kem);
        };
    }

    // Closes an open posting for good, expired or not. Only the account that posted it; it need
    // not still own the business name, so a business that gave its name up can still close.
    fn close(public posting_id: field) -> Final {
        let poster: address = std::ctx::caller();
        let key: PostingKey = PostingKey { poster: poster, id: posting_id };
        return final {
            let current: Posting = postings.get(key);
            assert_eq(current.status, OPEN);
            postings.set(key, with_status(current, CLOSED, std::ctx::block_height()));
            open_count.set(poster, open_count.get(poster) - 1u32);
        };
    }

    // Admin: marks a posting removed, open or closed. Its owner can no longer update or close it.
    fn remove(public poster: address, public posting_id: field) -> Final {
        let key: PostingKey = PostingKey { poster: poster, id: posting_id };
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            let current: Posting = postings.get(key);
            assert_neq(current.status, REMOVED);
            if current.status == OPEN {
                open_count.set(current.poster, open_count.get(current.poster) - 1u32);
            }
            postings.set(key, with_status(current, REMOVED, std::ctx::block_height()));
        };
    }

    // Admin: how many open postings one business may hold, 1 to 1,000. It applies to the next
    // `post`; postings already open stay open.
    fn set_open_cap(public cap: u64) -> Final {
        assert(cap >= 1u64 && cap <= MAX_OPEN_CAP);
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            settings.set(OPEN_CAP, cap);
        };
    }

    // Admin: the posting fee. `post` runs only while it is 0, so any other value stops new
    // postings until an upgrade adds a paid path.
    fn set_posting_fee(public fee: u64) -> Final {
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            settings.set(POSTING_FEE, fee);
        };
    }

    final fn with_status(p: Posting, status: u8, height: u32) -> Posting {
        return Posting {
            business: p.business,
            business_key: p.business_key,
            poster: p.poster,
            work_kind: p.work_kind,
            place: p.place,
            pay_type: p.pay_type,
            currency: p.currency,
            pay_min: p.pay_min,
            pay_max: p.pay_max,
            field_of_work: p.field_of_work,
            hiring_key: p.hiring_key,
            posted_at: p.posted_at,
            updated_at: height,
            expires_at: p.expires_at,
            status: status,
        };
    }

    @admin(address = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z")
    constructor() {}
}
