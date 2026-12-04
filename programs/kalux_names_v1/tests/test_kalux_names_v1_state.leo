// Tests for kalux_names_v1, part 3 of 3: calls that must fail because of what the chain holds
// (a taken, held, reserved or released name, a second name, a kind already fixed).
//
// How the tests are set up (programs/README.md, "Tests"):
//   - Every test starts from an empty ledger and runs as one transaction, so every call in a test
//     sees the same block height.
//   - The test program is the caller of every program it calls, so a name it registers is owned
//     by this test program's address (`std::ctx::addr()`).
//   - kalux_party_names.aleo is a second account: a name it registers is owned by its address.
//   - The signer is the development account `leo test` uses by default, which is also the
//     placeholder ADMIN, so the admin's functions succeed here. The refusals of a different
//     signer are in ../signer_tests/, run by programs/run_tests.py with a key made for the run.
//
// Names, as fields (the name's bytes read as a little-endian integer):
//   ana 6385249, bea 6382946, acme-bakery 146820244811142296272462689, kalux 517366112619,
//   a1b 6435169, 0-9 3747120, and a 31-character name of x.
import kalux_names_v1.aleo;
import kalux_party_names.aleo;

const ANA: field = 6385249field;
const BEA: field = 6382946field;
const ACME: field = 146820244811142296272462689field;
const KALUX: field = 517366112619field;
const A1B: field = 6435169field;
const ZERO_NINE: field = 3747120field;
const LONGEST: field = 212853105215654770999211369501264536494981589458898095660767617661605017720field;
const ADMIN: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;
const BUSINESS: u8 = 1u8;
const PERSON: u8 = 2u8;

program test_kalux_names_v1_state.aleo {
    @test
    @should_fail
    fn test_taken_name_fails() -> Final {
        let f1: Final = kalux_party_names.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_second_name_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::register(BEA, PERSON, 0u8);
        return final { f1.run(); f2.run(); };
    }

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
    fn test_release_no_name_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::release();
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_release_others_fails() -> Final {
        // The party owns ana; the test program owns nothing, so it has nothing to release.
        let f1: Final = kalux_party_names.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::release();
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_release_twice_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::release();
        let f3: Final = kalux_names_v1.aleo::release();
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_hold_keeps_others_fails() -> Final {
        // The party releases ana; inside the hold, another account cannot register it.
        let f1: Final = kalux_party_names.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_party_names.aleo::release();
        let f3: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_kind_is_for_good_fails() -> Final {
        // A person's account that releases its name cannot come back as a business.
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::release();
        let f3: Final = kalux_names_v1.aleo::register(ACME, BUSINESS, 7u8);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_kind_kept_business_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, BUSINESS, 7u8);
        let f2: Final = kalux_names_v1.aleo::release();
        let f3: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_claim_unreserved_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::claim_reserved(KALUX, BUSINESS, 1u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_claim_owned_name_fails() -> Final {
        // The admin cannot take a name from its owner by reserving and claiming it.
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::reserve(ANA);
        let f3: Final = kalux_names_v1.aleo::claim_reserved(ANA, PERSON, 0u8);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_admin_second_name_fails() -> Final {
        // The admin holds one name at a time too.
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

    @test
    @should_fail
    fn test_business_on_person_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::assert_business(ANA, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_person_on_business_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, BUSINESS, 7u8);
        let f2: Final = kalux_names_v1.aleo::assert_person(ACME, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_business_wrong_acct_fails() -> Final {
        let f1: Final = kalux_party_names.aleo::register(ACME, BUSINESS, 7u8);
        let f2: Final = kalux_names_v1.aleo::assert_business(ACME, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_assert_unregistered_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::assert_person(ANA, std::ctx::addr());
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_assert_after_release_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::release();
        let f3: Final = kalux_names_v1.aleo::assert_person(ANA, std::ctx::addr());
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @noupgrade
    constructor() {}
}
