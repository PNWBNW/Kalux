// Tests for kalux_marks_v1: ending a mark (`unmark`), and one marker's mark against another's.
// Set up exactly as test_kalux_marks_v1_marker.leo, which says how the marker pass works.
//
// These run only through programs/run_tests.py's marker pass, against a temporary copy in which
// (programs/README.md, kalux_marks_v1, "How it is tested"):
//   - the admin check reads the signer (as in the admin pass), in kalux_marks_v1 and in
//     kalux_names_v1, so these tests can add markers and call `reserve_for`;
//   - `let marker_caller: address = std::ctx::caller();` reads the signer when the caller is one
//     of the test programs of marker_tests/, so a call this test program makes is the
//     development account's own, the admin's; a call made through kalux_party_marks or
//     kalux_party_marks_two is that program's, standing in for two marker accounts that are not
//     the admin;
//   - the caller checks of `mark`, `unmark` (`assert_eq(marker_caller, std::ctx::signer());`) and
//     `accept_mark` (`assert_eq(holder, std::ctx::signer());`) also let those stand-ins through.
// Everything else runs as deployed.
//
// Accounts: DEV, the signer, is the admin, and a marker once it adds itself; this test program
// holds acme-bakery (a business) and is the usual holder; kalux_party_marks (PARTY) and
// kalux_party_marks_two (TWO) are markers the admin adds, and hold rival-co and joes-plumbing.
// Each test is one transaction at one height (programs/README.md, "Tests").
//
// Names, as fields, and their keys as @kalux/chain's nameKey computes them.
import kalux_names_v1.aleo;
import kalux_marks_v1.aleo;
import kalux_party_marks.aleo;
import kalux_party_marks_two.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const RIVAL: field = 8026308904419223922field;
const RIVAL_KEY: field = 155748720392144897384714475823178124972034088679780814881801352227313202747field;
const JOES: field = 8194671492071705952158103203690field;
const JOES_KEY: field = 50271116626347687616839476132596795981958968048717057717207248122204960049field;
const BEA: field = 6382946field;
const BEA_KEY: field = 324185765183191368446148076538054147398865509453594045379850273163336482422field;
const KALUX: field = 517366112619field;
const KALUX_KEY: field = 76993510506104957914822134448200441275707179168022897948396624213565469632field;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;
const NOBODY: address = aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc;
const NEVER: u32 = 4294967295u32;
const DAY: u32 = 28800u32;
// "acme-bakery.com", 15 bytes, packed.
const DOMAIN: [field; 9] = [568219563017521155689319463241212769field, 0field, 0field, 0field, 0field, 0field, 0field, 0field, 0field];
const NO_DOMAIN: [field; 9] = [0field; 9];

program test_kalux_marks_v1_ends.aleo {

    // ---- unmark, and another trusted marker's mark ----

    @test
    fn test_unmark_own() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_ends.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_party_marks.aleo::unmark(ACME_KEY);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            let m: kalux_marks_v1.aleo::Mark = kalux_marks_v1.aleo::marks.get(ACME_KEY);
            assert_eq(m.ended_at, std::ctx::block_height());
            assert_eq(m.ended_by, kalux_party_marks.aleo);
            assert_eq(m.evidence, 7field);
            assert_eq(m.holder, std::ctx::addr());
        };
    }

    @test
    fn test_unmark_accepted() -> Final {
        // An accepted mark ends the same way, and keeps its accepted_at.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_ends.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::accept_mark();
        let f5: Final = kalux_party_marks.aleo::unmark(ACME_KEY);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            let m: kalux_marks_v1.aleo::Mark = kalux_marks_v1.aleo::marks.get(ACME_KEY);
            assert_eq(m.accepted_at, std::ctx::block_height());
            assert_eq(m.ended_by, kalux_party_marks.aleo);
        };
    }

    @test
    fn test_unmark_retired_markers() -> Final {
        // Another marker ends a mark whose marker has been retired.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks_two.aleo);
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_ends.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f5: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, 1u32);
        let f6: Final = kalux_party_marks_two.aleo::unmark(ACME_KEY);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run();
            let m: kalux_marks_v1.aleo::Mark = kalux_marks_v1.aleo::marks.get(ACME_KEY);
            assert_eq(m.ended_by, kalux_party_marks_two.aleo);
            assert_eq(m.ended_at, std::ctx::block_height());
            assert_eq(m.by, kalux_party_marks.aleo);
        };
    }

    @test
    fn test_admin_unmarks_others() -> Final {
        // The admin, added as a marker, ends a mark another trusted marker made.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_ends.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f5: Final = kalux_marks_v1.aleo::unmark(ACME_KEY);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            let m: kalux_marks_v1.aleo::Mark = kalux_marks_v1.aleo::marks.get(ACME_KEY);
            assert_eq(m.ended_by, DEV);
            assert_eq(m.ended_at, std::ctx::block_height());
        };
    }

    @test
    @should_fail
    fn test_unmark_not_a_marker_fails() -> Final {
        // As test_admin_unmarks_others's setup, ended by TWO, never added.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_ends.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_party_marks_two.aleo::unmark(ACME_KEY);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_unmark_retired_fails() -> Final {
        // A retired marker cannot end even its own mark.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_ends.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, 1u32);
        let f5: Final = kalux_party_marks.aleo::unmark(ACME_KEY);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_mark_over_others_fails() -> Final {
        // As test_mark_over_ended (test_kalux_marks_v1_marker.leo), without the unmark: the first mark still stands.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks_two.aleo);
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_ends.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f5: Final = kalux_party_marks_two.aleo::mark(ACME_KEY, test_kalux_marks_v1_ends.aleo, 1u8, 15u16, DOMAIN, 8field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_mark_over_admins_fails() -> Final {
        // The admin's own standing mark is a trusted marker's too.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_ends.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f5: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_ends.aleo, 1u8, 15u16, DOMAIN, 8field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_unmark_others_fails() -> Final {
        // As test_unmark_retired_markers, without the retirement.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks_two.aleo);
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_ends.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f5: Final = kalux_party_marks_two.aleo::unmark(ACME_KEY);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_unmark_no_mark_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_marks.aleo::unmark(ACME_KEY);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_unmark_twice_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_ends.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_party_marks.aleo::unmark(ACME_KEY);
        let f5: Final = kalux_party_marks.aleo::unmark(ACME_KEY);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_unmark_dropped_fails() -> Final {
        // A mark its holder dropped has ended too.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_ends.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::drop_mark();
        let f5: Final = kalux_party_marks.aleo::unmark(ACME_KEY);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @noupgrade
    constructor() {}
}
