// kalux_opportunities_v1: the public board of business-to-business opportunities.
//
// An opportunity is public on purpose: work to subcontract, capacity to offer, supplies wanted or
// offered, a partnership, a referral. Anyone can read it and filter on its facts. Nothing about a
// business that responds ever reaches this program: a response is a signed first message
// (kalux_letters_v1's `hello`) to the opportunity's poster, its words sealed to the hybrid
// response key the opportunity carries: a P-256 public key (in the opportunity) and an ML-KEM
// encapsulation key (in `response_kems`, under the same key as the opportunity). So this program
// has no `respond` function, holds no response and counts none.
//
//   post     a new opportunity under a business name the caller owns
//   update   replaces an open opportunity's facts, response key (both halves), body and expiry
//            (its poster only); the field of work it was posted for stays
//   close    closes an opportunity for good (its poster only)
//   remove   the admin's moderation tool: the opportunity stays on chain, marked removed, and
//            every honest app hides it
//
// `post`, `update` and `close` each name the last block they may land in (`valid_until`) and are
// refused in any block above it. A signed call that did not land can be sent again by anyone who
// kept it, for as long as it would still pass; with the bound, a call the poster gave up on cannot
// land later and undo a newer one (put an older response key back, or close an opportunity the
// poster decided to keep).
//
// An opportunity is keyed by its poster's account and an id the app chooses (`OpportunityKey`),
// so each account has its own ids: no other account can take an id first and make a post fail.
//
// Who may post: the caller must own the business name in kalux_names_v1, read from that
// program's mappings in this program's on-chain code. Reading a mapping is not a call, so every
// function here is a single program call. An opportunity publishes its business name, so `post`
// takes the name in the clear and computes its key in the circuit, exactly as kalux_names_v1 does
// (`business_key`, below); the ownership check reads kalux_names_v1's mappings by that key. So
// when an opportunity is posted or updated, its poster owns the name. After the poster releases
// the name, the opportunity still shows it until it is closed or expires; the app shows an
// opportunity only while its poster holds the name.
//
// Only an account posts: `post` and `update` refuse any caller but the signer, as
// kalux_letters_v1's `hello` does. Responses go to the poster's address as private records, and a
// program's address has no view key, so nobody could read the responses to a program's
// opportunity.
//
// The board is read by index without a server: `board_count[0u8]` is how many opportunities were
// ever posted and `board_at[i]` the key of the i-th; `field_count[f]` and `field_at[{f, i}]` the
// same for one field of work, where field 0 holds the opportunities open to businesses of any
// field; `business_count[account]` and `business_at[{account, i}]` the ids one business posted.
// Then `opportunities[key]`, `bodies[key]` and `response_kems[key]`.
//
// The admin is the program's owner, the account that deployed it, which the constructor's @admin
// annotation fixes. Its functions accept only a direct call from that account: a program calling
// them is refused, even in a transaction the admin signs.
//
// No fee in v1, and no money moves here at all: this program imports no token program.
// `settings[OPPORTUNITY_FEE]` is 0 today and `post` requires it to be 0, so a later upgrade can
// add a paid path to posting without changing `post`'s inputs. Responding is never charged here:
// it does not touch this program.

import kalux_names_v1.aleo;

// kalux_names_v1's kind for a business.
const KIND_BUSINESS: u8 = 1u8;

// An opportunity's status.
const OPEN: u8 = 1u8;
const CLOSED: u8 = 2u8;
const REMOVED: u8 = 3u8;

// One block every 3 seconds is 28,800 blocks a day. An opportunity is open for 1 to 30 of those
// days. While blocks come faster than one every 3 seconds, as they do on testnet (about 2.2
// seconds on 2026-12-08, so a day of blocks is about 17 hours), it is up for fewer 24-hour days.
const BLOCKS_PER_DAY: u32 = 28_800u32;
const MAX_DAYS: u8 = 30u8;

// The body: title, area and description, packed and compressed by the app.
const BODY_BYTES: u16 = 1488u16; // 48 fields of 31 bytes

// The ML-KEM half of a response key. The algorithm ids are the app's (packages/crypto, hybrid.ts):
// 1 is P-256 with ML-KEM-768, whose encapsulation key is 1,184 bytes; 2 is P-256 with
// ML-KEM-1024, whose key is 1,568 bytes. 51 fields hold 1,581 bytes, room for either.
const KEM_ML_KEM_768: u8 = 1u8;
const KEM_768_BYTES: u16 = 1184u16;
const KEM_ML_KEM_1024: u8 = 2u8;
const KEM_1024_BYTES: u16 = 1568u16;

