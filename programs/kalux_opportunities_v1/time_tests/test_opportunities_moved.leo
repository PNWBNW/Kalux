// Tests for kalux_opportunities_v1: a business name that moved to another business.
//
// kalux_names_v1 keeps a released name from anyone but the account that released it for 365
// days, and every call of a `leo test` test lands at one block height, so no test can wait for
// the hold to end. This file runs only through programs/run_tests.py, in a pass of its own
// against a temporary copy in which the hold is over at once: the one line
// `const RELEASE_HOLD_BLOCKS: u32 = 365u32 * BLOCKS_PER_DAY;` of kalux_names_v1 reads `0u32`, so
// the second account (kalux_party_opportunities.aleo) can register a name the test program just
// released. The copy also has the caller stand-in of ../direct_tests/ (test_opportunities.leo
// there says why); nothing else differs, and kalux_opportunities_v1's day is 28,800 blocks here,
// so nothing in this file is refused for an expiry. The runner fails unless it finds the changed
// line exactly once.
//
// Why this matters: `update` checks that its caller still owns the opportunity's business name.
// After a release alone, the next check (the name's kind, which a released name does not have)
// would refuse the update anyway; only when the name belongs to another business does the
// ownership check stand alone.
import kalux_names_v1.aleo;
import kalux_opportunities_v1.aleo;
import kalux_party_opportunities.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const KEY: [field; 2] = [2field, 0field];
// The last block a call may land in: as late as a u32 goes, so no test here is refused for it.
const LATEST: u32 = 4294967295u32;

// An ML-KEM-768 encapsulation key's shape: algorithm 1, 1,184 bytes. The words are opaque to the program.
fn kem() -> kalux_opportunities_v1.aleo::ResponseKem {
    return kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1184u16, words: [5field; 51] };
}

// Subcontracting, offered, on site, no value shown.
fn plain() -> kalux_opportunities_v1.aleo::Facts {
    return kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 1u8, value_type: 0u8, currency: 0u8, value_min: 0u64, value_max: 0u64 };
}

fn words() -> kalux_opportunities_v1.aleo::Body {
    return kalux_opportunities_v1.aleo::Body { length: 9u16, words: [1field; 48] };
}

program test_opportunities_moved.aleo {

    // The control: the name moved to the party, which owns it now as a business; the old poster's
    // opportunity is still there, open, and the old poster can still close it.
    @test
    fn test_name_moved_close_works() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_party_opportunities.aleo::register(ACME, 1u8, 3u8);
        let f5: Final = kalux_opportunities_v1.aleo::close(1field, LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_names_v1.aleo::owner_of.get(ACME_KEY), kalux_party_opportunities.aleo);
            assert_eq(kalux_names_v1.aleo::info.get(ACME_KEY).kind, 1u8);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).status, 1u8);
            f5.run();
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).status, 2u8);
        };
    }

    // The old poster cannot update an opportunity whose name now belongs to another business:
    // the calls of the control above, with an update where it closes.
    @test
    @should_fail
    fn test_update_name_moved_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_party_opportunities.aleo::register(ACME, 1u8, 3u8);
        let f5: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    // And the update is not refused for something else: before the name moves, the same update
    // works in this copy.
    @test
    fn test_update_before_name_moves() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_names_v1.aleo::release();
        let f5: Final = kalux_party_opportunities.aleo::register(ACME, 1u8, 3u8);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_names_v1.aleo::owner_of.get(ACME_KEY), kalux_party_opportunities.aleo);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).status, 1u8);
        };
    }

    // Nor post again under it.
    @test
    @should_fail
    fn test_post_name_moved_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_names_v1.aleo::release();
        let f3: Final = kalux_party_opportunities.aleo::register(ACME, 1u8, 3u8);
        let f4: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    // The new owner posts under it, with the same id the old poster used.
    @test
    fn test_new_owner_posts() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_party_opportunities.aleo::register(ACME, 1u8, 3u8);
        let f5: Final = kalux_party_opportunities.aleo::post(1field, ACME, 3u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_opportunities_v1.aleo::board_count.get(0u8), 2u32);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: kalux_party_opportunities.aleo, id: 1field }).business_key, ACME_KEY);
        };
    }

    @noupgrade
    constructor() {}
}
