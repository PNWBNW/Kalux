// Tests for kalux_opportunities_v1: an opportunity that has expired.
//
// Every call of a `leo test` test lands at one block height, so no test can wait for an expiry.
// This file runs only through programs/run_tests.py, in a pass of its own against a temporary
// copy in which a day has no blocks: the one line `const BLOCKS_PER_DAY: u32 = 28_800u32;` of
// kalux_opportunities_v1 reads `0u32`, so an opportunity expires at the height it was posted at
// (`expires_at = height + days x 0`), which is the height of every later call in the test. The
// copy also has the caller stand-in of ../direct_tests/ (test_opportunities.leo there says why);
// nothing else differs. The runner fails unless it finds the changed line exactly once.
//
// The control for the update refused here is ../direct_tests/test_opportunities_update.leo's
// test_control_updates: the same post and update, with a day at 28,800 blocks, work.
import kalux_names_v1.aleo;
import kalux_opportunities_v1.aleo;

const ACME: field = 146820244811142296272462689field;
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

program test_opportunities_expiry.aleo {

    // The copy is what this file needs: the opportunity posted here expires at the height it was
    // posted at, and is still open.
    @test
    fn test_expires_at_once_here() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 30u8, words(), LATEST);
        return final {
            f1.run(); f2.run();
            let o: kalux_opportunities_v1.aleo::Opportunity = kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field });
            assert_eq(o.expires_at, std::ctx::block_height());
            assert_eq(o.posted_at, std::ctx::block_height());
            assert_eq(o.status, 1u8);
        };
    }

    // From `expires_at` on, the poster cannot update it, so an expired opportunity is never
    // brought back with a new expiry.
    @test
    @should_fail
    fn test_update_at_expiry_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 30u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kem(), 30u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // An expired opportunity still counts as open, and its poster can close it.
    @test
    fn test_close_at_expiry() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 30u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::close(1field, LATEST);
        return final {
            f1.run(); f2.run();
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
            f3.run();
            let o: kalux_opportunities_v1.aleo::Opportunity = kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field });
            assert_eq(o.expires_at, std::ctx::block_height());
            assert_eq(o.status, 2u8);
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 0u32);
        };
    }

    @noupgrade
    constructor() {}
}