// The currency of a value, from the one code table kalux_jobs_v1 shares (packages/core): 0 none,
// required when no value is shown; 1 US dollars, in cents; 2 USDCx, in its smallest unit, held;
// 3 to 255 held. Only 0 and 1 are accepted today (`facts_ok`).
const CURRENCY_NONE: u8 = 0u8;
const CURRENCY_USD: u8 = 1u8;

// "KALUX::NAME_KEY::v1" in ASCII: kalux_names_v1's domain tag for a name's key.
const NAME_KEY_TAG: [u8; 19] = [
    75u8, 65u8, 76u8, 85u8, 88u8, 58u8, 58u8, 78u8, 65u8, 77u8, 69u8, 95u8, 75u8, 69u8, 89u8, 58u8,
    58u8, 118u8, 49u8,
];

// Keys of `settings`.
const OPEN_CAP: u8 = 0u8;          // how many open opportunities one business may hold
const OPPORTUNITY_FEE: u8 = 1u8;   // must be 0 for `post` to run
const DEFAULT_OPEN_CAP: u64 = 10u64;
const MAX_OPEN_CAP: u64 = 1000u64;

// What anyone filters on, and what `update` may change. The field of work an opportunity is for
// is not here: it is an input of `post` alone, so `update` cannot move an opportunity to another
// field's index.
export struct Facts {
    kind: u8,        // 1 subcontracting, 2 supply, 3 partnership, 4 referral, 5 other
    direction: u8,   // 1 offering, 2 seeking
    place: u8,       // 1 on site, 2 remote, 3 either
    value_type: u8,  // 0 not shown, 1 for the whole job, 2 an hour, 3 a month, 4 a year, 5 a unit
    currency: u8,    // 0 when no value is shown; 1 US dollars, in cents; 2 to 255 held
    value_min: u64,  // in the currency's smallest unit; 0 when no value is shown
    value_max: u64,  // at least value_min and at least 1 when a value is shown; 0 when not
}

// The opportunity as the board holds it.
export struct Opportunity {
    business: field,          // the poster's business name, encoded as in kalux_names_v1
    business_key: field,      // its key in kalux_names_v1, computed from `business` by `post`
    poster: address,          // the account that posted it
    kind: u8,
    direction: u8,
    place: u8,
    value_type: u8,
    currency: u8,
    value_min: u64,
    value_max: u64,
    field_of_work: u8,        // 0 any field, or 1 to 255; set by `post` and never changed
    response_key: [field; 2], // the P-256 half of the response key: 33 bytes, packed
    posted_at: u32,
    updated_at: u32,
    expires_at: u32,          // the opportunity is expired from this height on
    status: u8,               // 1 open, 2 closed, 3 removed
}

// The ML-KEM encapsulation key of an opportunity's response key: its algorithm id, then the key
// packed as bytes, with its true length. The same layout as kalux_jobs_v1's HiringKem.
export struct ResponseKem {
    alg: u8,
    length: u16,
    words: [field; 51],
}

// The packed body and its true length in bytes.
export struct Body {
    length: u16,
    words: [field; 48],
}

// An opportunity's key: the account that posted it and the id the app chose. Ids are per account.
export struct OpportunityKey {
    poster: address,
    id: field,
}

// A key of the per-business index.
export struct BusinessSlot {
    poster: address,
    index: u32,
}

// A key of the per-field index. Field 0 holds the opportunities open to any field.
export struct FieldSlot {
    field_of_work: u8,
    index: u32,
}

// The key kalux_names_v1 stores `name` under, computed exactly as it does: the first 31 bytes of
// SHA3-256 over the tag and the name's 31 bytes, read as a little-endian unsigned integer. Fails
// when anything is set above the name's 31 bytes, so the key fixes the field: an opportunity's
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

// A value is either not shown (type 0, currency 0, both amounts 0) or shown in US dollars (type 1
// to 5, currency 1, a range of at least 1 cent at its top). Another currency is accepted only by
// an upgrade that widens this check; the input already has room for it.
fn facts_ok(f: Facts) -> bool {
    let kind_ok: bool = f.kind >= 1u8 && f.kind <= 5u8;
    let direction_ok: bool = f.direction >= 1u8 && f.direction <= 2u8;
    let place_ok: bool = f.place >= 1u8 && f.place <= 3u8;
    let value_ok: bool = f.value_type == 0u8
        ? (f.currency == CURRENCY_NONE && f.value_min == 0u64 && f.value_max == 0u64)
        : (f.value_type <= 5u8 && f.currency == CURRENCY_USD && f.value_max >= f.value_min && f.value_max >= 1u64);
    return kind_ok && direction_ok && place_ok && value_ok;
}

