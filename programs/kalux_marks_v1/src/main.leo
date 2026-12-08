// kalux_marks_v1: business marks. A mark is a public statement by a marker, an account the admin
// adds, that at a given block it checked some facts about the business account that holds, or has
// been given, a name (kalux_names_v1). It says what was checked, never more.
//
//   add_marker     the admin adds a marker account, once ever
//   retire_marker  the admin retires a marker from a height on; can run again with an earlier one
//   mark           a trusted marker marks a business name's key for its account
//   unmark         a trusted marker ends a mark: its own, a retired marker's, or (the admin) any
//   accept_mark    the holder accepts the mark on its own name, naming what it read; only then
//                  does the app show it
//   drop_mark      the holder ends the mark on its own name
//
// What is public: every mark (holder, marker, checks, domain, evidence commitment, heights, who
// ended it) and every marker (when it was added, from when its marks are void). Marks are public
// on purpose: a mark is for strangers to read. So anyone can list every marked business's
// account, name key and domain. Nothing counts anything: there is no number of marks per marker
// or per business. The evidence the marker kept is in the marker's own vault; on chain there is
// only a salted commitment to it (`evidence`), which reveals nothing without the salt and record.
//
// `checks` is a set of bits. The app knows 1 (the business's website names this account),
// 2 (its DNS names this account), 4 (the marker judged the domain the organisation's own) and
// 8 (a business with this name is in a public business register). The rules here: at least one
// bit; bit 4 needs bit 1 or 2; bits 1 and 2 need a domain, and a domain needs bit 1 or 2. Any
// other bit (16 to 128) is accepted, so a new kind of check needs no upgrade; the app shows no
// mark with a bit it does not know.
//
// The domain is lowercase ASCII, 4 to 253 bytes, packed (programs/README.md, Encodings) into
// `[field; 9]`, its length beside it. The program checks the length and that every field past the
// length's chunks is 0; that the bytes are a valid domain, and the app's marking policy, are the
// app's to check (Known limits, "Only lengths are checked").
//
// Who may act: every marker and holder function reads its caller in one line, and `mark`,
// `unmark` and `accept_mark` also require the caller to be the signer, so only an account signing
// for itself can mark or accept, never a program. A name held by a program can never show a mark.
// The admin is the program's owner (the constructor's @admin annotation); `add_marker` and
// `retire_marker` accept only a direct call from it. To mark, the admin must add itself as a
// marker like anyone else; as the admin it may then also end or replace another trusted marker's
// mark.
//
// Expiry, a name changing hands and a retired marker all happen with no write here, so whether
// the app shows a mark is decided by the app from these mappings, kalux_names_v1's and the
// latest height (`markStanding` in packages/chain).
//
// An end that does not count: when the admin retires a marker from a height at or below an end
// that marker made, the app ignores that end, so the mark shows again. `unmark` and `drop_mark`
// treat such a mark as not ended (`no_end_counts`), so a trusted marker or the holder can end it.
// `accept_mark` does not: a mark ended before it was accepted needs a new mark.
//
// No fee, no fee setting, no money: this program imports no token program. Kalux never moves job
// money. The constructor is @admin, so the admin can upgrade it during the beta.

import kalux_names_v1.aleo;

// kalux_names_v1's kinds.
const KIND_BUSINESS: u8 = 1u8;
const KIND_PERSON: u8 = 2u8;

// One block every 3 seconds is 28,800 blocks a day. A mark lasts 1 to 400 of those days. While
// blocks come faster than one every 3 seconds, as they do on testnet (about 2.2 seconds on
// 2026-12-08, so a day of blocks is about 17 hours), a mark lasts fewer 24-hour days (400 of
// them are about 290).
const BLOCKS_PER_DAY: u32 = 28_800u32;
const MAX_DAYS: u16 = 400u16;

// The check bits the program has rules for.
const DOMAIN_FILE: u8 = 1u8;
const DOMAIN_DNS: u8 = 2u8;
const OFFICIAL_DOMAIN: u8 = 4u8;

// A domain: 4 to 253 bytes, in 9 fields of 31 bytes (279 bytes of room).
const MIN_DOMAIN_BYTES: u16 = 4u16;
const MAX_DOMAIN_BYTES: u16 = 253u16;
const DOMAIN_FIELDS: u32 = 9u32;
const FIELD_BYTES: u16 = 31u16;

// `void_from` while a marker is trusted.
const NEVER: u32 = 4294967295u32;

// The zero address. Nobody holds its key.
const NOBODY: address = aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc;

