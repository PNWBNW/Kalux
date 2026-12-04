// kalux_listings_v1: the directory of business listings.
//
// A listing is what a business says about itself: a packed body (headline, area, description,
// written by the app) and whether it is taking clients. It is public on purpose: anyone can read
// it and filter on its field of work.
//
//   publish    a new listing under a business name the caller owns
//   update     replaces a listed listing's body and its taking-clients switch (its owner only)
//   withdraw   withdraws a listing for good (its owner only)
//   remove     the admin's moderation tool: the listing stays on chain, marked removed, and every
//              honest app hides it
//
// A listing is keyed by its poster's account and an id the app chooses (`ListingKey`), so each
// account has its own ids: no other account can take an id first and make a publish fail.
//
// Who may publish: the caller must own the business name in kalux_names_v1, read from that
// program's mappings in this program's on-chain code. Reading a mapping is not a call, so every
// function here is a single program call. A listing publishes its business name, so `publish`
// takes the name in the clear and computes its key in the circuit, exactly as kalux_names_v1 does
// (`business_key`, below); the ownership check reads kalux_names_v1's mappings by that key.
//
// The field of work is not an input: `publish` reads it from the name's entry in kalux_names_v1
// (`info`), so a listing starts in the field its business registered, and `update` refuses to
// run if that field has changed. A business that releases its name and takes it back in another
// field leaves its old listings listed under the old field until it withdraws them; readers hide
// a listing whose field is no longer its name's (programs/README.md).
//
// The directory is read by index without a server: `board_count[0u8]` is how many listings were
// ever published and `board_at[i]` the key of the i-th; `field_count[f]` and `field_at` do the same
// for one field of work; `business_count` and `business_at` for one business account.
//
// The admin is the program's owner, the account that deployed it, which the constructor's @admin
// annotation fixes. Its functions accept only a direct call from that account: a program calling
// them is refused, even in a transaction the admin signs.
//
// No fee in v1: whether a listing costs anything is not decided. This program imports no token
// program and moves no money. `settings[LISTING_FEE]` is 0 today and `publish` requires it to be
// 0, so a later upgrade can add a paid path without changing `publish`'s inputs.

import kalux_names_v1.aleo;

// kalux_names_v1's kind for a business.
const KIND_BUSINESS: u8 = 1u8;

// A listing's status.
const LISTED: u8 = 1u8;
const WITHDRAWN: u8 = 2u8;
const REMOVED: u8 = 3u8;

// The body: headline, area and description, packed and compressed by the app.
const BODY_BYTES: u16 = 1488u16; // 48 fields of 31 bytes

// "KALUX::NAME_KEY::v1" in ASCII: kalux_names_v1's domain tag for a name's key.
const NAME_KEY_TAG: [u8; 19] = [
    75u8, 65u8, 76u8, 85u8, 88u8, 58u8, 58u8, 78u8, 65u8, 77u8, 69u8, 95u8, 75u8, 69u8, 89u8, 58u8,
    58u8, 118u8, 49u8,
];

// Keys of `settings`.
const OPEN_CAP: u8 = 0u8;      // how many listed listings one business may hold
const LISTING_FEE: u8 = 1u8;   // must be 0 for `publish` to run
const DEFAULT_OPEN_CAP: u64 = 5u64;
const MAX_OPEN_CAP: u64 = 100u64;

// The listing as the directory holds it.
export struct Listing {
    business: field,      // the business name, encoded as in kalux_names_v1
    business_key: field,  // its key in kalux_names_v1, computed from `business` by `publish`
    poster: address,      // the account that published it
    field_of_work: u8,    // 1 to 255: the business name's field in kalux_names_v1
    taking_clients: bool,
    listed_at: u32,
    updated_at: u32,
    status: u8,           // 1 listed, 2 withdrawn, 3 removed
}

// The packed body and its true length in bytes.
export struct Body {
    length: u16,
    words: [field; 48],
}

// A listing's key: the account that published it and the id the app chose. Ids are per account.
export struct ListingKey {
    poster: address,
    id: field,
}

// A key of the per-business index.
export struct BusinessSlot {
    poster: address,
    index: u32,
}

// A key of the per-field index.
export struct FieldSlot {
    field_of_work: u8,
    index: u32,
}

// The key kalux_names_v1 stores `name` under, computed exactly as it does: the first 31 bytes of
// SHA3-256 over the tag and the name's 31 bytes, read as a little-endian unsigned integer. Fails
// when anything is set above the name's 31 bytes, so the key fixes the field: a listing's
// `business` is exactly the field its poster registered. The name's form is not checked again
// here: only a valid name can be registered, and the ownership check finds nothing under any
// other key.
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

fn body_ok(b: Body) -> bool {
    return b.length >= 1u16 && b.length <= BODY_BYTES;
}

