// Tests for kalux_names_v1, part 2 of 3: inputs that must fail (kind, field of work, the name's form).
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

program test_kalux_names_v1_input.aleo {
    @test
    @should_fail
    fn test_kind_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ANA, 0u8, 0u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_kind_three_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ANA, 3u8, 0u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_business_no_field_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, BUSINESS, 0u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_person_with_field_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 7u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_zero_name_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(0field, PERSON, 0u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_two_characters_fails() -> Final {
        // "ab"
        let f1: Final = kalux_names_v1.aleo::register(25185field, PERSON, 0u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_uppercase_fails() -> Final {
        // "Abc"
        let f1: Final = kalux_names_v1.aleo::register(6513217field, PERSON, 0u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_leading_hyphen_fails() -> Final {
        // "-ab"
        let f1: Final = kalux_names_v1.aleo::register(6447405field, PERSON, 0u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_trailing_hyphen_fails() -> Final {
        // "ab-"
        let f1: Final = kalux_names_v1.aleo::register(2974305field, PERSON, 0u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_double_hyphen_fails() -> Final {
        // "a--b"
        let f1: Final = kalux_names_v1.aleo::register(1647127905field, PERSON, 0u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_space_fails() -> Final {
        // "a b"
        let f1: Final = kalux_names_v1.aleo::register(6430817field, PERSON, 0u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_underscore_fails() -> Final {
        // "a_b"
        let f1: Final = kalux_names_v1.aleo::register(6446945field, PERSON, 0u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_zero_byte_inside_fails() -> Final {
        // "ab", a zero byte, "c"
        let f1: Final = kalux_names_v1.aleo::register(1660969569field, PERSON, 0u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_bits_above_31_bytes_fail() -> Final {
        // "abc" with bit 248 set: not 31 bytes.
        let f1: Final = kalux_names_v1.aleo::register(452312848583266388373324160190187140051835877600158453279131187530917175905field, PERSON, 0u8);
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
    fn test_reserve_malformed_fails() -> Final {
        // "Abc"
        let f1: Final = kalux_names_v1.aleo::reserve(6513217field);
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