// The latest mark of a name key.
export struct Mark {
    holder: address,     // the account the mark is for
    by: address,         // the marker that made it
    checks: u8,          // bits (above)
    domain_len: u16,     // 0 when neither domain bit is set; else 4 to 253
    domain: [field; 9],  // the domain, lowercase ASCII, packed bytes; 0 past the length
    evidence: field,     // the salted commitment to the marker's record; never 0
    marked_at: u32,      // block height
    expires_at: u32,     // marked_at + days * 28,800
    accepted_at: u32,    // 0 until the holder accepts it
    ended_at: u32,       // 0 while it stands; the height it was ended
    ended_by: address,   // the zero address while it stands; else who ended it: the holder (with
                         // drop_mark or, if the holder is itself a marker, unmark) or a marker
}

// A marker account: when the admin added it, and from which height its marks and ends are void.
export struct Marker {
    added_at: u32,
    void_from: u32,      // NEVER while trusted
}

// True when `checks`, `domain_len` and `domain` follow the rules above.
fn checks_fit(checks: u8, domain_len: u16, domain: [field; 9]) -> bool {
    let domain_bit: bool = (checks & (DOMAIN_FILE | DOMAIN_DNS)) != 0u8;
    let official: bool = (checks & OFFICIAL_DOMAIN) != 0u8;
    let ok: bool = checks != 0u8;
    ok = ok && (!official || domain_bit);
    ok = ok && (domain_bit ? (domain_len >= MIN_DOMAIN_BYTES && domain_len <= MAX_DOMAIN_BYTES) : domain_len == 0u16);
    // The fields the length needs; every field past them is 0.
    let used: u16 = (domain_len + FIELD_BYTES - 1u16) / FIELD_BYTES;
    for i: u32 in 0u32..DOMAIN_FIELDS {
        ok = ok && ((i as u16) < used || domain[i] == 0field);
    }
    return ok;
}

