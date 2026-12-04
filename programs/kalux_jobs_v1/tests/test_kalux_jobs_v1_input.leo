// Tests for kalux_jobs_v1, part 2 of 3: inputs that must fail. Each test registers a business
// name first, so the input under test is the only thing wrong. The setup is described in
// test_kalux_jobs_v1.leo.
import kalux_names_v1.aleo;
import kalux_jobs_v1.aleo;
import kalux_party_jobs.aleo;

const ACME: field = 146820244811142296272462689field;
const RIVAL: field = 8026308904419223922field;
const BEA: field = 6382946field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
// acme-bakery with bit 250 set: the same 31 bytes, a different field.
const ACME_HIGH: field = 1809251394333065553493296640760748560207343510400780633361335892419915113313field;
const KEY: [field; 2] = [2field, 0field];
// The last block a post may land in: as late as a u32 goes, so no test here is refused for it.
const LATEST: u32 = 4294967295u32;

// An ML-KEM-768 encapsulation key's shape: algorithm 1, 1,184 bytes. The words are opaque to the program.
fn kem() -> kalux_jobs_v1.aleo::HiringKem {
    return kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [5field; 51] };
}

program test_kalux_jobs_v1_input.aleo {

    // `valid_until`: the last block a post may land in. In `leo test` every block height is above
    // 3 (test_heights_are_above_three), so a post bounded at 0 or at 3 lands too late and must be
    // refused, while the same post bounded at LATEST lands (test_post_within_valid_until_lands).
    // The exact height a test runs at is not fixed, so the edge itself (height equal to
    // valid_until) is not tested here.

    @test
    fn test_heights_are_above_three() -> Final {
        return final { assert(std::ctx::block_height() > 3u32); };
    }

    @test
    fn test_post_within_valid_until_lands() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final {
            f1.run(); f2.run();
            assert(kalux_jobs_v1.aleo::postings.contains(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 1field }));
        };
    }

    @test
    @should_fail
    fn test_post_after_valid_until_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, 0u32);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_post_after_valid_until_three_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, 3u32);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_post_too_late_through_a_program_fails() -> Final {
        // The bound holds for a post made by another program too.
        let f1: Final = kalux_party_jobs.aleo::register(RIVAL, 1u8, 7u8);
        let f2: Final = kalux_party_jobs.aleo::post(1field, RIVAL, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, 2u32);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_zero_id_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(0field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_business_high_bits_fail() -> Final {
        // The same 31 bytes as a name the caller owns, with a bit set above them: refused, so a
        // posting's business is always exactly the field that was registered.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME_HIGH, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_key_as_business_fails() -> Final {
        // post takes the name, not its key: the key given as a name is hashed again and finds
        // nothing.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME_KEY, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_zero_business_fails() -> Final {
        // No name is the field 0, so its key finds nothing where the name is read. It shows the
        // outcome only: the program has no check of its own for a zero business.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, 0field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_work_kind_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 0u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_work_kind_seven_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 7u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_place_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 0u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_place_four_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 4u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_pay_type_seven_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 7u8, pay_min: 1u64, pay_max: 2u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_pay_backwards_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, pay_min: 3u64, pay_max: 2u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_hidden_pay_amount_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 5u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_hidden_pay_min_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 5u64, pay_max: 5u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_shown_pay_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_field_of_work_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 0u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_days_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 0u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_days_beyond_limit_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 31u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_body_empty_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 0u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_body_too_long_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 1489u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_key_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, [0field, 0field], kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_key_prefix_four_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, [4field, 0field], kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_key_prefix_one_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, [1field, 0field], kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_key_high_bits_fail() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, [452312848583266388373324160190187140051835877600158453279131187530910662658field, 0field], kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_key_tail_too_long_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, [2field, 65536field], kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_update_bad_facts_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 0u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_days_beyond_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 31u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_days_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 0u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_bad_key_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, [4field, 0field], kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_body_too_long_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 1489u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_key_prefix_six_fails() -> Final {
        // The lowest byte is 0x06: bit 2 set; only 0x02 and 0x03 are a key's prefix.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, [6field, 0field], kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_key_prefix_seven_fails() -> Final {
        // The lowest byte is 0x07: bits 0 to 2 set; only 0x02 and 0x03 are a key's prefix.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, [7field, 0field], kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @noupgrade
    constructor() {}
}
