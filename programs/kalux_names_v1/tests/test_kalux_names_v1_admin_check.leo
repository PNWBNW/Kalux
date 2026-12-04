// Tests for kalux_names_v1: the admin check. The admin's functions (open_registration, reserve,
// reserve_many, reserve_for, unreserve, claim_reserved) accept only a direct call from the program's owner. Here
// the signer is the development account `leo test` uses by default, which deploys the program and
// so is its owner, and every call still comes from a program (this test program, or
// kalux_party_names.aleo in the middle), so every call must be refused. That is the case of a
// transaction the admin signs for some other program which then calls into this one.
//
// The other side, a direct call from the owner that works, cannot be made from `leo test` (every
// call in a test comes from a test program). It was made on a local devnode; the commands and
// the output are in programs/README.md, "The admin". What the admin's functions do once the
// check passes is tested in ../admin_tests/.
import kalux_names_v1.aleo;
import kalux_party_names.aleo;

const ANA: field = 6385249field;
const KALUX: field = 517366112619field;
const KALUX_KEY: field = 76993510506104957914822134448200441275707179168022897948396624213565469632field;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;
const KEYS: [field; 16] = [
    76993510506104957914822134448200441275707179168022897948396624213565469632field,
    0field, 0field, 0field, 0field, 0field, 0field, 0field,
    0field, 0field, 0field, 0field, 0field, 0field, 0field, 0field,
];

program test_kalux_names_v1_admin_check.aleo {
    // The control: the signer of these tests is the development account, the address the
    // constructor's @admin annotation names in the test copy, so the program's owner. What makes
    // the calls below fail is only that a program makes them.
    @test
    fn test_signer_is_the_owner() -> Final {
        assert_eq(std::ctx::signer(), DEV);
        let f1: Final = kalux_names_v1.aleo::register(ANA, 2u8, 0u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_open_by_program_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::open_registration();
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_open_via_party_fails() -> Final {
        let f1: Final = kalux_party_names.aleo::open_registration();
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_reserve_by_program_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve(KALUX_KEY);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_reserve_via_party_fails() -> Final {
        // A harmless-looking program in the middle, in a transaction the owner signs.
        let f1: Final = kalux_party_names.aleo::reserve(KALUX_KEY);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_many_by_program_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve_many(KEYS);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_many_via_party_fails() -> Final {
        let f1: Final = kalux_party_names.aleo::reserve_many(KEYS);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_for_by_program_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve_for(KALUX_KEY, std::ctx::addr());
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_for_via_party_fails() -> Final {
        let f1: Final = kalux_party_names.aleo::reserve_for(KALUX_KEY, kalux_party_names.aleo);
        return final { f1.run(); };
    }

    // unreserve and claim_reserved would also fail here because nothing is reserved (nothing can
    // be, from a test program). They are kept to show the call is refused; the reserve tests
    // above are the ones that fail on the admin check alone.
    @test
    @should_fail
    fn test_unreserve_by_program_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::unreserve(KALUX_KEY);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_claim_by_program_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::claim_reserved(KALUX, 1u8, 1u8);
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
