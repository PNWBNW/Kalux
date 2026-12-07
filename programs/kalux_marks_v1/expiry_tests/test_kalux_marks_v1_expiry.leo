// Tests for kalux_marks_v1: a mark at its expiry.
//
// A test is one transaction at one height, so no test can wait for a mark to expire. These run
// only in programs/run_tests.py's expiry pass: the marker pass's copy (set up as
// ../marker_tests/test_kalux_marks_v1_marker.leo says) with one more line changed, the day's
// length, `const BLOCKS_PER_DAY: u32 = 28_800u32;`, set to 0 blocks. Every mark then expires at
// the height it is made: `expires_at` equals `marked_at`, whatever `days` is. Nothing else differs.
//
// Each test here makes the calls of a test in ../marker_tests/ whose outcome is the opposite, or
// the same, with a 28,800-block day; the comment on each names it. Run against the committed day,
// test_accept_at_expiry_fails and test_mark_over_expired fail.
//
// Accounts as in the marker pass: this test program holds acme-bakery (a business) and is the
// holder; kalux_party_marks (PARTY) and kalux_party_marks_two (TWO) are markers the admin adds,
// neither of them the admin.
import kalux_names_v1.aleo;
import kalux_marks_v1.aleo;
import kalux_party_marks.aleo;
import kalux_party_marks_two.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const NOBODY: address = aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc;
const ME: address = test_kalux_marks_v1_expiry.aleo;
// "acme-bakery.com", 15 bytes, packed.
const DOMAIN: [field; 9] = [568219563017521155689319463241212769field, 0field, 0field, 0field, 0field, 0field, 0field, 0field, 0field];

program test_kalux_marks_v1_expiry.aleo {
    @test
    fn test_mark_expires_where_made() -> Final {
        // The control: with a day of 0 blocks a mark is made as ever, and expires at its own height.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_marks.aleo::mark(ACME_KEY, ME, 1u8, 15u16, DOMAIN, 7field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run();
            let m: kalux_marks_v1.aleo::Mark = kalux_marks_v1.aleo::marks.get(ACME_KEY);
            assert_eq(m.marked_at, std::ctx::block_height());
            assert_eq(m.expires_at, std::ctx::block_height());
            assert_eq(m.holder, std::ctx::addr());
            assert_eq(m.ended_by, NOBODY);
        };
    }

    @test
    @should_fail
    fn test_accept_at_expiry_fails() -> Final {
        // The control, then the holder's accept at the height the mark expires: too late. With a
        // 28,800-block day these calls are accepted (marker_tests, test_unmark_accepted's first
        // four calls).
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_marks.aleo::mark(ACME_KEY, ME, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    fn test_mark_over_expired() -> Final {
        // Another trusted marker, not the admin, marks a key whose mark has expired and was never
        // ended. With a 28,800-block day these calls are refused (marker_tests,
        // test_mark_over_others_fails).
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks_two.aleo);
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_party_marks.aleo::mark(ACME_KEY, ME, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f5: Final = kalux_party_marks_two.aleo::mark(ACME_KEY, ME, 1u8, 15u16, DOMAIN, 8field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).by, kalux_party_marks.aleo);
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).ended_by, NOBODY);
            f5.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).by, kalux_party_marks_two.aleo);
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).evidence, 8field);
        };
    }

    @test
    fn test_unmark_expired() -> Final {
        // Its marker ends an expired mark, as it ends a standing one (marker_tests,
        // test_unmark_own): expiry does not stop an end being recorded.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_marks.aleo::mark(ACME_KEY, ME, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_party_marks.aleo::unmark(ACME_KEY);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).ended_by, kalux_party_marks.aleo);
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).ended_at, std::ctx::block_height());
        };
    }

    @test
    fn test_drop_expired() -> Final {
        // The holder ends an expired mark, as it ends a standing one (marker_tests, test_drop).
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_marks.aleo::mark(ACME_KEY, ME, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::drop_mark();
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).ended_by, std::ctx::addr());
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).ended_at, std::ctx::block_height());
        };
    }

    @noupgrade
    constructor() {}
}
