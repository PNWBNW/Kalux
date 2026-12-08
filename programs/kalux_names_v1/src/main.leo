// kalux_names_v1: who owns which name, and what kind of account it is.
//
// A name is lowercase ASCII (a to z, 0 to 9, the hyphen), 3 to 31 characters, starting and
// ending with a letter or digit, with no two hyphens in a row. As an input it is one field: the
// name's bytes read as a little-endian unsigned integer, the first character the least
// significant byte.
//
// Names are not a public directory (decision 12, 2026-12-04). `register` takes the name as a
// private input, checks it in the circuit, and computes its key there:
//
//   key = the first 31 bytes of SHA3-256( "KALUX::NAME_KEY::v1" || the name's 31 bytes ),
//         read as a little-endian unsigned integer
//
// where the name's 31 bytes are its characters followed by zero bytes. Every mapping is keyed by
// the key, and `name_of` holds the key. Nothing public holds the name, and the chain holds no list
// of names: someone who knows a name computes its key and looks it up. But the key is an unsalted
// hash, and every key is public beside its account, so a name can be found by hashing guesses:
// every name of up to 6 characters in under an hour on one CPU core, up to 7 in about a day, and
// longer ones with more hardware or from a list of words and people's names. A name is findable by
// anyone who might guess it. The app computes the same key in the browser (packages/chain,
// name_key.ts).
//
// The rules this program holds:
//   - One name per account at a time, first come, first served, free.
//   - An account's kind (1 business, 2 person) is fixed by its first registration and never
//     changes, so a wallet is a business or a person, never both, even after a release.
//   - Names are never transferred. A released name can be registered again only by the account
//     that released it until RELEASE_HOLD_BLOCKS have passed.
//   - Registration is closed until the admin opens it (`open_registration`), once, for good. So
//     the admin can reserve the app's list before anyone can register a name; `claim_reserved`
//     works before opening.
//   - The admin reserves keys (it publishes hashes; the list of names lives in the app), one at a
//     time or sixteen at a time, and can reserve a key for one account only, so that only that
//     account may register the name, and only as a business. It can reserve only a key nobody
//     holds and no release hold covers, so it cannot take a name from its owner, or a released
//     name from the account that may take it back. It can unreserve a key, and register a reserved name to its own account.
//   - The admin is the program's owner, the account that deployed it, which the constructor's
//     @admin annotation fixes. Its functions accept only a direct call from that account: a
//     program calling them is refused, even in a transaction the admin signs.
//
// The account that owns a name is the caller of `register`: an account signing for itself, or a
// program calling this one. Other programs read `owner_of` and `info` by key in their on-chain
// code, or call `assert_business` or `assert_person`.

const KIND_BUSINESS: u8 = 1u8;
const KIND_PERSON: u8 = 2u8;

// One block every 3 seconds is 28,800 blocks a day. The hold is 365 of those days. While blocks
// come faster than one every 3 seconds, as they do on testnet (about 2.2 seconds on 2026-12-08,
// so a day of blocks is about 17 hours), the hold lasts fewer 24-hour days (about 265).
const BLOCKS_PER_DAY: u32 = 28_800u32;
const RELEASE_HOLD_BLOCKS: u32 = 365u32 * BLOCKS_PER_DAY;

// "KALUX::NAME_KEY::v1" in ASCII: the domain tag of a name's key.
const NAME_KEY_TAG: [u8; 19] = [
    75u8, 65u8, 76u8, 85u8, 88u8, 58u8, 58u8, 78u8, 65u8, 77u8, 69u8, 95u8, 75u8, 69u8, 89u8, 58u8,
    58u8, 118u8, 49u8,
];

// How many keys `reserve_many` takes. Chosen here: 16. Each slot is one write to `reserved`, and
// Leo allows 32 writes in one block, so 32 would fit; but 32 slots make the compiled program
// 80.01 KB instead of 67.13 KB (Leo 4.4.6, 2026-12-04), and a deployment pays mostly for its size,
// and every call carries all its slots, empty or not.
const RESERVE_BATCH: u32 = 16u32;

