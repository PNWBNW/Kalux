// Tests for kalux_names_v1: what the admin's functions do (reserve, unreserve, claim_reserved).
//
// These run only through programs/run_tests.py, against a temporary copy of the program in which
// the admin check reads the signer instead of the caller: the one line
// `let admin_caller: address = std::ctx::caller();` in each admin function becomes
// `std::ctx::signer()`. The runner fails unless it changes exactly that line, once in each of the
// three admin functions. The copy is needed because every call in `leo test` comes from a test
// program, which the real check refuses; here the signer, the development account, is the
// program's owner, so the check passes and the rest of each function runs as deployed.
//
// The real check (caller, not signer) is tested in ../tests/test_kalux_names_v1_admin_check.leo
// (a program calling is refused, even when the owner signs) and on a local devnode (a direct call
// from the owner works): programs/README.md, "The admin".
//
// Setup otherwise as in ../tests/test_kalux_names_v1.leo: one transaction per test, the test
// program is one account and kalux_party_names.aleo another.
//
// Names, as fields: ana 6385249, acme-bakery 146820244811142296272462689, kalux 517366112619.
import kalux_names_v1.aleo;
import kalux_party_names.aleo;

const ANA: field = 6385249field;
const ACME: field = 146820244811142296272462689field;
const KALUX: field = 517366112619field;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;
const BUSINESS: u8 = 1u8;
const PERSON: u8 = 2u8;

program test_kalux_names_v1_admin.aleo {

    // ---- What must work ----

    @test
    fn test_reserve_and_claim() -> Final {
        // The name goes to the admin's own account, the signer here.
        let f1: Final = kalux_names_v1.aleo::reserve(KALUX);
        let f2: Final = kalux_names_v1.aleo::claim_reserved(KALUX, BUSINESS, 1u8);
        let f3: Final = kalux_names_v1.aleo::assert_business(KALUX, DEV);
        return final {
            f1.run(); f2.run(); f3.run();
            assert(kalux_names_v1.aleo::reserved.get(KALUX));
        };
    }

    @test
    fn test_reserve_unreserve_register() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve(ANA);
        let f2: Final = kalux_names_v1.aleo::unreserve(ANA);
        let f3: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f4: Final = kalux_names_v1.aleo::assert_person(ANA, std::ctx::addr());
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    fn test_take_back_no_reserve() -> Final {
        // The control for test_reserve_inside_hold_fails: the same release, a reservation of
        // another name, and the take-back.
        let f1: Final = kalux_party_names.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_party_names.aleo::release();
        let f3: Final = kalux_names_v1.aleo::reserve(KALUX);
        let f4: Final = kalux_party_names.aleo::register(ANA, PERSON, 0u8);
        let f5: Final = kalux_names_v1.aleo::assert_person(ANA, kalux_party_names.aleo);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    // ---- What must fail ----

    @test
    @should_fail
    fn test_reserved_name_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve(KALUX);
        let f2: Final = kalux_names_v1.aleo::register(KALUX, BUSINESS, 1u8);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_reserved_by_party_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve(KALUX);
        let f2: Final = kalux_party_names.aleo::register(KALUX, PERSON, 0u8);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_reserve_owned_fails() -> Final {
        // A name someone holds cannot be reserved, so the admin can never end up with it.
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::reserve(ANA);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_reserve_inside_hold_fails() -> Final {
        // A released name inside its hold cannot be reserved, so the account that released it
        // keeps its way back (test_take_back_no_reserve).
        let f1: Final = kalux_party_names.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_party_names.aleo::release();
        let f3: Final = kalux_names_v1.aleo::reserve(ANA);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_reserve_malformed_fails() -> Final {
        // "Abc"
        let f1: Final = kalux_names_v1.aleo::reserve(6513217field);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_claim_unreserved_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::claim_reserved(KALUX, BUSINESS, 1u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_claim_bad_kind_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve(KALUX);
        let f2: Final = kalux_names_v1.aleo::claim_reserved(KALUX, BUSINESS, 0u8);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_admin_second_name_fails() -> Final {
        // The admin holds one name at a time too: a second reserved name stays blocked, unused.
        let f1: Final = kalux_names_v1.aleo::reserve(KALUX);
        let f2: Final = kalux_names_v1.aleo::reserve(ACME);
        let f3: Final = kalux_names_v1.aleo::claim_reserved(KALUX, BUSINESS, 1u8);
        let f4: Final = kalux_names_v1.aleo::claim_reserved(ACME, BUSINESS, 1u8);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_unreserve_unset_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::unreserve(KALUX);
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
