// Tests for kalux_names_v1 signed by an account that is not the admin. programs/run_tests.py
// makes a throwaway account for each run and writes its private key in place of
// OTHER_SIGNER_PRIVATE_KEY in a temporary copy of this file; no key is kept in the repository.
// Run `leo test` in the program folder directly and this file is not part of it.
//
// The admin's functions refuse this signer's calls twice over: they come from a program, and
// the signer is not the program's owner (programs/README.md, "The admin").
import kalux_names_v1.aleo;

const ANA: field = 6385249field;
const ANA_KEY: field = 149035079236213401058343755907464304628712979498220515738714704828461568890field;
const KALUX: field = 517366112619field;
const KALUX_KEY: field = 76993510506104957914822134448200441275707179168022897948396624213565469632field;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;
const KEYS: [field; 16] = [
    76993510506104957914822134448200441275707179168022897948396624213565469632field,
    0field, 0field, 0field, 0field, 0field, 0field, 0field,
    0field, 0field, 0field, 0field, 0field, 0field, 0field, 0field,
];

program test_kalux_names_v1_signer.aleo {
    // The control: this signer is someone else, and registering works for them as for anyone.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    fn test_other_signer_registers() -> Final {
        assert_neq(std::ctx::signer(), DEV);
        let f1: Final = kalux_names_v1.aleo::register(ANA, 2u8, 0u8);
        let f2: Final = kalux_names_v1.aleo::assert_person(ANA_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_open_not_admin_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::open_registration();
        return final { f1.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_reserve_not_admin_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve(KALUX_KEY);
        return final { f1.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_many_not_admin_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve_many(KEYS);
        return final { f1.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_for_not_admin_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve_for(KALUX_KEY, std::ctx::addr());
        return final { f1.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_unreserve_not_admin_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::unreserve(KALUX_KEY);
        return final { f1.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_claim_not_admin_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::claim_reserved(KALUX, 1u8, 1u8);
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
