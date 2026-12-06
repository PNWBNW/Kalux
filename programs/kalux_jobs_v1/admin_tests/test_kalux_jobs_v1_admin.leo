// Tests for kalux_jobs_v1: what the admin's functions do (remove, set_open_cap,
// set_posting_fee), and what the board does once they have run.
//
// These run only through programs/run_tests.py, against a temporary copy of the program in which
// the admin check reads the signer instead of the caller: the one line
// `let admin_caller: address = std::ctx::caller();` in each admin function becomes
// `std::ctx::signer()`. The runner fails unless it changes exactly that line, once in each of the
// three admin functions. The copy is needed because every call in `leo test` comes from a test
// program, which the real check refuses; here the signer, the development account, is the
// program's owner, so the check passes and the rest of each function runs as deployed.
//
// The real check (caller, not signer) is tested in ../tests/test_kalux_jobs_v1_admin_check.leo
// (a program calling is refused, even when the owner signs) and on a local devnode (a direct call
// from the owner works): programs/README.md, "The admin".
//
// Setup otherwise as in ../tests/test_kalux_jobs_v1.leo. Names, as fields: acme-bakery
// 146820244811142296272462689 (the test program's business), rival-co 8026308904419223922 (the
// party's).
import kalux_names_v1.aleo;
import kalux_jobs_v1.aleo;
import kalux_party_jobs.aleo;

const ACME: field = 146820244811142296272462689field;
const RIVAL: field = 8026308904419223922field;
const KEY: [field; 2] = [2field, 0field];
// The last block a post may land in: as late as a u32 goes, so no test here is refused for it.
const LATEST: u32 = 4294967295u32;

// An ML-KEM-768 encapsulation key's shape: algorithm 1, 1,184 bytes. The words are opaque to the program.
fn kem() -> kalux_jobs_v1.aleo::HiringKem {
    return kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [5field; 51] };
}

program test_kalux_jobs_v1_admin.aleo {

    // ---- What must work ----

    @test
    fn test_close_frees_a_place() -> Final {
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_jobs_v1.aleo::post(31field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        let f4: Final = kalux_jobs_v1.aleo::close(31field);
        let f5: Final = kalux_jobs_v1.aleo::post(32field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_jobs_v1.aleo::settings.get(0u8), 1u64);
        };
    }


    @test
    fn test_remove_frees_a_place() -> Final {
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_jobs_v1.aleo::post(41field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        let f4: Final = kalux_jobs_v1.aleo::remove(std::ctx::addr(), 41field);
        let f5: Final = kalux_jobs_v1.aleo::post(42field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 41field }).status, 3u8);
            assert_eq(kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 42field }).status, 1u8);
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
        };
    }


    @test
    fn test_remove_closed() -> Final {
        // Removing a closed posting hides it and leaves the open count alone.
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(51field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::post(52field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        let f4: Final = kalux_jobs_v1.aleo::close(51field);
        let f5: Final = kalux_jobs_v1.aleo::remove(std::ctx::addr(), 51field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 51field }).status, 3u8);
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
        };
    }


    @test
    fn test_remove_someone_elses() -> Final {
        // The admin removes the party's posting.
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_party_jobs.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_jobs.aleo::post(53field, RIVAL, facts, KEY, kem(), 5u8, body, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::remove(kalux_party_jobs.aleo, 53field);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: kalux_party_jobs.aleo, id: 53field }).status, 3u8);
            assert_eq(kalux_jobs_v1.aleo::open_count.get(kalux_party_jobs.aleo), 0u32);
        };
    }


    @test
    fn test_cap_reached_exactly() -> Final {
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(2u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_jobs_v1.aleo::post(61field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        let f4: Final = kalux_jobs_v1.aleo::post(62field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 2u32);
        };
    }


    @test
    fn test_cap_counts_each_business() -> Final {
        // The cap is per business: with a cap of 1, each of two businesses holds one open posting.
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_jobs.aleo::register(RIVAL, 1u8, 3u8);
        let f4: Final = kalux_jobs_v1.aleo::post(63field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        let f5: Final = kalux_party_jobs.aleo::post(64field, RIVAL, facts, KEY, kem(), 5u8, body, LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }


    @test
    fn test_cap_limits_up_to_1000() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(1000u64);
        return final { f1.run(); assert_eq(kalux_jobs_v1.aleo::settings.get(0u8), 1000u64); };
    }


    @test
    fn test_fee_set_and_back_to_zero() -> Final {
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_jobs_v1.aleo::set_posting_fee(5u64);
        let f2: Final = kalux_jobs_v1.aleo::set_posting_fee(0u64);
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_jobs_v1.aleo::post(71field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }


    @test
    fn test_admin_settings_read_back() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(7u64);
        let f2: Final = kalux_jobs_v1.aleo::set_posting_fee(3u64);
        return final {
            f1.run(); f2.run();
            assert_eq(kalux_jobs_v1.aleo::settings.get(0u8), 7u64);
            assert_eq(kalux_jobs_v1.aleo::settings.get(1u8), 3u64);
        };
    }

    // ---- What must fail ----

    @test
    @should_fail
    fn test_open_cap_zero_fails() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(0u64);
        return final { f1.run(); };
    }


    @test
    @should_fail
    fn test_open_cap_too_high_fails() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(1001u64);
        return final { f1.run(); };
    }


    @test
    @should_fail
    fn test_update_removed_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::remove(std::ctx::addr(), 1field);
        let f4: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }


    @test
    @should_fail
    fn test_close_removed_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::remove(std::ctx::addr(), 1field);
        let f4: Final = kalux_jobs_v1.aleo::close(1field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }


    @test
    @should_fail
    fn test_remove_twice_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::remove(std::ctx::addr(), 1field);
        let f4: Final = kalux_jobs_v1.aleo::remove(std::ctx::addr(), 1field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }


    @test
    @should_fail
    fn test_remove_unknown_fails() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::remove(std::ctx::addr(), 1field);
        return final { f1.run(); };
    }


    @test
    @should_fail
    fn test_over_open_cap_fails() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f4: Final = kalux_jobs_v1.aleo::post(2field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }


    @test
    @should_fail
    fn test_over_cap_of_two_fails() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(2u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f4: Final = kalux_jobs_v1.aleo::post(2field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f5: Final = kalux_jobs_v1.aleo::post(3field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }


    @test
    @should_fail
    fn test_fee_not_zero_fails() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::set_posting_fee(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_close_removed_of_two_fails() -> Final {
        // With a second posting still open, closing a removed posting must fail on its status,
        // not only because the open count would fall below 0 (test_remove_frees_a_place is the
        // control for the remove).
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::post(2field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f4: Final = kalux_jobs_v1.aleo::remove(std::ctx::addr(), 1field);
        let f5: Final = kalux_jobs_v1.aleo::close(1field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_remove_wrong_poster_fails() -> Final {
        // The party posted id 53; under the test program's account there is no id 53.
        let f1: Final = kalux_party_jobs.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_jobs.aleo::post(53field, RIVAL, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::remove(std::ctx::addr(), 53field);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @noupgrade
    constructor() {}
}
