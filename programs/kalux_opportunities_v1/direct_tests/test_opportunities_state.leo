// Tests for kalux_opportunities_v1: calls that must fail because of who calls or what the chain
// holds (a person's name, someone else's name or opportunity, a closed opportunity, the cap), and
// the `update` key and KEM refusals that did not fit test_opportunities_key.leo (Leo allows at
// most 31 entry points in one program). A name the admin reserved, removed opportunities, a cap
// the admin set and the fee setting need the admin's functions and are in ../admin_tests/.
// kalux_party_opportunities.aleo is the second account.
// The setup, and why this folder runs only through programs/run_tests.py, is described in
// test_opportunities.leo.
import kalux_names_v1.aleo;
import kalux_opportunities_v1.aleo;
import kalux_party_opportunities.aleo;

const ACME: field = 146820244811142296272462689field;
const RIVAL: field = 8026308904419223922field;
const BEA: field = 6382946field;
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

program test_opportunities_state.aleo {

    @test
    @should_fail
    fn test_person_posting_fails() -> Final {
        // A person's name: only a business name posts.
        let f1: Final = kalux_names_v1.aleo::register(BEA, 2u8, 0u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, BEA, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_unregistered_name_fails() -> Final {
        let f1: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_others_name_fails() -> Final {
        // The party's business name, posted under by the test program.
        let f1: Final = kalux_party_opportunities.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_opportunities_v1.aleo::post(1field, RIVAL, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_released_name_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_names_v1.aleo::release();
        let f3: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_duplicate_id_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, kalux_opportunities_v1.aleo::Body { length: 9u16, words: [2field; 48] }, LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_eleventh_open_fails() -> Final {
        // The cap is 10 while the admin has set none (test_ten_open_by_default is the control).
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::post(2field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::post(3field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f5: Final = kalux_opportunities_v1.aleo::post(4field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f6: Final = kalux_opportunities_v1.aleo::post(5field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f7: Final = kalux_opportunities_v1.aleo::post(6field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f8: Final = kalux_opportunities_v1.aleo::post(7field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f9: Final = kalux_opportunities_v1.aleo::post(8field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f10: Final = kalux_opportunities_v1.aleo::post(9field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f11: Final = kalux_opportunities_v1.aleo::post(10field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f12: Final = kalux_opportunities_v1.aleo::post(11field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); f7.run(); f8.run(); f9.run(); f10.run(); f11.run(); f12.run(); };
    }

    @test
    @should_fail
    fn test_update_others_fails() -> Final {
        // The party's opportunity 5: the test program's key for id 5 finds nothing.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_opportunities.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_opportunities.aleo::post(5field, RIVAL, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::post(6field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f5: Final = kalux_opportunities_v1.aleo::update(5field, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_close_others_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_opportunities.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_opportunities.aleo::post(5field, RIVAL, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::post(6field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f5: Final = kalux_opportunities_v1.aleo::close(5field, LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_update_closed_fails() -> Final {
        // A second opportunity stays open, so the status check is what refuses, not a count.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::post(2field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::close(1field, LATEST);
        let f5: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_close_twice_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::close(1field, LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::close(1field, LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_close_twice_of_two_fails() -> Final {
        // With a second opportunity open the open count would not fall below 0, so the status
        // check is what refuses.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::post(2field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::close(1field, LATEST);
        let f5: Final = kalux_opportunities_v1.aleo::close(1field, LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_close_unknown_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::close(2field, LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_unknown_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(2field, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_zero_id_fails() -> Final {
        // update does not check the id against 0: no opportunity has id 0, so it is not found.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(0field, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_after_release_fails() -> Final {
        // The poster no longer owns the name (test_update_after_take_back is the control).
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_update_kem_alg_255_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 255u8, length: 1184u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_kem_long_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1185u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_kem_ct_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1088u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_kem_far_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 65535u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_kem_2_long_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kalux_opportunities_v1.aleo::ResponseKem { alg: 2u8, length: 1569u16, words: [5field; 51] }, 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_key_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), [0field, 0field], kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_key_four_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), [4field, 0field], kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_key_high_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), [452312848583266388373324160190187140051835877600158453279131187530910662658field, 0field], kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_key_tail_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), [2field, 65536field], kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_key_one_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), [1field, 0field], kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_key_six_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, plain(), [6field, 0field], kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @noupgrade
    constructor() {}
}
