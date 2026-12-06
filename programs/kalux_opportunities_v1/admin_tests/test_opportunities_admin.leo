// Tests for kalux_opportunities_v1: what the admin's functions do (remove, set_open_cap,
// set_opportunity_fee), and what the board does once they have run.
//
// These run only through programs/run_tests.py, against a temporary copy of the program in which
// the admin check reads the signer instead of the caller: the one line
// `let admin_caller: address = std::ctx::caller();` in each admin function becomes
// `std::ctx::signer()`. The runner fails unless it changes exactly that line, once in each of the
// three admin functions. The copy is needed because every call in `leo test` comes from a test
// program, which the real check refuses; here the signer, the development account, is the
// program's owner, so the check passes and the rest of each function runs as deployed.
//
// Two more lines differ in this pass's copy, and nothing else: `post` and `update` also take
// this test program and kalux_party_opportunities.aleo as callers (as in ../direct_tests/), so
// there is something for the admin to act on; and kalux_names_v1's admin check reads the signer
// too, so a name can be reserved for the two reserved-name tests.
//
// The real check (caller, not signer) is tested in ../tests/test_opportunities_deployed.leo and
// ../direct_tests/test_opportunities_admin_check.leo (a program calling is refused, even when the
// owner signs).
// A signer who is not the owner, refused in this pass beside the same calls signed by the owner,
// is in test_opportunities_admin_signer.leo.
//
// Names, as fields: acme-bakery 146820244811142296272462689 (the test program's business),
// rival-co 8026308904419223922 (the party's).
import kalux_names_v1.aleo;
import kalux_opportunities_v1.aleo;
import kalux_party_opportunities.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const RIVAL: field = 8026308904419223922field;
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