// The zero address. Nobody holds its key.
const NOBODY: address = aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc;

// The characters a name may hold: a to z, 0 to 9, and the hyphen.
fn is_name_char(c: u8) -> bool {
    return (c >= 97u8 && c <= 122u8) || (c >= 48u8 && c <= 57u8) || c == 45u8;
}

// The 31 bytes a name field holds, and whether anything is set above them.
fn name_bytes(name: field) -> (bool, [u8; 31]) {
    let bits: [bool; 253] = Serialize::to_bits_raw(name);
    // 31 bytes are 248 bits: nothing may be set above them.
    let fits: bool = true;
    for k: u32 in 248u32..253u32 {
        fits = fits && !bits[k];
    }
    let bytes: [u8; 31] = [0u8; 31];
    for i: u32 in 0u32..31u32 {
        let b: u8 = 0u8;
        for j: u32 in 0u32..8u32 {
            b = b + (bits[i * 8u32 + j] ? (1u8 << j) : 0u8);
        }
        bytes[i] = b;
    }
    return (fits, bytes);
}

// True when `bytes` (with nothing set above them) hold a valid name under the rule above.
fn is_valid_name_bytes(fits: bool, bytes: [u8; 31]) -> bool {
    let ok: bool = fits;
    // The characters run from the first byte; after the first zero byte, every byte is zero.
    let ended: bool = false;
    let len: u8 = 0u8;
    let prev: u8 = 0u8;
    for i: u32 in 0u32..31u32 {
        let c: u8 = bytes[i];
        let here: bool = c != 0u8;
        ok = ok && (!here || (!ended && is_name_char(c)));
        // No two hyphens in a row, and no hyphen at the end.
        ok = ok && !(c == 45u8 && prev == 45u8);
        ok = ok && !(c == 0u8 && prev == 45u8);
        ended = ended || !here;
        len = len + (here ? 1u8 : 0u8);
        prev = c;
    }
    ok = ok && prev != 45u8;
    // No hyphen at the start, and at least 3 characters.
    ok = ok && bytes[0u32] != 45u8;
    ok = ok && len >= 3u8;
    return ok;
}

// The key a name is stored under: the first 31 bytes of SHA3-256 over the tag and the name's
// 31 bytes, read as a little-endian unsigned integer. kalux_jobs_v1 computes it the same way.
fn key_of_bytes(bytes: [u8; 31]) -> field {
    let input: [u8; 50] = [0u8; 50];
    for i: u32 in 0u32..19u32 {
        input[i] = NAME_KEY_TAG[i];
    }
    for i: u32 in 0u32..31u32 {
        input[19u32 + i] = bytes[i];
    }
    let digest: [bool; 256] = SHA3_256::hash_to_bits_raw(input);
    let bits: [bool; 253] = [false; 253];
    for i: u32 in 0u32..248u32 {
        bits[i] = digest[i];
    }
    return Deserialize::from_bits_raw::[field](bits);
}

// Checks `name` and returns its key. Fails unless the name is valid.
fn checked_key(name: field) -> field {
    let (fits, bytes): (bool, [u8; 31]) = name_bytes(name);
    assert(is_valid_name_bytes(fits, bytes));
    return key_of_bytes(bytes);
}

// A business names a field of work (a code from 1 to 255, its meaning the app's list); a person
// names none (0).
fn fits_kind(kind: u8, field_of_work: u8) -> bool {
    return (kind == KIND_BUSINESS && field_of_work >= 1u8) || (kind == KIND_PERSON && field_of_work == 0u8);
}

// What is public about a registered name besides its owner.
export struct NameInfo {
    kind: u8,          // 1 business, 2 person
    field_of_work: u8, // 1 to 255 for a business, 0 for a person
    registered_at: u32, // block height of the registration
}

