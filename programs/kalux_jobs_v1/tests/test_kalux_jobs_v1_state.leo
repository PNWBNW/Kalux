// Tests for kalux_jobs_v1, part 3 of 3: calls that must fail because of who calls or what the
// chain holds (a person's name, someone else's name or posting, a closed or removed posting, the
// open-posting cap, a fee setting that is not 0). The setup is described in
// test_kalux_jobs_v1.leo; kalux_party_jobs.aleo is the second account.
import kalux_names_v1.aleo;
import kalux_jobs_v1.aleo;
import kalux_party_jobs.aleo;

const ACME: field = 146820244811142296272462689field;
const RIVAL: field = 8026308904419223922field;
const BEA: field = 6382946field;
const KEY: [field; 2] = [2field, 0field];

program test_kalux_jobs_v1_state.aleo {

    @test
    @should_fail
    fn test_person_posting_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(BEA, 2u8, 0u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, BEA, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_unregistered_name_fails() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_others_name_fails() -> Final {
        let f1: Final = kalux_party_jobs.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_jobs_v1.aleo::post(1field, RIVAL, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_released_name_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_names_v1.aleo::release();
        let f3: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_duplicate_id_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_duplicate_id_party_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_jobs.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_party_jobs.aleo::post(1field, RIVAL, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_update_others_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_jobs.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_jobs.aleo::post(1field, RIVAL, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_close_others_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_jobs.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_jobs.aleo::post(1field, RIVAL, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_jobs_v1.aleo::close(1field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_update_closed_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_jobs_v1.aleo::close(1field);
        let f4: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_update_removed_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_jobs_v1.aleo::remove(1field);
        let f4: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_close_twice_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_jobs_v1.aleo::close(1field);
        let f4: Final = kalux_jobs_v1.aleo::close(1field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_close_removed_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_jobs_v1.aleo::remove(1field);
        let f4: Final = kalux_jobs_v1.aleo::close(1field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_remove_twice_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_jobs_v1.aleo::remove(1field);
        let f4: Final = kalux_jobs_v1.aleo::remove(1field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_remove_unknown_fails() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::remove(1field);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_close_unknown_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::close(1field);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_update_unknown_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_over_open_cap_fails() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_jobs_v1.aleo::post(2field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_over_cap_of_two_fails() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(2u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_jobs_v1.aleo::post(2field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f5: Final = kalux_jobs_v1.aleo::post(3field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_fee_not_zero_fails() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::set_posting_fee(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_after_release_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @noupgrade
    constructor() {}
}