program kalux_listings_v1.aleo {
    // (poster, listing id) => the listing.
    mapping listings: ListingKey => Listing;
    // (poster, listing id) => its body.
    mapping bodies: ListingKey => Body;
    // 0u8 => how many listings were ever published.
    mapping board_count: u8 => u32;
    // i => the key of the i-th listing ever published, counting from 0.
    mapping board_at: u32 => ListingKey;
    // field of work => how many listings were ever published in it.
    mapping field_count: u8 => u32;
    // (field of work, i) => the key of the i-th listing ever published in that field.
    mapping field_at: FieldSlot => ListingKey;
    // business account => how many listings it ever published.
    mapping business_count: address => u32;
    // (business account, i) => the id of its i-th listing (its key is that account and this id).
    mapping business_at: BusinessSlot => field;
    // business account => how many of its listings are listed (not withdrawn or removed).
    mapping open_count: address => u32;
    // OPEN_CAP and LISTING_FEE, set by the admin. Unset means the default: 5 and 0.
    mapping settings: u8 => u64;

    fn publish(
        public listing_id: field,
        public business: field,
        public taking_clients: bool,
        public body: Body,
    ) -> Final {
        assert_neq(listing_id, 0field);
        assert(body_ok(body));
        let name_key: field = business_key(business);
        let poster: address = std::ctx::caller();
        let key: ListingKey = ListingKey { poster: poster, id: listing_id };
        return final {
            assert_eq(settings.get_or_use(LISTING_FEE, 0u64), 0u64);
            assert_eq(kalux_names_v1.aleo::owner_of.get(name_key), poster);
            let name: kalux_names_v1.aleo::NameInfo = kalux_names_v1.aleo::info.get(name_key);
            assert_eq(name.kind, KIND_BUSINESS);
            assert(!listings.contains(key));
            let open: u32 = open_count.get_or_use(poster, 0u32);
            assert((open as u64) < settings.get_or_use(OPEN_CAP, DEFAULT_OPEN_CAP));
            let height: u32 = std::ctx::block_height();
            listings.set(key, Listing {
                business: business,
                business_key: name_key,
                poster: poster,
                field_of_work: name.field_of_work,
                taking_clients: taking_clients,
                listed_at: height,
                updated_at: height,
                status: LISTED,
            });
            bodies.set(key, body);
            let n: u32 = board_count.get_or_use(0u8, 0u32);
            board_at.set(n, key);
            board_count.set(0u8, n + 1u32);
            let in_field: u32 = field_count.get_or_use(name.field_of_work, 0u32);
            field_at.set(FieldSlot { field_of_work: name.field_of_work, index: in_field }, key);
            field_count.set(name.field_of_work, in_field + 1u32);
            let mine: u32 = business_count.get_or_use(poster, 0u32);
            business_at.set(BusinessSlot { poster: poster, index: mine }, listing_id);
            business_count.set(poster, mine + 1u32);
            open_count.set(poster, open + 1u32);
        };
    }

    // Replaces a listed listing's body and taking-clients switch. Only the account that published
    // it, while it still owns the business name and the name is still in the listing's field.
    fn update(public listing_id: field, public taking_clients: bool, public body: Body) -> Final {
        assert(body_ok(body));
        let poster: address = std::ctx::caller();
        let key: ListingKey = ListingKey { poster: poster, id: listing_id };
        return final {
            // Only the poster's own key: another account's listing is not found.
            let current: Listing = listings.get(key);
            assert_eq(current.status, LISTED);
            assert_eq(kalux_names_v1.aleo::owner_of.get(current.business_key), poster);
            let name: kalux_names_v1.aleo::NameInfo = kalux_names_v1.aleo::info.get(current.business_key);
            assert_eq(name.kind, KIND_BUSINESS);
            assert_eq(name.field_of_work, current.field_of_work);
            listings.set(key, Listing {
                business: current.business,
                business_key: current.business_key,
                poster: poster,
                field_of_work: current.field_of_work,
                taking_clients: taking_clients,
                listed_at: current.listed_at,
                updated_at: std::ctx::block_height(),
                status: LISTED,
            });
            bodies.set(key, body);
        };
    }

    // Withdraws a listed listing for good. Only the account that published it; it need not still
    // own the business name, so a business that gave its name up can still withdraw.
    fn withdraw(public listing_id: field) -> Final {
        let poster: address = std::ctx::caller();
        let key: ListingKey = ListingKey { poster: poster, id: listing_id };
        return final {
            let current: Listing = listings.get(key);
            assert_eq(current.status, LISTED);
            listings.set(key, with_status(current, WITHDRAWN, std::ctx::block_height()));
            open_count.set(poster, open_count.get(poster) - 1u32);
        };
    }

    // Admin: marks a listing removed, listed or withdrawn. Its owner can no longer update or
    // withdraw it.
    fn remove(public poster: address, public listing_id: field) -> Final {
        let key: ListingKey = ListingKey { poster: poster, id: listing_id };
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            let current: Listing = listings.get(key);
            assert_neq(current.status, REMOVED);
            if current.status == LISTED {
                open_count.set(current.poster, open_count.get(current.poster) - 1u32);
            }
            listings.set(key, with_status(current, REMOVED, std::ctx::block_height()));
        };
    }

    // Admin: how many listed listings one business may hold, 1 to 100. It applies to the next
    // `publish`; listings already listed stay listed.
    fn set_open_cap(public cap: u64) -> Final {
        assert(cap >= 1u64 && cap <= MAX_OPEN_CAP);
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            settings.set(OPEN_CAP, cap);
        };
    }

    // Admin: the listing fee. `publish` runs only while it is 0, so any other value stops new
    // listings until an upgrade adds a paid path.
    fn set_listing_fee(public fee: u64) -> Final {
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            settings.set(LISTING_FEE, fee);
        };
    }

    final fn with_status(l: Listing, status: u8, height: u32) -> Listing {
        return Listing {
            business: l.business,
            business_key: l.business_key,
            poster: l.poster,
            field_of_work: l.field_of_work,
            taking_clients: l.taking_clients,
            listed_at: l.listed_at,
            updated_at: height,
            status: status,
        };
    }

    @admin(address = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z")
    constructor() {}
}
