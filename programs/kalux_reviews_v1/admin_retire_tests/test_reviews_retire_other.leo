// Tests for kalux_reviews_v1's `retire_partner`, refused for a signer who is not the program's
// owner by its admin check alone. programs/run_tests.py makes a throwaway account for each run and
// writes its private key in place of OTHER_SIGNER_PRIVATE_KEY in a temporary copy of this file; no
// key is kept in the repository.
//
// This file runs alone, in the retire pass (run_tests.py, RETIRE_LINES): the admin pass's copy
// (the admin check reads the signer when the caller is this test program, see
// ../admin_tests/test_reviews_admin_other.leo), with one more line changed: `add_partner` has no
// admin check, so any signer can add an id. `retire_partner` needs an id that was added, so
// without that change a signer who is not the owner could only retire an id nobody added, which
// is refused whatever the admin check does. Here the id is active, and the must-fail test stands
// beside a twin that makes the same two calls signed by the owner and works: the signer is the only
// difference.
import kalux_reviews_v1.aleo;

// The development account `leo test` signs with by default: the program's owner in the copy.
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;

program test_reviews_retire_other.aleo {

    // The twin: the owner adds id 1 and retires it.
    @test
    fn test_retire_as_owner_works() -> Final {
        assert_eq(std::ctx::signer(), DEV);
        let f1: Final = kalux_reviews_v1.aleo::add_partner(1u16);
        let f2: Final = kalux_reviews_v1.aleo::retire_partner(1u16);
        return final {
            f1.run(); f2.run();
            assert_eq(kalux_reviews_v1.aleo::partners.get(1u16), 2u8);
        };
    }

    // The other signer adds id 1 (no admin check in this copy) and can see it active, so only
    // `retire_partner`'s admin check is left to refuse its retiring it.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    fn test_other_adds_here() -> Final {
        assert_neq(std::ctx::signer(), DEV);
        let f1: Final = kalux_reviews_v1.aleo::add_partner(1u16);
        return final {
            f1.run();
            assert_eq(kalux_reviews_v1.aleo::partners.get(1u16), 1u8);
        };
    }

    // Twin: test_retire_as_owner_works, signed by an account that is not the owner.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_retire_other_fails() -> Final {
        assert_neq(std::ctx::signer(), DEV);
        let f1: Final = kalux_reviews_v1.aleo::add_partner(1u16);
        let f2: Final = kalux_reviews_v1.aleo::retire_partner(1u16);
        return final { f1.run(); f2.run(); };
    }

    @noupgrade
    constructor() {}
}
