// Tests for kalux_opportunities_v1: the response key. Its P-256 half is in the opportunity
// (33 bytes packed: 0x02 or 0x03, then x); its ML-KEM half is in `response_kems`, accepted as
// algorithm 1 with exactly 1,184 bytes (ML-KEM-768) or algorithm 2 with exactly 1,568
// (ML-KEM-1024), the rule kalux_jobs_v1 has for a hiring key. Each must-fail test makes a call
// that works in test_opportunities_input.leo (test_control_posts) or
// test_opportunities_update.leo (test_control_updates) with one half changed.
// The setup, and why this folder runs only through programs/run_tests.py, is described in
// test_opportunities.leo.
import kalux_names_v1.aleo;
import kalux_opportunities_v1.aleo;
import kalux_party_opportunities.aleo;

const ACME: field = 146820244811142296272462689field;
const RIVAL: field = 8026308904419223922field;
const KEY: [field; 2] = [2field, 0field];
const KEY_ODD: [field; 2] = [228810132122998301870851594391326655668821058943169737211283987430092661763field, 65535field];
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

program test_opportunities_key.aleo {

    // ---- What must work ----

    @test
    fn test_kem_kept_with_opportunity() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1184u16, words: [9field; 51] }, 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run();
            let k: kalux_opportunities_v1.aleo::ResponseKem = kalux_opportunities_v1.aleo::response_kems.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field });
            assert_eq(k.alg, 1u8);
            assert_eq(k.length, 1184u16);
            assert_eq(k.words[0u32], 9field);
            assert_eq(k.words[50u32], 9field);
        };
    }

    @test
    fn test_key_replaced_by_update() -> Final {
        // update may replace both halves of the response key. The chain keeps only the new key; the
        // poster's app keeps the old one, so responses sealed to it still open.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1184u16, words: [9field; 51] }, 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY_ODD, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1184u16, words: [4field; 51] }, 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_opportunities_v1.aleo::response_kems.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).words[50u32], 4field);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).response_key, KEY_ODD);
        };
    }

    @test
    fn test_kem_per_poster() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_opportunities.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1184u16, words: [9field; 51] }, 5u8, words(), LATEST);
        let f4: Final = kalux_party_opportunities.aleo::post(1field, RIVAL, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1184u16, words: [3field; 51] }, 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_opportunities_v1.aleo::response_kems.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).words[0u32], 9field);
            assert_eq(kalux_opportunities_v1.aleo::response_kems.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: kalux_party_opportunities.aleo, id: 1field }).words[0u32], 3field);
        };
    }

    @test
    fn test_kem_1024() -> Final {
        // Algorithm 2 (P-256 with ML-KEM-1024) with its length of exactly 1,568 bytes is accepted by
        // post and by update, and an update can move a key from one algorithm to the other.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 2u8, length: 1568u16, words: [9field; 51] }, 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 2u8, length: 1568u16, words: [4field; 51] }, 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::post(2field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f5: Final = kalux_opportunities_v1.aleo::update(2field, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 2u8, length: 1568u16, words: [6field; 51] }, 5u8, words(), LATEST);
        let f6: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1184u16, words: [7field; 51] }, 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run();
            assert_eq(kalux_opportunities_v1.aleo::response_kems.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).alg, 1u8);
            assert_eq(kalux_opportunities_v1.aleo::response_kems.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).length, 1184u16);
            assert_eq(kalux_opportunities_v1.aleo::response_kems.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 2field }).alg, 2u8);
            assert_eq(kalux_opportunities_v1.aleo::response_kems.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 2field }).length, 1568u16);
            assert_eq(kalux_opportunities_v1.aleo::response_kems.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 2field }).words[50u32], 6field);
        };
    }

    // ---- What must fail: the P-256 half ----

    @test
    @should_fail
    fn test_key_zero_fails() -> Final {
        // The lowest byte is 0x00.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), [0field, 0field], kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_key_prefix_four_fails() -> Final {
        // The lowest byte is 0x04, an uncompressed point's prefix.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), [4field, 0field], kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_key_prefix_one_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), [1field, 0field], kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_key_prefix_six_fails() -> Final {
        // The lowest byte is 0x06: bit 2 set; only 0x02 and 0x03 are a key's prefix.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), [6field, 0field], kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_key_prefix_seven_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), [7field, 0field], kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_key_high_bits_fail() -> Final {
        // A bit set above the first field's 31 bytes.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), [452312848583266388373324160190187140051835877600158453279131187530910662658field, 0field], kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_key_tail_too_long_fails() -> Final {
        // More than 2 bytes in the second field.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), [2field, 65536field], kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    // ---- What must fail: the ML-KEM half ----

    @test
    @should_fail
    fn test_kem_alg_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 0u8, length: 1184u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_1024_short_fails() -> Final {
        // Algorithm 2 with ML-KEM-768's length.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 2u8, length: 1184u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_768_long_fails() -> Final {
        // Algorithm 1 with ML-KEM-1024's length.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1568u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_alg_three_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 3u8, length: 1184u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_alg_three_long_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 3u8, length: 1568u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_alg_max_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 255u8, length: 1184u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_one_short_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1183u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_one_long_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1185u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_empty_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 0u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_ct_length_fails() -> Final {
        // 1,088 bytes is an ML-KEM-768 ciphertext's length, not a key's.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1088u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_far_over_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 65535u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_1024_one_short_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 2u8, length: 1567u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_1024_one_long_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 2u8, length: 1569u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_update_kem_alg_0_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 0u8, length: 1184u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_kem_alg_3_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 3u8, length: 1184u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_kem_2_short_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 2u8, length: 1184u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_kem_1_long_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1568u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_kem_short_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1183u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_kem_empty_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 0u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @noupgrade
    constructor() {}
}
