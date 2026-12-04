// kalux_names_v1: who owns which name, and what kind of account it is.
//
// A name is lowercase ASCII (a to z, 0 to 9, the hyphen), 3 to 31 characters, starting and
// ending with a letter or digit, with no two hyphens in a row. On chain it is one field: the
// name's bytes read as a little-endian unsigned integer, the first character the least
// significant byte. Names are public by design, so the name itself is the mapping key.
//
// The rules this program holds:
//   - One name per account at a time, first come, first served, free.
//   - An account's kind (1 business, 2 person) is fixed by its first registration and never
//     changes, so a wallet is a business or a person, never both, even after a release.
//   - Names are never transferred. A released name can be registered again only by the account
//     that released it until RELEASE_HOLD_BLOCKS have passed.
//   - The admin can reserve a name nobody holds and no release hold covers, so nobody may
//     register it; unreserve it; and register a reserved name to the admin's own account. It
//     cannot take a name from its owner, or a released name from the account that may take it
//     back.
//   - The admin is the program's owner, the account that deployed it, which the constructor's
//     @admin annotation fixes. Its functions accept only a direct call from that account: a
//     program calling them is refused, even in a transaction the admin signs.
//
// The account that owns a name is the caller of `register`: an account signing for itself, or a
// program calling this one. Other programs read `owner_of` and `info` in their on-chain code,
// or call `assert_business` or `assert_person`.

const KIND_BUSINESS: u8 = 1u8;
const KIND_PERSON: u8 = 2u8;

// About one block every 3 seconds is 28,800 blocks a day. The hold is 365 of those days. If
// blocks come more slowly, the hold lasts longer in days, never shorter.
const BLOCKS_PER_DAY: u32 = 28_800u32;
const RELEASE_HOLD_BLOCKS: u32 = 365u32 * BLOCKS_PER_DAY;

// The characters a name may hold: a to z, 0 to 9, and the hyphen.
fn is_name_char(c: u8) -> bool {
    return (c >= 97u8 && c <= 122u8) || (c >= 48u8 && c <= 57u8) || c == 45u8;
}

// True when `name` decodes to a valid name under the rule above. Runs in the circuit.
fn is_valid_name(name: field) -> bool {
    let bits: [bool; 253] = Serialize::to_bits_raw(name);
    // 31 bytes are 248 bits: nothing may be set above them.
    let ok: bool = true;
    for k: u32 in 248u32..253u32 {
        ok = ok && !bits[k];
    }
    let bytes: [u8; 31] = [0u8; 31];
    for i: u32 in 0u32..31u32 {
        let b: u8 = 0u8;
        for j: u32 in 0u32..8u32 {
            b = b + (bits[i * 8u32 + j] ? (1u8 << j) : 0u8);
        }
        bytes[i] = b;
    }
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
    // name => the account that owns it.
    mapping owner_of: field => address;
    // account => the name it owns now. Removed when the name is released.
    mapping name_of: address => field;
    // name => its kind, field of work and registration height. Removed when the name is released.
    mapping info: field => NameInfo;
    // account => its kind, set by its first registration and kept for good.
    mapping account_kind: address => u8;
    // name => true while the admin reserves it.
    mapping reserved: field => bool;
    // name => who released it last, and when.
    mapping released: field => Release;

    // Registers `name` to the caller. Free.
    fn register(public name: field, public kind: u8, public field_of_work: u8) -> Final {
        assert(is_valid_name(name));
        assert(kind == KIND_BUSINESS || kind == KIND_PERSON);
        assert(fits_kind(kind, field_of_work));
        let account: address = std::ctx::caller();
        return final {
            assert(!reserved.get_or_use(name, false));
            take_name(name, account, kind, field_of_work);
        };
    }

    // Gives up the caller's name. The caller keeps its kind.
    fn release() -> Final {
        let account: address = std::ctx::caller();
        return final {
            let name: field = name_of.get(account);
            assert_eq(owner_of.get(name), account);
            owner_of.remove(name);
            info.remove(name);
            name_of.remove(account);
            released.set(name, Release { by: account, height: std::ctx::block_height() });
        };
    }

    // Admin: nobody may register `name` while it is reserved. Only a name nobody holds and no
    // release hold covers can be reserved, so a reservation never takes a name from its owner,
    // or a released name from the account that may still take it back.
    fn reserve(public name: field) -> Final {
        assert(is_valid_name(name));
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            assert(!owner_of.contains(name));
            if released.contains(name) {
                assert(std::ctx::block_height() - released.get(name).height >= RELEASE_HOLD_BLOCKS);
            }
            reserved.set(name, true);
        };
    }

    // Admin: lifts a reservation.
    fn unreserve(public name: field) -> Final {
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            assert(reserved.get_or_use(name, false));
            reserved.remove(name);
        };
    }

    // Admin: registers a reserved name to the admin's own account, under the same rules as
    // anyone's registration except the reservation. The name stays reserved, so if the admin
    // releases it, nobody else can register it. Like any account, the admin holds one name at a
    // time, and its first registration fixes its kind.
    // Only a valid name can be reserved, so the name is not checked again here.
    fn claim_reserved(public name: field, public kind: u8, public field_of_work: u8) -> Final {
        assert(kind == KIND_BUSINESS || kind == KIND_PERSON);
        assert(fits_kind(kind, field_of_work));
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            assert(reserved.get_or_use(name, false));
            take_name(name, admin_caller, kind, field_of_work);
        };
    }

    // For other programs: fails unless `account` owns `name` and it is a business name.
    fn assert_business(public name: field, public account: address) -> Final {
        return final {
            assert_eq(owner_of.get(name), account);
            assert_eq(info.get(name).kind, KIND_BUSINESS);
        };
    }

    // For other programs: fails unless `account` owns `name` and it is a person's name.
    fn assert_person(public name: field, public account: address) -> Final {
        return final {
            assert_eq(owner_of.get(name), account);
            assert_eq(info.get(name).kind, KIND_PERSON);
        };
    }

    // The on-chain checks and writes every registration shares.
    final fn take_name(name: field, account: address, kind: u8, field_of_work: u8) {
        let height: u32 = std::ctx::block_height();
        // The name is free, and the account holds no name now.
        assert(!owner_of.contains(name));
        assert(!name_of.contains(account));
        // An account keeps the kind of its first registration.
        let before: u8 = account_kind.get_or_use(account, kind);
        assert_eq(before, kind);
        // A released name waits out the hold, unless the account that released it takes it back.
        if released.contains(name) {
            let last: Release = released.get(name);
            assert(last.by == account || height - last.height >= RELEASE_HOLD_BLOCKS);
        }
        owner_of.set(name, account);
        name_of.set(account, name);
        info.set(name, NameInfo { kind: kind, field_of_work: field_of_work, registered_at: height });
        account_kind.set(account, kind);
    }

    @admin(address = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px")
    constructor() {}
}