program kalux_marks_v1.aleo {
    // name key => its latest mark.
    mapping marks: field => Mark;
    // marker account => when it was added, and from when its marks are void.
    mapping markers: address => Marker;

    // Admin: adds a marker. An address is added once, ever: a retired marker stays retired, and a
    // key that comes back into use gets a new account.
    fn add_marker(public marker: address) -> Final {
        assert_neq(marker, NOBODY);
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            assert(!markers.contains(marker));
            markers.set(marker, Marker { added_at: std::ctx::block_height(), void_from: NEVER });
        };
    }

    // Admin: retires a marker from `void_from` on. Every mark it made at or after that height stops
    // showing, every end it made at or after it is ignored, and it can make no new mark or end.
    // `void_from` can only move earlier, and never past the current height, so this runs again
    // when the admin learns a key leaked before it was retired.
    fn retire_marker(public marker: address, public void_from: u32) -> Final {
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            let current: Marker = markers.get(marker);
            assert(void_from < current.void_from);
            assert(void_from <= std::ctx::block_height());
            markers.set(marker, Marker { added_at: current.added_at, void_from: void_from });
        };
    }

    // A trusted marker marks `key` for `account`, for `days` days. The account must hold the key
    // as a business name, or the key must be reserved for the account (kalux_names_v1
    // `reserve_for`) with nobody holding it. A key's earlier mark is replaced unless it still
    // stands for another trusted marker (only the admin replaces that). A renewal is a new mark:
    // the holder accepts it again.
    fn mark(
        public key: field,
        public account: address,
        public checks: u8,
        public domain_len: u16,
        public domain: [field; 9],
        public evidence: field,
        public days: u16,
    ) -> Final {
        let marker_caller: address = std::ctx::caller();
        assert_eq(marker_caller, std::ctx::signer());
        assert_neq(account, marker_caller);
        assert_neq(key, 0field);
        assert_neq(account, NOBODY);
        assert_neq(evidence, 0field);
        assert(days >= 1u16 && days <= MAX_DAYS);
        assert(checks_fit(checks, domain_len, domain));
        let lasts: u32 = (days as u32) * BLOCKS_PER_DAY;
        return final {
            let height: u32 = std::ctx::block_height();
            assert_eq(markers.get(marker_caller).void_from, NEVER);
            // Held by the account as a business name, or kept for it and held by nobody.
            if kalux_names_v1.aleo::owner_of.contains(key) {
                assert_eq(kalux_names_v1.aleo::owner_of.get(key), account);
                assert_eq(kalux_names_v1.aleo::info.get(key).kind, KIND_BUSINESS);
            } else {
                assert_eq(kalux_names_v1.aleo::reserved_for.get(key), account);
            }
            assert_neq(kalux_names_v1.aleo::account_kind.get_or_use(account, 0u8), KIND_PERSON);
            // A mark that still stands for another trusted marker is that marker's to end; only the
            // admin replaces it.
            if marks.contains(key) {
                let old: Mark = marks.get(key);
                let stands: bool = old.ended_by == NOBODY && height < old.expires_at;
                let others: bool = old.by != marker_caller && markers.get(old.by).void_from == NEVER;
                assert(!(stands && others) || marker_caller == std::ctx::program_owner());
            }
            marks.set(key, Mark {
                holder: account,
                by: marker_caller,
                checks: checks,
                domain_len: domain_len,
                domain: domain,
                evidence: evidence,
                marked_at: height,
                expires_at: height + lasts,
                accepted_at: 0u32,
                ended_at: 0u32,
                ended_by: NOBODY,
            });
        };
    }

    // A trusted marker ends the mark of `key`: its own, or one made by a retired marker; the admin,
    // added as a marker, any. Records who ended it; no reason is public. A mark that already ended
    // is refused, unless that end does not count (`no_end_counts`).
    fn unmark(public key: field) -> Final {
        let marker_caller: address = std::ctx::caller();
        assert_eq(marker_caller, std::ctx::signer());
        return final {
            assert_eq(markers.get(marker_caller).void_from, NEVER);
            let current: Mark = marks.get(key);
            let ender: Marker = markers.get_or_use(current.ended_by, Marker { added_at: 0u32, void_from: NEVER });
            assert(no_end_counts(current, ender));
            let mine: bool = current.by == marker_caller;
            let retired: bool = markers.get(current.by).void_from != NEVER;
            assert(mine || retired || marker_caller == std::ctx::program_owner());
            marks.set(key, ended(current, std::ctx::block_height(), marker_caller));
        };
    }

    // The holder accepts the mark on the business name it holds now. The name is read from
    // kalux_names_v1 (`name_of[caller]`), never an input. The inputs are what the holder read in
    // the mark: its checks, its domain and its evidence commitment. The mark in the mapping must
    // hold exactly those, so a mark that was replaced after the holder read it is not accepted in
    // its place. Refused unless the mark is for the caller, not yet accepted, not ended and not
    // expired.
    fn accept_mark(
        public checks: u8,
        public domain_len: u16,
        public domain: [field; 9],
        public evidence: field,
    ) -> Final {
        let holder: address = std::ctx::caller();
        assert_eq(holder, std::ctx::signer());
        return final {
            let height: u32 = std::ctx::block_height();
            let key: field = kalux_names_v1.aleo::name_of.get(holder);
            assert_eq(kalux_names_v1.aleo::info.get(key).kind, KIND_BUSINESS);
            let current: Mark = marks.get(key);
            assert_eq(current.holder, holder);
            assert_eq(current.checks, checks);
            assert_eq(current.domain_len, domain_len);
            assert_eq(current.domain, domain);
            assert_eq(current.evidence, evidence);
            assert_eq(current.accepted_at, 0u32);
            assert_eq(current.ended_by, NOBODY);
            assert(height < current.expires_at);
            marks.set(key, Mark {
                holder: current.holder,
                by: current.by,
                checks: current.checks,
                domain_len: current.domain_len,
                domain: current.domain,
                evidence: current.evidence,
                marked_at: current.marked_at,
                expires_at: current.expires_at,
                accepted_at: height,
                ended_at: 0u32,
                ended_by: NOBODY,
            });
        };
    }

    // The holder ends the mark on the name it holds now, accepted or not. Records the holder as
    // who ended it. A mark that already ended is refused, unless that end does not count
    // (`no_end_counts`).
    fn drop_mark() -> Final {
        let holder: address = std::ctx::caller();
        return final {
            let key: field = kalux_names_v1.aleo::name_of.get(holder);
            let current: Mark = marks.get(key);
            assert_eq(current.holder, holder);
            let ender: Marker = markers.get_or_use(current.ended_by, Marker { added_at: 0u32, void_from: NEVER });
            assert(no_end_counts(current, ender));
            marks.set(key, ended(current, std::ctx::block_height(), holder));
        };
    }

    // True when `m` has no end that counts: it has not ended, or it was ended by a marker, not its
    // holder, whose marks and ends the admin has made void from a height at or below that end
    // (`ender` is that marker's entry in `markers`). The app ignores such an end too.
    final fn no_end_counts(m: Mark, ender: Marker) -> bool {
        return m.ended_by == NOBODY || (m.ended_by != m.holder && ender.void_from <= m.ended_at);
    }

    final fn ended(m: Mark, height: u32, by: address) -> Mark {
        return Mark {
            holder: m.holder,
            by: m.by,
            checks: m.checks,
            domain_len: m.domain_len,
            domain: m.domain,
            evidence: m.evidence,
            marked_at: m.marked_at,
            expires_at: m.expires_at,
            accepted_at: m.accepted_at,
            ended_at: height,
            ended_by: by,
        };
    }

    @admin(address = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z")
    constructor() {}
}
