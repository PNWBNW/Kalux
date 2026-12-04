// Tests for kalux_names_v1, part 1 of 3: what must work.
//
// How the tests are set up (programs/README.md, "Tests"):
//   - Every test starts from an empty ledger and runs as one transaction, so every call in a test
//     sees the same block height.
//   - The test program is the caller of every program it calls, so a name it registers is owned
//     by this test program's address (`std::ctx::addr()`).
//   - kalux_party_names.aleo is a second account: a name it registers is owned by its address.
//   - The signer is the development account `leo test` uses by default, which also deploys the
//     program and so is its owner, the admin. The admin's functions accept only a direct call
//     from the owner, and here the test program is the caller, so they are refused (see
//     test_kalux_names_v1_admin_check.leo). What they do is tested in ../admin_tests/.
//
// Names, as fields (the name's bytes read as a little-endian integer):
//   ana 6385249, bea 6382946, acme-bakery 146820244811142296272462689, kalux 517366112619,
//   a1b 6435169, 0-9 3747120, and a 31-character name of x.
import kalux_names_v1.aleo;
import kalux_party_names.aleo;

const ANA: field = 6385249field;
const BEA: field = 6382946field;
const ACME: field = 146820244811142296272462689field;
const A1B: field = 6435169field;
const ZERO_NINE: field = 3747120field;
const LONGEST: field = 212853105215654770999211369501264536494981589458898095660767617661605017720field;
const BUSINESS: u8 = 1u8;
const PERSON: u8 = 2u8;

program test_kalux_names_v1.aleo {
    @test
    fn test_register_person() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::assert_person(ANA, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    fn test_register_business() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, BUSINESS, 7u8);
        let f2: Final = kalux_names_v1.aleo::assert_business(ACME, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    fn test_business_field_of_work_255() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, BUSINESS, 255u8);
        let f2: Final = kalux_names_v1.aleo::assert_business(ACME, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    fn test_valid_shapes() -> Final {
        // Digits, a hyphen inside, and the longest name, each by a different account.
        let f1: Final = kalux_names_v1.aleo::register(LONGEST, PERSON, 0u8);
        let f2: Final = kalux_party_names.aleo::register(ZERO_NINE, PERSON, 0u8);
        let f3: Final = kalux_names_v1.aleo::assert_person(LONGEST, std::ctx::addr());
        let f4: Final = kalux_names_v1.aleo::assert_person(ZERO_NINE, kalux_party_names.aleo);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    fn test_digit_inside() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(A1B, PERSON, 0u8);
        return final { f1.run(); };
    }

    @test
    fn test_two_accounts() -> Final {
        let f1: Final = kalux_party_names.aleo::register(BEA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::register(ANA, BUSINESS, 3u8);
        let f3: Final = kalux_names_v1.aleo::assert_person(BEA, kalux_party_names.aleo);
        let f4: Final = kalux_names_v1.aleo::assert_business(ANA, std::ctx::addr());
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    fn test_release_then_new_name() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::release();
        let f3: Final = kalux_names_v1.aleo::register(BEA, PERSON, 0u8);
        let f4: Final = kalux_names_v1.aleo::assert_person(BEA, std::ctx::addr());
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    fn test_release_and_take_back() -> Final {
        // Inside the hold, the account that released a name may take it back.
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::release();
        let f3: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f4: Final = kalux_names_v1.aleo::assert_person(ANA, std::ctx::addr());
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    fn test_party_takes_back() -> Final {
        let f1: Final = kalux_party_names.aleo::register(ANA, BUSINESS, 9u8);
        let f2: Final = kalux_party_names.aleo::release();
        let f3: Final = kalux_party_names.aleo::register(ANA, BUSINESS, 9u8);
        let f4: Final = kalux_names_v1.aleo::assert_business(ANA, kalux_party_names.aleo);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @noupgrade
    constructor() {}
}
