// Tests for kalux_marks_v1: what the admin's functions do (add_marker, retire_marker).
//
// These run only through programs/run_tests.py, against a temporary copy of the program in which
// the admin check reads the signer instead of the caller: the one line
// `let admin_caller: address = std::ctx::caller();` in each admin function becomes
// `std::ctx::signer()`. The runner fails unless it changes exactly that line, once in each of the
// two admin functions; kalux_names_v1's copy has the same change. Here the signer, the
// development account, is the program's owner, so the check passes and the rest of each function
// runs as deployed.
//
// The real check (caller, not signer) is tested in ../tests/test_kalux_marks_v1_check.leo and
// ../signer_tests/. Every test is one transaction at one block height (programs/README.md,
// "Tests"), and that height is at least 2, so
// `void_from` 1 or 2 is not above it.
import kalux_marks_v1.aleo;
import kalux_party_marks.aleo;

const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;
const NOBODY: address = aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc;
const NEVER: u32 = 4294967295u32;

program test_kalux_marks_v1_admin.aleo {

    // ---- What must work ----

    @test
    fn test_add_marker() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        return final {
            f1.run();
            let m: kalux_marks_v1.aleo::Marker = kalux_marks_v1.aleo::markers.get(kalux_party_marks.aleo);
            assert_eq(m.added_at, std::ctx::block_height());
            assert_eq(m.void_from, NEVER);
        };
    }

    @test
    fn test_admin_adds_itself() -> Final {
        // The admin may be a marker too (it must be one to mark).
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        return final {
            f1.run(); f2.run();
            assert_eq(kalux_marks_v1.aleo::markers.get(DEV).void_from, NEVER);
            assert_eq(kalux_marks_v1.aleo::markers.get(kalux_party_marks.aleo).void_from, NEVER);
        };
    }

    @test
    fn test_retire_marker() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, 1u32);
        return final {
            f1.run(); f2.run();
            let m: kalux_marks_v1.aleo::Marker = kalux_marks_v1.aleo::markers.get(kalux_party_marks.aleo);
            assert_eq(m.void_from, 1u32);
            assert_eq(m.added_at, std::ctx::block_height());
        };
    }

    @test
    fn test_retire_again_earlier() -> Final {
        // A second call moves `void_from` earlier, when the admin learns a key leaked earlier.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, 2u32);
        let f3: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, 1u32);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_marks_v1.aleo::markers.get(kalux_party_marks.aleo).void_from, 1u32);
        };
    }

    // ---- What must fail ----

    @test
    @should_fail
    fn test_add_nobody_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(NOBODY);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_add_twice_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_add_retired_fails() -> Final {
        // Retirement is permanent: a retired marker cannot be added again.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, 1u32);
        let f3: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_retire_never_added_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, 1u32);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_retire_above_height_fails() -> Final {
        // Below the stored NEVER, so only the height refuses it.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, 4294967294u32);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_retire_never_fails() -> Final {
        // NEVER is the stored value of a trusted marker: not below it.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, NEVER);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_retire_again_same_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, 1u32);
        let f3: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, 1u32);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_retire_again_later_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, 1u32);
        let f3: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, 2u32);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @noupgrade
    constructor() {}
}
