// Tests for kalux_opportunities_v1: the last block a post, an update or a close may land in
// (`valid_until`).
// The setup, and why this folder runs only through programs/run_tests.py, is described in
// test_opportunities.leo.
import kalux_names_v1.aleo;
import kalux_opportunities_v1.aleo;
import kalux_party_opportunities.aleo;

const ACME: field = 146820244811142296272462689field;
const RIVAL: field = 8026308904419223922field;
const KEY: [field; 2] = [2field, 0field];
// Another key of the right shape (first byte 0x03), so a landed update shows.
const KEY_NEW: [field; 2] = [3field, 0field];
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

program test_opportunities_bound.aleo {

    // `valid_until`: the last block a call may land in. In `leo test` every block height is above
    // 3 (test_heights_are_above_three), so a post, an update or a close bounded at 0 or at 3 lands
    // too late and must be refused, while the same call bounded at LATEST lands
    // (test_post_in_window, test_update_in_window, test_close_in_window). Each must-fail test
    // differs from its control in that one number.
    // The exact height a test runs at is not fixed, so the edge itself (height equal to
    // valid_until) is not tested here.

    @test
    fn test_heights_are_above_three() -> Final {
        return final { assert(std::ctx::block_height() > 3u32); };
    }

    @test
    fn test_post_in_window() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run();
            assert(kalux_opportunities_v1.aleo::opportunities.contains(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }));
        };
    }

    @test
    @should_fail
    fn test_valid_until_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), 0u32);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_valid_until_three_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), 3u32);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_late_second_account_fails() -> Final {
        // The bound holds for the second account too (its post in window works:
        // test_opportunities.leo, test_two_businesses).
        let f1: Final = kalux_party_opportunities.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_opportunities.aleo::post(1field, RIVAL, 7u8, plain(), KEY, kem(), 5u8, words(), 2u32);
        return final { f1.run(); f2.run(); };
    }

    // ---- update ----

    // The control: the update the three tests below make, bounded at LATEST, lands and is kept.
    @test
    fn test_update_in_window() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY_NEW, kem(), 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).response_key, KEY_NEW);
        };
    }

    @test
    @should_fail
    fn test_update_until_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY_NEW, kem(), 5u8, words(), 0u32);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_until_three_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY_NEW, kem(), 5u8, words(), 3u32);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // The second account: its update in window works, and the same update bounded at 2 is refused.
    @test
    fn test_party_updates_in_window() -> Final {
        let f1: Final = kalux_party_opportunities.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_opportunities.aleo::post(1field, RIVAL, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_party_opportunities.aleo::update(1field, plain(), KEY_NEW, kem(), 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: kalux_party_opportunities.aleo, id: 1field }).response_key, KEY_NEW);
        };
    }

    @test
    @should_fail
    fn test_late_party_update_fails() -> Final {
        let f1: Final = kalux_party_opportunities.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_opportunities.aleo::post(1field, RIVAL, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_party_opportunities.aleo::update(1field, plain(), KEY_NEW, kem(), 5u8, words(), 2u32);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // ---- close ----

    // The control: the close the two tests below make, bounded at LATEST, lands.
    @test
    fn test_close_in_window() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::close(1field, LATEST);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).status, 2u8);
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 0u32);
        };
    }

    @test
    @should_fail
    fn test_close_until_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::close(1field, 0u32);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_close_until_three_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::close(1field, 3u32);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @noupgrade
    constructor() {}
}