program test_opportunities_admin.aleo {

    // ---- What must work ----

    @test
    fn test_close_frees_a_place() -> Final {
        let f1: Final = kalux_opportunities_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_opportunities_v1.aleo::post(31field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::close(31field, LATEST);
        let f5: Final = kalux_opportunities_v1.aleo::post(32field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::settings.get(0u8), 1u64);
        };
    }

    @test
    fn test_remove_frees_a_place() -> Final {
        // Removing an open opportunity lowers its poster's open count: with a cap of 1 the poster
        // can post again.
        let f1: Final = kalux_opportunities_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_opportunities_v1.aleo::post(41field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::remove(std::ctx::addr(), 41field);
        let f5: Final = kalux_opportunities_v1.aleo::post(42field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 41field }).status, 3u8);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 41field }).updated_at, std::ctx::block_height());
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 41field }).field_of_work, 7u8);
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
        };
    }

    @test
    fn test_remove_closed() -> Final {
        // Removing a closed opportunity leaves the open count: the other one is still counted.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(51field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::post(52field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::close(51field, LATEST);
        let f5: Final = kalux_opportunities_v1.aleo::remove(std::ctx::addr(), 51field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 51field }).status, 3u8);
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
        };
    }

    @test
    fn test_remove_someone_elses() -> Final {
        // The admin removes another account's opportunity. It stays on the board's indexes, marked.
        let f1: Final = kalux_party_opportunities.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_opportunities.aleo::post(61field, RIVAL, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::remove(kalux_party_opportunities.aleo, 61field);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: kalux_party_opportunities.aleo, id: 61field }).status, 3u8);
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(kalux_party_opportunities.aleo), 0u32);
            assert_eq(kalux_opportunities_v1.aleo::board_count.get(0u8), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::field_count.get(7u8), 1u32);
        };
    }

    @test
    fn test_cap_reached_exactly() -> Final {
        let f1: Final = kalux_opportunities_v1.aleo::set_open_cap(2u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::post(2field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 2u32);
        };
    }

    @test
    fn test_cap_counts_each_business() -> Final {
        // The cap is per account.
        let f1: Final = kalux_opportunities_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_opportunities.aleo::register(RIVAL, 1u8, 3u8);
        let f4: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f5: Final = kalux_party_opportunities.aleo::post(1field, RIVAL, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(kalux_party_opportunities.aleo), 1u32);
        };
    }

    @test
    fn test_cap_limits_up_to_1000() -> Final {
        let f1: Final = kalux_opportunities_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_opportunities_v1.aleo::set_open_cap(1000u64);
        return final {
            f1.run(); f2.run();
            assert_eq(kalux_opportunities_v1.aleo::settings.get(0u8), 1000u64);
        };
    }

    @test
    fn test_fee_set_and_back_to_zero() -> Final {
        // With the fee setting back at 0, post works again.
        let f1: Final = kalux_opportunities_v1.aleo::set_opportunity_fee(1u64);
        let f2: Final = kalux_opportunities_v1.aleo::set_opportunity_fee(0u64);
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_opportunities_v1.aleo::settings.get(1u8), 0u64);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).status, 1u8);
        };
    }

    @test
    fn test_admin_settings_read_back() -> Final {
        let f1: Final = kalux_opportunities_v1.aleo::set_open_cap(7u64);
        let f2: Final = kalux_opportunities_v1.aleo::set_opportunity_fee(3u64);
        return final {
            f1.run(); f2.run();
            assert_eq(kalux_opportunities_v1.aleo::settings.get(0u8), 7u64);
            assert_eq(kalux_opportunities_v1.aleo::settings.get(1u8), 3u64);
        };
    }

    @test
    fn test_reserve_reads_back() -> Final {
        // The control for test_reserved_name_fails: in this pass the admin can reserve a name's key,
        // and a reserved name has no owner.
        let f1: Final = kalux_names_v1.aleo::reserve(ACME_KEY);
        return final {
            f1.run();
            assert(kalux_names_v1.aleo::reserved.get(ACME_KEY));
            assert(!kalux_names_v1.aleo::owner_of.contains(ACME_KEY));
        };
    }

    // ---- What must fail ----

    @test
    @should_fail
    fn test_open_cap_zero_fails() -> Final {
        let f1: Final = kalux_opportunities_v1.aleo::set_open_cap(0u64);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_open_cap_too_high_fails() -> Final {
        let f1: Final = kalux_opportunities_v1.aleo::set_open_cap(1001u64);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_update_removed_fails() -> Final {
        // The poster cannot update what the admin removed (a second opportunity stays open).
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::post(2field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::remove(std::ctx::addr(), 1field);
        let f5: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_close_removed_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::remove(std::ctx::addr(), 1field);
        let f4: Final = kalux_opportunities_v1.aleo::close(1field, LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_close_removed_of_two_fails() -> Final {
        // With a second opportunity open the open count would not fall below 0, so the status
        // check is what refuses.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::post(2field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::remove(std::ctx::addr(), 1field);
        let f5: Final = kalux_opportunities_v1.aleo::close(1field, LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_remove_twice_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::post(2field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::remove(std::ctx::addr(), 1field);
        let f5: Final = kalux_opportunities_v1.aleo::remove(std::ctx::addr(), 1field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_remove_unknown_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::remove(std::ctx::addr(), 2field);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_remove_wrong_poster_fails() -> Final {
        // The id exists, under another account.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_opportunities.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::remove(kalux_party_opportunities.aleo, 1field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_over_open_cap_fails() -> Final {
        // set_open_cap(1), then a second post (test_cap_counts_each_business is the control).
        let f1: Final = kalux_opportunities_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::post(2field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_over_cap_of_two_fails() -> Final {
        let f1: Final = kalux_opportunities_v1.aleo::set_open_cap(2u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::post(2field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f5: Final = kalux_opportunities_v1.aleo::post(3field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_fee_not_zero_fails() -> Final {
        // Any fee setting but 0 stops new opportunities (test_fee_set_and_back_to_zero is the control).
        let f1: Final = kalux_opportunities_v1.aleo::set_opportunity_fee(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_reserved_name_fails() -> Final {
        // A name the admin reserved has no owner, so nobody posts under it.
        let f1: Final = kalux_names_v1.aleo::reserve(ACME_KEY);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_reserved_for_name_fails() -> Final {
        // A name kept for this account, which has not registered it yet: still no owner.
        let f1: Final = kalux_names_v1.aleo::reserve_for(ACME_KEY, std::ctx::addr());
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @noupgrade
    constructor() {}
}
