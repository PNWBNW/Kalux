// Tests for kalux_marks_v1 in the marker pass, signed by an account that is not the admin and was
// never added as a marker. programs/run_tests.py makes a throwaway account for each run and writes
// its private key in place of OTHER_SIGNER_PRIVATE_KEY in a temporary copy of this file; no key is
// kept in the repository.
//
// In this pass a call this test program makes to `mark` or `unmark` is the signer's own (set up as
// test_kalux_marks_v1_marker.leo says), so here it is the throwaway account's: an account that is
// not a marker, which `mark` and `unmark` must refuse. Nobody can add a marker in these tests (the
// admin's functions refuse this signer), so the refusal of `unmark` has a second cause too: there
// is no mark. The single-cause tests (a marker never added) are test_mark_not_a_marker_fails in
// test_kalux_marks_v1_marker.leo and test_unmark_never_added_fails in test_kalux_marks_v1_ends.leo.
import kalux_names_v1.aleo;
import kalux_marks_v1.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;
// "acme-bakery.com", 15 bytes, packed.
const DOMAIN: [field; 9] = [568219563017521155689319463241212769field, 0field, 0field, 0field, 0field, 0field, 0field, 0field, 0field];

program test_kalux_marks_v1_msigner.aleo {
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
    fn test_mark_not_a_marker_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_msigner.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_unmark_not_a_marker_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_marks_v1.aleo::unmark(ACME_KEY);
        return final { f1.run(); f2.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_add_self_fails() -> Final {
        // Not the admin: it cannot add itself, even with the admin check reading the signer.
        let f1: Final = kalux_marks_v1.aleo::add_marker(std::ctx::signer());
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
