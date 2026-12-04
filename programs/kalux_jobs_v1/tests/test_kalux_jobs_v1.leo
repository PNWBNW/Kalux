// Tests for kalux_jobs_v1, part 1 of 3: what must work, with what the board holds read back from
// its mappings at the end of each test.
//
// How the tests are set up (programs/README.md, "Tests"):
//   - Every test starts from an empty ledger and runs as one transaction, so every call in a test
//     sees the same block height. Expiry cannot be reached inside a test.
//   - The test program is the caller of every program it calls: the names it registers and the
//     postings it makes belong to this test program's address (`std::ctx::addr()`).
//   - kalux_party_jobs.aleo is a second account, with its own names and postings.
//   - The signer is the development account `leo test` uses by default, which is also the
//     placeholder ADMIN, so the admin's functions succeed here. The refusals of a different
//     signer are in ../signer_tests/, run by programs/run_tests.py with a key made for the run.
//
// Names, as fields: acme-bakery 146820244811142296272462689 (a business the test program
// registers), rival-co 8026308904419223922 (a business the party registers), bea 6382946.
import kalux_names_v1.aleo;
import kalux_jobs_v1.aleo;
import kalux_party_jobs.aleo;

const ACME: field = 146820244811142296272462689field;
const RIVAL: field = 8026308904419223922field;
const KEY: [field; 2] = [2field, 0field];
const KEY_ODD: [field; 2] = [228810132122998301870851594391326655668821058943169737211283987430092661763field, 65535field];
const DAY: u32 = 28800u32;

