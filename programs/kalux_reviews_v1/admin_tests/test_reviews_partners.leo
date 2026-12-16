// Tests for kalux_reviews_v1's admin functions, part 3 of 3: the partner list, `add_partner` and `retire_partner`, called directly by
// the owner. Run with the rest of admin_tests/ (see test_reviews_admin_other.leo for the pass):
// the admin check reads the signer, the development account, which owns the program in
// `leo test`. Each test that must fail stands beside a twin that passes and differs only in the
// faulty call, named in its comment. That a program in the middle is refused, even when the owner
// signs, is tested where the check reads the caller, as committed
// (tests/test_kalux_reviews_v1_check.leo); a signer that is not the owner, in
// test_reviews_admin_other.leo.
import kalux_names_v1.aleo;
import kalux_reviews_v1.aleo;

// 14 days of blocks: a deadline the test ledger's height (below 100) is always before.
const AB: u32 = 403200u32;
// A terms hash: any nonzero field below 2^248.
const TERMS: field = 120865623717656327820523058817543481527400023203589551368693387221558421659field;

program test_reviews_partners.aleo {

    // Two partners added, the second retired: 1 active, 2 retired, 0 and 3 never added. A partner
    // that comes back gets a new id (3).
    @test
    fn test_partners_listed() -> Final {
        let f1: Final = kalux_reviews_v1.aleo::add_partner(1u16);
        let f2: Final = kalux_reviews_v1.aleo::add_partner(2u16);
        let f3: Final = kalux_reviews_v1.aleo::retire_partner(2u16);
        return final {
            assert(!kalux_reviews_v1.aleo::partners.contains(1u16));
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_reviews_v1.aleo::partners.get(1u16), 1u8);
            assert_eq(kalux_reviews_v1.aleo::partners.get(2u16), 2u8);
            assert(!kalux_reviews_v1.aleo::partners.contains(0u16));
            assert(!kalux_reviews_v1.aleo::partners.contains(3u16));
        };
    }

    // One id added, the largest. The twin of the next three.
    @test
    fn test_add_partner_once() -> Final {
        let f1: Final = kalux_reviews_v1.aleo::add_partner(65535u16);
        return final {
            f1.run();
            assert_eq(kalux_reviews_v1.aleo::partners.get(65535u16), 1u8);
        };
    }

    // Twin: test_add_partner_once, id 0, which means no hand-off.
    @test
    @should_fail
    fn test_add_partner_zero_fails() -> Final {
        let f1: Final = kalux_reviews_v1.aleo::add_partner(0u16);
        return final { f1.run(); };
    }

    // Twin: test_add_partner_once, the same id added a second time.
    @test
    @should_fail
    fn test_add_partner_twice_fails() -> Final {
        let f1: Final = kalux_reviews_v1.aleo::add_partner(65535u16);
        let f2: Final = kalux_reviews_v1.aleo::add_partner(65535u16);
        return final { f1.run(); f2.run(); };
    }

    // An id added and retired. The twin of the four below.
    @test
    fn test_retire_once() -> Final {
        let f1: Final = kalux_reviews_v1.aleo::add_partner(1u16);
        let f2: Final = kalux_reviews_v1.aleo::retire_partner(1u16);
        return final {
            f1.run(); f2.run();
            assert_eq(kalux_reviews_v1.aleo::partners.get(1u16), 2u8);
        };
    }

    // Twin: test_retire_once, then added again: a retired id never becomes active again.
    @test
    @should_fail
    fn test_add_retired_fails() -> Final {
        let f1: Final = kalux_reviews_v1.aleo::add_partner(1u16);
        let f2: Final = kalux_reviews_v1.aleo::retire_partner(1u16);
        let f3: Final = kalux_reviews_v1.aleo::add_partner(1u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // Twin: test_retire_once, then retired again.
    @test
    @should_fail
    fn test_retire_twice_fails() -> Final {
        let f1: Final = kalux_reviews_v1.aleo::add_partner(1u16);
        let f2: Final = kalux_reviews_v1.aleo::retire_partner(1u16);
        let f3: Final = kalux_reviews_v1.aleo::retire_partner(1u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // Twin: test_retire_once, an id that was never added (2) retired.
    @test
    @should_fail
    fn test_retire_unknown_fails() -> Final {
        let f1: Final = kalux_reviews_v1.aleo::add_partner(1u16);
        let f2: Final = kalux_reviews_v1.aleo::retire_partner(2u16);
        return final { f1.run(); f2.run(); };
    }

    // `offer` does not read the list: an offer naming a retired partner is made all the same (the
    // apps refuse it, docs/architecture/HANDOFF.md, part 9).
    @test
    fn test_offer_reads_no_list() -> Final {
        let f1: Final = kalux_reviews_v1.aleo::add_partner(1u16);
        let f2: Final = kalux_reviews_v1.aleo::retire_partner(1u16);
        let (o, c, f3): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, TERMS, 1u16, 0field);
        assert_eq(o.partner, 1u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @noupgrade
    constructor() {}
}
