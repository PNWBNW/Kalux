// Tests for kalux_jobs_v1: the ML-KEM half of a posting's hiring key (`hiring_kems`). A posting
// carries it beside its P-256 key; `post` and `update` accept algorithm 1 (ML-KEM-768) with a
// packed length of exactly 1,184 bytes, or algorithm 2 (ML-KEM-1024) with exactly 1,568, and
// refuse every other id, every other length, and each algorithm at the other's length. The setup
// is described in test_kalux_jobs_v1.leo.
import kalux_names_v1.aleo;
import kalux_jobs_v1.aleo;
import kalux_party_jobs.aleo;

const ACME: field = 146820244811142296272462689field;
const RIVAL: field = 8026308904419223922field;
const KEY: [field; 2] = [2field, 0field];
// The last block a post may land in: as late as a u32 goes, so no test here is refused for it.
const LATEST: u32 = 4294967295u32;
// The largest value one packed field holds: 31 bytes of 0xff.
const FULL: field = 452312848583266388373324160190187140051835877600158453279131187530910662655field;

program test_kalux_jobs_v1_kem.aleo {

    // ---- What must work ----

    @test
    fn test_kem_kept_with_posting() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [FULL; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final {
            f1.run(); f2.run();
            let k: kalux_jobs_v1.aleo::HiringKem = kalux_jobs_v1.aleo::hiring_kems.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 1field });
            assert_eq(k.alg, 1u8);
            assert_eq(k.length, 1184u16);
            assert_eq(k.words[0u32], FULL);
            assert_eq(k.words[50u32], FULL);
        };
    }

    @test
    fn test_kem_replaced_by_update() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [3field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [4field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final {
            f1.run(); f2.run(); f3.run();
            let k: kalux_jobs_v1.aleo::HiringKem = kalux_jobs_v1.aleo::hiring_kems.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 1field });
            assert_eq(k.words[7u32], 4field);
        };
    }

    @test
    fn test_kem_per_poster() -> Final {
        // Two accounts, the same posting id: each posting keeps its own key.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_jobs.aleo::register(RIVAL, 1u8, 7u8);
        let f3: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [8field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f4: Final = kalux_party_jobs.aleo::post(1field, RIVAL, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [9field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_jobs_v1.aleo::hiring_kems.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 1field }).words[0u32], 8field);
            assert_eq(kalux_jobs_v1.aleo::hiring_kems.get(kalux_jobs_v1.aleo::PostingKey { poster: kalux_party_jobs.aleo, id: 1field }).words[0u32], 9field);
        };
    }

    @test
    fn test_kem_1024_kept_with_posting() -> Final {
        // ML-KEM-1024 at its own length: accepted by `post`, and kept as sent.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 2u8, length: 1568u16, words: [FULL; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final {
            f1.run(); f2.run();
            let k: kalux_jobs_v1.aleo::HiringKem = kalux_jobs_v1.aleo::hiring_kems.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 1field });
            assert_eq(k.alg, 2u8);
            assert_eq(k.length, 1568u16);
            assert_eq(k.words[50u32], FULL);
        };
    }

    @test
    fn test_kem_update_768_to_1024() -> Final {
        // `update` moves a posting from ML-KEM-768 to ML-KEM-1024, and back.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [3field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 2u8, length: 1568u16, words: [4field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_jobs_v1.aleo::post(2field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 2u8, length: 1568u16, words: [6field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f5: Final = kalux_jobs_v1.aleo::update(2field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [7field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            let a: kalux_jobs_v1.aleo::HiringKem = kalux_jobs_v1.aleo::hiring_kems.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 1field });
            assert_eq(a.alg, 2u8);
            assert_eq(a.length, 1568u16);
            assert_eq(a.words[7u32], 4field);
            let b: kalux_jobs_v1.aleo::HiringKem = kalux_jobs_v1.aleo::hiring_kems.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 2field });
            assert_eq(b.alg, 1u8);
            assert_eq(b.length, 1184u16);
        };
    }

    // ---- What must fail ----

    @test
    @should_fail
    fn test_kem_alg_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 0u8, length: 1184u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_alg_1024_short_fails() -> Final {
        // Algorithm 2 at ML-KEM-768's length.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 2u8, length: 1184u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_alg_three_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 3u8, length: 1184u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_alg_max_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 255u8, length: 1184u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_one_short_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1183u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_one_long_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1185u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_empty_fails() -> Final {
        // No ML-KEM part: a P-256 key alone is not a hiring key.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 0u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_1024_length_fails() -> Final {
        // Algorithm 1 at ML-KEM-1024's length.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1568u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_ct_length_fails() -> Final {
        // An ML-KEM-768 ciphertext's length, not a key's.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1088u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_far_over_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 65535u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_update_1024_short_fails() -> Final {
        // Algorithm 2 at ML-KEM-768's length, in an update.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 2u8, length: 1184u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_kem_length_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1183u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_kem_empty_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 0u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_kem_1024_one_long_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 2u8, length: 1569u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_1024_one_short_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 2u8, length: 1567u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_1024_room_fails() -> Final {
        // The struct's full room (51 fields of 31 bytes) is not a key's length.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 2u8, length: 1581u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_update_kem_alg_three_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 3u8, length: 1568u16, words: [5field; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_kem_alg_three_1024_fails() -> Final {
        // test_kem_1024_kept_with_posting with only the algorithm changed: ML-KEM-1024's length
        // does not carry an algorithm this program does not accept.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 3u8, length: 1568u16, words: [FULL; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kem_alg_zero_1024_fails() -> Final {
        // The same, with no algorithm named.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kalux_jobs_v1.aleo::HiringKem { alg: 0u8, length: 1568u16, words: [FULL; 51] }, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @noupgrade
    constructor() {}
}