program test_kalux_jobs_v1.aleo {

    // ---- What must work ----

    @test
    fn test_post_update_close() -> Final {
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 2u8, pay_type: 1u8, pay_min: 2000u64, pay_max: 2500u64, field_of_work: 7u8 };
        let other: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 6u8, place: 3u8, pay_type: 5u8, pay_min: 4000000u64, pay_max: 5000000u64, field_of_work: 9u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 100u16, words: [5field; 48] };
        let edited: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 40u16, words: [6field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(11field, ACME, facts, KEY, 10u8, body);
        let f3: Final = kalux_jobs_v1.aleo::update(11field, other, KEY_ODD, 30u8, edited);
        let f4: Final = kalux_jobs_v1.aleo::close(11field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            let p: kalux_jobs_v1.aleo::Posting = kalux_jobs_v1.aleo::postings.get(11field);
            let h: u32 = std::ctx::block_height();
            assert_eq(p.business, ACME);
            assert_eq(p.poster, std::ctx::addr());
            assert_eq(p.work_kind, 6u8);
            assert_eq(p.place, 3u8);
            assert_eq(p.pay_type, 5u8);
            assert_eq(p.pay_min, 4000000u64);
            assert_eq(p.pay_max, 5000000u64);
            assert_eq(p.field_of_work, 9u8);
            assert_eq(p.hiring_key[1u32], 65535field);
            assert_eq(p.posted_at, h);
            assert_eq(p.updated_at, h);
            assert_eq(p.expires_at, h + 30u32 * DAY);
            assert_eq(p.status, 2u8);
            assert_eq(kalux_jobs_v1.aleo::bodies.get(11field).length, 40u16);
            assert_eq(kalux_jobs_v1.aleo::bodies.get(11field).words[47u32], 6field);
            assert_eq(kalux_jobs_v1.aleo::board_count.get(0u8), 1u32);
            assert_eq(kalux_jobs_v1.aleo::board_at.get(0u32), 11field);
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 0u32);
        };
    }

    @test
    fn test_post_reads_back() -> Final {
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 2u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 255u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 1488u16, words: [7field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(12field, ACME, facts, KEY, 1u8, body);
        return final {
            f1.run(); f2.run();
            let p: kalux_jobs_v1.aleo::Posting = kalux_jobs_v1.aleo::postings.get(12field);
            let h: u32 = std::ctx::block_height();
            assert_eq(p.status, 1u8);
            assert_eq(p.pay_type, 0u8);
            assert_eq(p.field_of_work, 255u8);
            assert_eq(p.hiring_key[0u32], 2field);
            assert_eq(p.expires_at, h + DAY);
            assert_eq(kalux_jobs_v1.aleo::bodies.get(12field).length, 1488u16);
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_jobs_v1.aleo::business_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_jobs_v1.aleo::business_at.get(kalux_jobs_v1.aleo::BusinessSlot { poster: std::ctx::addr(), index: 0u32 }), 12field);
        };
    }

    @test
    fn test_every_kind_place_and_pay() -> Final {
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 1u16, words: [0field; 48] };
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, pay_min: 1u64, pay_max: 1u64, field_of_work: 1u8 }, KEY, 1u8, body);
        let f2: Final = kalux_jobs_v1.aleo::post(2field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 2u8, place: 2u8, pay_type: 2u8, pay_min: 0u64, pay_max: 1u64, field_of_work: 2u8 }, KEY, 2u8, body);
        let f3: Final = kalux_jobs_v1.aleo::post(3field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 3u8, place: 3u8, pay_type: 3u8, pay_min: 5u64, pay_max: 9u64, field_of_work: 3u8 }, KEY, 3u8, body);
        let f4: Final = kalux_jobs_v1.aleo::post(4field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 4u8, place: 1u8, pay_type: 4u8, pay_min: 5u64, pay_max: 9u64, field_of_work: 4u8 }, KEY, 4u8, body);
        let f5: Final = kalux_jobs_v1.aleo::post(5field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 5u8, place: 2u8, pay_type: 5u8, pay_min: 5u64, pay_max: 9u64, field_of_work: 5u8 }, KEY, 5u8, body);
        let f6: Final = kalux_jobs_v1.aleo::post(6field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 6u8, place: 3u8, pay_type: 6u8, pay_min: 18446744073709551615u64, pay_max: 18446744073709551615u64, field_of_work: 6u8 }, KEY, 30u8, body);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run();
            assert_eq(kalux_jobs_v1.aleo::board_count.get(0u8), 6u32);
            assert_eq(kalux_jobs_v1.aleo::board_at.get(5u32), 6field);
            assert_eq(kalux_jobs_v1.aleo::business_count.get(std::ctx::addr()), 6u32);
            assert_eq(kalux_jobs_v1.aleo::business_at.get(kalux_jobs_v1.aleo::BusinessSlot { poster: std::ctx::addr(), index: 3u32 }), 4field);
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 6u32);
        };
    }

    @test
    fn test_two_businesses() -> Final {
        // The board indexes both; each business's own index holds only its postings.
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_party_jobs.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_jobs.aleo::post(21field, RIVAL, facts, KEY, 5u8, body);
        let f4: Final = kalux_jobs_v1.aleo::post(22field, ACME, facts, KEY, 5u8, body);
        let f5: Final = kalux_party_jobs.aleo::post(23field, RIVAL, facts, KEY, 5u8, body);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_jobs_v1.aleo::board_count.get(0u8), 3u32);
            assert_eq(kalux_jobs_v1.aleo::board_at.get(0u32), 21field);
            assert_eq(kalux_jobs_v1.aleo::board_at.get(1u32), 22field);
            assert_eq(kalux_jobs_v1.aleo::board_at.get(2u32), 23field);
            assert_eq(kalux_jobs_v1.aleo::business_count.get(kalux_party_jobs.aleo), 2u32);
            assert_eq(kalux_jobs_v1.aleo::business_at.get(kalux_jobs_v1.aleo::BusinessSlot { poster: kalux_party_jobs.aleo, index: 1u32 }), 23field);
            assert_eq(kalux_jobs_v1.aleo::business_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_jobs_v1.aleo::postings.get(21field).poster, kalux_party_jobs.aleo);
            assert_eq(kalux_jobs_v1.aleo::postings.get(22field).poster, std::ctx::addr());
        };
    }

    @test
    fn test_close_frees_a_place() -> Final {
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_jobs_v1.aleo::post(31field, ACME, facts, KEY, 5u8, body);
        let f4: Final = kalux_jobs_v1.aleo::close(31field);
        let f5: Final = kalux_jobs_v1.aleo::post(32field, ACME, facts, KEY, 5u8, body);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_jobs_v1.aleo::settings.get(0u8), 1u64);
        };
    }

    @test
    fn test_remove_frees_a_place() -> Final {
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_jobs_v1.aleo::post(41field, ACME, facts, KEY, 5u8, body);
        let f4: Final = kalux_jobs_v1.aleo::remove(41field);
        let f5: Final = kalux_jobs_v1.aleo::post(42field, ACME, facts, KEY, 5u8, body);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_jobs_v1.aleo::postings.get(41field).status, 3u8);
            assert_eq(kalux_jobs_v1.aleo::postings.get(42field).status, 1u8);
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
        };
    }

    @test
    fn test_remove_closed() -> Final {
        // Removing a closed posting hides it and leaves the open count alone.
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(51field, ACME, facts, KEY, 5u8, body);
        let f3: Final = kalux_jobs_v1.aleo::post(52field, ACME, facts, KEY, 5u8, body);
        let f4: Final = kalux_jobs_v1.aleo::close(51field);
        let f5: Final = kalux_jobs_v1.aleo::remove(51field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_jobs_v1.aleo::postings.get(51field).status, 3u8);
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
        };
    }

    @test
    fn test_remove_someone_elses() -> Final {
        // The admin removes the party's posting.
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_party_jobs.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_jobs.aleo::post(53field, RIVAL, facts, KEY, 5u8, body);
        let f3: Final = kalux_jobs_v1.aleo::remove(53field);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_jobs_v1.aleo::postings.get(53field).status, 3u8);
            assert_eq(kalux_jobs_v1.aleo::open_count.get(kalux_party_jobs.aleo), 0u32);
        };
    }

    @test
    fn test_cap_reached_exactly() -> Final {
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(2u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_jobs_v1.aleo::post(61field, ACME, facts, KEY, 5u8, body);
        let f4: Final = kalux_jobs_v1.aleo::post(62field, ACME, facts, KEY, 5u8, body);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 2u32);
        };
    }

    @test
    fn test_cap_counts_each_business() -> Final {
        // The cap is per business: with a cap of 1, each of two businesses holds one open posting.
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_jobs.aleo::register(RIVAL, 1u8, 3u8);
        let f4: Final = kalux_jobs_v1.aleo::post(63field, ACME, facts, KEY, 5u8, body);
        let f5: Final = kalux_party_jobs.aleo::post(64field, RIVAL, facts, KEY, 5u8, body);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    fn test_cap_limits_up_to_1000() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(1000u64);
        return final { f1.run(); assert_eq(kalux_jobs_v1.aleo::settings.get(0u8), 1000u64); };
    }

    @test
    fn test_fee_set_and_back_to_zero() -> Final {
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_jobs_v1.aleo::set_posting_fee(5u64);
        let f2: Final = kalux_jobs_v1.aleo::set_posting_fee(0u64);
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_jobs_v1.aleo::post(71field, ACME, facts, KEY, 5u8, body);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    fn test_close_after_name_released() -> Final {
        // A business that gave its name up can still close what it posted.
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(81field, ACME, facts, KEY, 5u8, body);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_jobs_v1.aleo::close(81field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_jobs_v1.aleo::postings.get(81field).status, 2u8);
        };
    }

    @test
    fn test_update_after_take_back() -> Final {
        // A business that releases its name and takes it back keeps its postings.
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(82field, ACME, facts, KEY, 5u8, body);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f5: Final = kalux_jobs_v1.aleo::update(82field, facts, KEY, 5u8, body);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @noupgrade
    constructor() {}
}
