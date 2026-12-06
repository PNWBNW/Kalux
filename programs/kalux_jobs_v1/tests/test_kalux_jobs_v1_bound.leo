// Tests for kalux_jobs_v1: the last block a post may land in (`valid_until`). Kept apart from
// test_kalux_jobs_v1_input.leo, since Leo allows at most 31 entry points in one program. The setup
// is described in test_kalux_jobs_v1.leo.
import kalux_names_v1.aleo;
import kalux_jobs_v1.aleo;
import kalux_party_jobs.aleo;

const ACME: field = 146820244811142296272462689field;
const RIVAL: field = 8026308904419223922field;
const KEY: [field; 2] = [2field, 0field];
// As late as a u32 goes: a post bounded here is never refused for its bound.
const LATEST: u32 = 4294967295u32;

// An ML-KEM-768 encapsulation key's shape: algorithm 1, 1,184 bytes. The words are opaque to the program.
fn kem() -> kalux_jobs_v1.aleo::HiringKem {
    return kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [5field; 51] };
}

program test_kalux_jobs_v1_bound.aleo {

    // `valid_until`: the last block a post may land in. In `leo test` every block height is above
    // 3 (test_heights_are_above_three), so a post bounded at 0 or at 3 lands too late and must be
    // refused, while the same post bounded at LATEST lands (test_post_in_window).
    // The exact height a test runs at is not fixed, so the edge itself (height equal to
    // valid_until) is not tested here.

    @test
    fn test_heights_are_above_three() -> Final {
        return final { assert(std::ctx::block_height() > 3u32); };
    }

    @test
    fn test_post_in_window() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final {
            f1.run(); f2.run();
            assert(kalux_jobs_v1.aleo::postings.contains(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 1field }));
        };
    }

    @test
    @should_fail
    fn test_valid_until_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, 0u32);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_valid_until_three_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, 3u32);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_late_via_program_fails() -> Final {
        // The bound holds for a post made by another program too.
        let f1: Final = kalux_party_jobs.aleo::register(RIVAL, 1u8, 7u8);
        let f2: Final = kalux_party_jobs.aleo::post(1field, RIVAL, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, 2u32);
        return final { f1.run(); f2.run(); };
    }

    @noupgrade
    constructor() {}
}
