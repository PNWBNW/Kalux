// Tests for kalux_marks_v1 as deployed, signed by an account that is not the admin.
// programs/run_tests.py makes a throwaway account for each run and writes its private key in
// place of OTHER_SIGNER_PRIVATE_KEY in a temporary copy of this file; no key is kept in the
// repository. Run `leo test` in the program folder directly and this file is not part of it.
//
// The admin's functions refuse this signer's calls twice over: they come from a program, and the
// signer is not the program's owner (programs/README.md, "The admin").
import kalux_names_v1.aleo;
import kalux_marks_v1.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;

program test_kalux_marks_v1_signer.aleo {
    // The control: this signer is someone else, and registering works for them as for anyone.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    fn test_other_signer_registers() -> Final {
        assert_neq(std::ctx::signer(), DEV);
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        return final {
            f1.run();
            assert_eq(kalux_names_v1.aleo::name_of.get(std::ctx::addr()), ACME_KEY);
        };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_add_not_admin_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(std::ctx::signer());
        return final { f1.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_retire_not_admin_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::retire_marker(DEV, 1u32);
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