// Who gave a name up, and when.
export struct Release {
    by: address,
    height: u32,
}

program kalux_names_v1.aleo {
    // key => the account that owns the name.
    mapping owner_of: field => address;
    // account => the key of the name it owns now. Removed when the name is released.
    mapping name_of: address => field;
    // key => the name's kind, field of work and registration height. Removed when it is released.
    mapping info: field => NameInfo;
    // account => its kind, set by its first registration and kept for good.
    mapping account_kind: address => u8;
    // key => true while the admin reserves it for nobody.
    mapping reserved: field => bool;
    // key => the one account that may register it, while the admin reserves it for that account.
    mapping reserved_for: field => address;
    // key => who released the name last, and when.
    mapping released: field => Release;
    // 0u8 => true once the admin has opened registration. Unset (closed) when the program is
    // deployed; nothing sets it back.
    mapping registration_open: u8 => bool;

    // Registers `name` to the caller. Free. The name is private; only its key is public.
    //
    // There is no way to register a name under a key that is not its hash: the key is not an
    // input, it is computed here from the name, in the same proof that checks the name.
    fn register(private name: field, public kind: u8, public field_of_work: u8) -> Final {
        let key: field = checked_key(name);
        assert(kind == KIND_BUSINESS || kind == KIND_PERSON);
        assert(fits_kind(kind, field_of_work));
        let account: address = std::ctx::caller();
        return final {
            assert(registration_open.get_or_use(0u8, false));
            assert(!reserved.get_or_use(key, false));
            assert_eq(reserved_for.get_or_use(key, account), account);
            // A name kept for one account is a business's name (decision 13): that account
            // registers it as a business, never as a person.
            assert(!reserved_for.contains(key) || kind == KIND_BUSINESS);
            take_name(key, account, kind, field_of_work);
        };
    }

    // Gives up the caller's name. The caller keeps its kind.
    fn release() -> Final {
        let account: address = std::ctx::caller();
        return final {
            let key: field = name_of.get(account);
            assert_eq(owner_of.get(key), account);
            owner_of.remove(key);
            info.remove(key);
            name_of.remove(account);
            released.set(key, Release { by: account, height: std::ctx::block_height() });
        };
    }

    // Admin: nobody may register the name with this key while it is reserved. Only a key nobody
    // holds and no release hold covers can be reserved, so a reservation never takes a name from
    // its owner, or a released name from the account that may still take it back. A key reserved
    // for one account (`reserve_for`) must be unreserved first.
    fn reserve(public key: field) -> Final {
        assert_neq(key, 0field);
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            assert_reservable(key);
            reserved.set(key, true);
        };
    }

    // Admin: opens registration, for good. Until then `register` refuses every name, so the admin
    // can reserve the app's list first, with nobody able to register one of its names in between.
    fn open_registration() -> Final {
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            registration_open.set(0u8, true);
        };
    }

    // Admin: `reserve` for up to RESERVE_BATCH (16) keys at once. A zero key is an empty slot and
    // is skipped; at least one slot must hold a key. A key `reserve` would refuse (someone holds
    // it, a release hold covers it, or it is reserved for one account) is skipped too and left as
    // it is, so one such key does not keep the others from being reserved. Read `reserved` after
    // the call to see which keys it reserved.
    fn reserve_many(public keys: [field; 16]) -> Final {
        let any: bool = false;
        for i: u32 in 0u32..RESERVE_BATCH {
            any = any || keys[i] != 0field;
        }
        assert(any);
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            for i: u32 in 0u32..RESERVE_BATCH {
                if keys[i] != 0field && is_reservable(keys[i]) {
                    reserved.set(keys[i], true);
                }
            }
        };
    }

    // Admin: reserves a key for one account, so that only `account` may register the name, and
    // only as a business (`register` refuses it as a person's name). This is how a business gets
    // a name kept back for it, once the admin has checked who it is. A plain
    // reservation of the key is replaced. The same rules as `reserve`: nobody holds the key and no
    // release hold covers it.
    fn reserve_for(public key: field, public account: address) -> Final {
        assert_neq(key, 0field);
        assert_neq(account, NOBODY);
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            assert(!owner_of.contains(key));
            assert_hold_over(key);
            if reserved.contains(key) {
                reserved.remove(key);
            }
            reserved_for.set(key, account);
        };
    }

    // Admin: lifts a reservation, for nobody or for one account.
    fn unreserve(public key: field) -> Final {
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            let plain: bool = reserved.get_or_use(key, false);
            let for_one: bool = reserved_for.contains(key);
            assert(plain || for_one);
            if plain {
                reserved.remove(key);
            }
            if for_one {
                reserved_for.remove(key);
            }
        };
    }

    // Admin: registers a reserved name to the admin's own account, under the same rules as
    // anyone's registration except the reservation. The name is private, as in `register`, and
    // checked the same way. The key stays reserved, so if the admin releases the name, nobody
    // else can register it. Like any account, the admin holds one name at a time, and its first
    // registration fixes its kind.
    fn claim_reserved(private name: field, public kind: u8, public field_of_work: u8) -> Final {
        let key: field = checked_key(name);
        assert(kind == KIND_BUSINESS || kind == KIND_PERSON);
        assert(fits_kind(kind, field_of_work));
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            assert(reserved.get_or_use(key, false));
            take_name(key, admin_caller, kind, field_of_work);
        };
    }

    // For other programs: fails unless `account` owns the name with this key and it is a business
    // name.
    fn assert_business(public key: field, public account: address) -> Final {
        return final {
            assert_eq(owner_of.get(key), account);
            assert_eq(info.get(key).kind, KIND_BUSINESS);
        };
    }

    // For other programs: fails unless `account` owns the name with this key and it is a person's
    // name.
    fn assert_person(public key: field, public account: address) -> Final {
        return final {
            assert_eq(owner_of.get(key), account);
            assert_eq(info.get(key).kind, KIND_PERSON);
        };
    }

    // True unless a release hold covers the key: it was never released, or its last release was
    // at least RELEASE_HOLD_BLOCKS ago.
    final fn hold_is_over(key: field) -> bool {
        // An unreleased key reads as released at height 0, which cannot underflow; the first test
        // decides for it anyway.
        let last: Release = released.get_or_use(key, Release { by: NOBODY, height: 0u32 });
        return !released.contains(key) || std::ctx::block_height() - last.height >= RELEASE_HOLD_BLOCKS;
    }

    // A released name inside its hold cannot be reserved.
    final fn assert_hold_over(key: field) {
        assert(hold_is_over(key));
    }

    // What `reserve` requires of a key, and what `reserve_many` checks before reserving one:
    // nobody holds it, no release hold covers it, and it is not reserved for one account.
    final fn is_reservable(key: field) -> bool {
        return !owner_of.contains(key) && hold_is_over(key) && !reserved_for.contains(key);
    }

    final fn assert_reservable(key: field) {
        assert(is_reservable(key));
    }

    // The on-chain checks and writes every registration shares.
    final fn take_name(key: field, account: address, kind: u8, field_of_work: u8) {
        let height: u32 = std::ctx::block_height();
        // The name is free, and the account holds no name now.
        assert(!owner_of.contains(key));
        assert(!name_of.contains(account));
        // An account keeps the kind of its first registration.
        let before: u8 = account_kind.get_or_use(account, kind);
        assert_eq(before, kind);
        // A released name waits out the hold, unless the account that released it takes it back.
        if released.contains(key) {
            let last: Release = released.get(key);
            assert(last.by == account || height - last.height >= RELEASE_HOLD_BLOCKS);
        }
        owner_of.set(key, account);
        name_of.set(account, key);
        info.set(key, NameInfo { kind: kind, field_of_work: field_of_work, registered_at: height });
        account_kind.set(account, kind);
    }

    @admin(address = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z")
    constructor() {}
}