// A compressed P-256 point is 33 bytes: 0x02 or 0x03, then x. Packed, the first field holds the
// first 31 bytes (its lowest byte is the 0x02 or 0x03) and the second field the last 2 bytes.
// This checks that shape; it does not check that the point is on the curve (the app does).
fn response_key_ok(key: [field; 2]) -> bool {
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

// The algorithm is one this program accepts and the packed key is exactly that algorithm's
// length. The words are opaque here, as a body's are: the app checks them on every read (FIPS
// 203's modulus check included).
fn response_kem_ok(k: ResponseKem) -> bool {
    return (k.alg == KEM_ML_KEM_768 && k.length == KEM_768_BYTES)
        || (k.alg == KEM_ML_KEM_1024 && k.length == KEM_1024_BYTES);
}

fn body_ok(b: Body) -> bool {
    return b.length >= 1u16 && b.length <= BODY_BYTES;
}

fn days_ok(days: u8) -> bool {
    return days >= 1u8 && days <= MAX_DAYS;
}

program kalux_opportunities_v1.aleo {
    // (poster, id) => the opportunity.
    mapping opportunities: OpportunityKey => Opportunity;
    // (poster, id) => its body.
    mapping bodies: OpportunityKey => Body;
    // (poster, id) => the ML-KEM half of its response key, set with the opportunity.
    mapping response_kems: OpportunityKey => ResponseKem;
    // 0u8 => how many opportunities were ever posted.
    mapping board_count: u8 => u32;
    // i => the key of the i-th opportunity ever posted, counting from 0.
    mapping board_at: u32 => OpportunityKey;
    // field of work (0 for any) => how many opportunities were ever posted for it.
    mapping field_count: u8 => u32;
    // (field of work, i) => the key of the i-th opportunity posted for that field.
    mapping field_at: FieldSlot => OpportunityKey;
    // business account => how many opportunities it ever posted.
    mapping business_count: address => u32;
    // (business account, i) => the id of its i-th opportunity (its key is that account and this id).
    mapping business_at: BusinessSlot => field;
    // business account => how many of its opportunities are open (expired ones count until closed).
    mapping open_count: address => u32;
    // OPEN_CAP and OPPORTUNITY_FEE, set by the admin. Unset means the default: 10 and 0.
    mapping settings: u8 => u64;

    fn post(
        public id: field,
        public business: field,
        public field_of_work: u8,
        public facts: Facts,
        public response_key: [field; 2],
        public response_kem: ResponseKem,
        public days: u8,
        public body: Body,
        public valid_until: u32,
    ) -> Final {
        // Only a direct call from the signing account: no program can be a poster.
        assert_eq(std::ctx::caller(), std::ctx::signer());
        assert_neq(id, 0field);
        assert(facts_ok(facts));
        assert(response_key_ok(response_key));
        assert(response_kem_ok(response_kem));
        assert(days_ok(days));
        assert(body_ok(body));
        let name_key: field = business_key(business);
        let poster: address = std::ctx::caller();
        let key: OpportunityKey = OpportunityKey { poster: poster, id: id };
        let open_for: u32 = (days as u32) * BLOCKS_PER_DAY;
        return final {
            // The last block this call may land in: past it, the post is refused, so once the
            // chain is past that block and the opportunity is not there, the call never landed.
            let height: u32 = std::ctx::block_height();
            assert(height <= valid_until);
            assert_eq(settings.get_or_use(OPPORTUNITY_FEE, 0u64), 0u64);
            assert_eq(kalux_names_v1.aleo::owner_of.get(name_key), poster);
            assert_eq(kalux_names_v1.aleo::info.get(name_key).kind, KIND_BUSINESS);
            assert(!opportunities.contains(key));
            let open: u32 = open_count.get_or_use(poster, 0u32);
            assert((open as u64) < settings.get_or_use(OPEN_CAP, DEFAULT_OPEN_CAP));
            opportunities.set(key, Opportunity {
                business: business,
                business_key: name_key,
                poster: poster,
                kind: facts.kind,
                direction: facts.direction,
                place: facts.place,
                value_type: facts.value_type,
                currency: facts.currency,
                value_min: facts.value_min,
                value_max: facts.value_max,
                field_of_work: field_of_work,
                response_key: response_key,
                posted_at: height,
                updated_at: height,
                expires_at: height + open_for,
                status: OPEN,
            });
            bodies.set(key, body);
            response_kems.set(key, response_kem);
            let n: u32 = board_count.get_or_use(0u8, 0u32);
            board_at.set(n, key);
            board_count.set(0u8, n + 1u32);
            let in_field: u32 = field_count.get_or_use(field_of_work, 0u32);
            field_at.set(FieldSlot { field_of_work: field_of_work, index: in_field }, key);
            field_count.set(field_of_work, in_field + 1u32);
            let mine: u32 = business_count.get_or_use(poster, 0u32);
            business_at.set(BusinessSlot { poster: poster, index: mine }, id);
            business_count.set(poster, mine + 1u32);
            open_count.set(poster, open + 1u32);
        };
    }

    // Replaces an open, unexpired opportunity's facts, response key (both halves) and body, and
    // sets it to expire `days` from now. Only the account that posted it, while it still owns the
    // business name. The field of work is not an input, so it stays as posted. Refused in a block
    // above `valid_until`, so an update that did not land in time never replaces a newer one.
    fn update(
        public id: field,
        public facts: Facts,
        public response_key: [field; 2],
        public response_kem: ResponseKem,
        public days: u8,
        public body: Body,
        public valid_until: u32,
    ) -> Final {
        // Only a direct call from the signing account, as `post`.
        assert_eq(std::ctx::caller(), std::ctx::signer());
        assert(facts_ok(facts));
        assert(response_key_ok(response_key));
        assert(response_kem_ok(response_kem));
        assert(days_ok(days));
        assert(body_ok(body));
        let poster: address = std::ctx::caller();
        let key: OpportunityKey = OpportunityKey { poster: poster, id: id };
        let open_for: u32 = (days as u32) * BLOCKS_PER_DAY;
        return final {
            // Only the poster's own key: another account's opportunity is not found.
            let current: Opportunity = opportunities.get(key);
            let height: u32 = std::ctx::block_height();
            assert(height <= valid_until);
            assert_eq(current.status, OPEN);
            assert(height < current.expires_at);
            assert_eq(kalux_names_v1.aleo::owner_of.get(current.business_key), poster);
            assert_eq(kalux_names_v1.aleo::info.get(current.business_key).kind, KIND_BUSINESS);
            opportunities.set(key, Opportunity {
                business: current.business,
                business_key: current.business_key,
                poster: poster,
                kind: facts.kind,
                direction: facts.direction,
                place: facts.place,
                value_type: facts.value_type,
                currency: facts.currency,
                value_min: facts.value_min,
                value_max: facts.value_max,
                field_of_work: current.field_of_work,
                response_key: response_key,
                posted_at: current.posted_at,
                updated_at: height,
                expires_at: height + open_for,
                status: OPEN,
            });
            bodies.set(key, body);
            response_kems.set(key, response_kem);
        };
    }

    // Closes an open opportunity for good, expired or not. Only the account that posted it; it
    // need not still own the business name, so a business that gave its name up can still close.
    // Refused in a block above `valid_until`: a close cannot be undone, so one that did not land
    // in time must not land later, after its poster chose to keep the opportunity.
    fn close(public id: field, public valid_until: u32) -> Final {
        let poster: address = std::ctx::caller();
        let key: OpportunityKey = OpportunityKey { poster: poster, id: id };
        return final {
            let current: Opportunity = opportunities.get(key);
            let height: u32 = std::ctx::block_height();
            assert(height <= valid_until);
            assert_eq(current.status, OPEN);
            opportunities.set(key, with_status(current, CLOSED, height));
            open_count.set(poster, open_count.get(poster) - 1u32);
        };
    }

    // Admin: marks an opportunity removed, open or closed. Its poster can no longer update or
    // close it.
    fn remove(public poster: address, public id: field) -> Final {
        let key: OpportunityKey = OpportunityKey { poster: poster, id: id };
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            let current: Opportunity = opportunities.get(key);
            assert_neq(current.status, REMOVED);
            if current.status == OPEN {
                open_count.set(current.poster, open_count.get(current.poster) - 1u32);
            }
            opportunities.set(key, with_status(current, REMOVED, std::ctx::block_height()));
        };
    }

    // Admin: how many open opportunities one business may hold, 1 to 1,000. It applies to the
    // next `post`; opportunities already open stay open.
    fn set_open_cap(public cap: u64) -> Final {
        assert(cap >= 1u64 && cap <= MAX_OPEN_CAP);
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            settings.set(OPEN_CAP, cap);
        };
    }

    // Admin: the fee for posting an opportunity. `post` runs only while it is 0, so any other
    // value stops new opportunities until an upgrade adds a paid path.
    fn set_opportunity_fee(public fee: u64) -> Final {
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            settings.set(OPPORTUNITY_FEE, fee);
        };
    }

    final fn with_status(o: Opportunity, status: u8, height: u32) -> Opportunity {
        return Opportunity {
            business: o.business,
            business_key: o.business_key,
            poster: o.poster,
            kind: o.kind,
            direction: o.direction,
            place: o.place,
            value_type: o.value_type,
            currency: o.currency,
            value_min: o.value_min,
            value_max: o.value_max,
            field_of_work: o.field_of_work,
            response_key: o.response_key,
            posted_at: o.posted_at,
            updated_at: height,
            expires_at: o.expires_at,
            status: status,
        };
    }

    @admin(address = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z")
    constructor() {}
}
