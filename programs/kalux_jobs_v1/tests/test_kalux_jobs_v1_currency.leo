// Tests for kalux_jobs_v1: the currency of a posting's pay (`Facts.currency`, kept in `Posting`).
// The code table is the app's (packages/core, currency.ts), shared with kalux_opportunities_v1:
// 0 none, 1 US dollars in cents, 2 USDCx in its smallest unit, 3 to 255 held. Pay not shown
// (pay_type 0) requires currency 0; pay shown requires currency 1, the only one accepted today.
// The setup is described in test_kalux_jobs_v1.leo.
import kalux_names_v1.aleo;
import kalux_jobs_v1.aleo;

const ACME: field = 146820244811142296272462689field;
const KEY: [field; 2] = [2field, 0field];
// The last block a post may land in: as late as a u32 goes, so no test here is refused for it.
const LATEST: u32 = 4294967295u32;

fn kem() -> kalux_jobs_v1.aleo::HiringKem {
    return kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [5field; 51] };
}

program test_kalux_jobs_v1_currency.aleo {

    // ---- What must work ----

    @test
    fn test_pay_shown_in_dollars() -> Final {
        // 15.00 to 20.00 US dollars an hour, in cents.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 1u8, pay_min: 1500u64, pay_max: 2000u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final {
            f1.run(); f2.run();
            let p: kalux_jobs_v1.aleo::Posting = kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 1field });
            assert_eq(p.pay_type, 1u8);
            assert_eq(p.currency, 1u8);
            assert_eq(p.pay_min, 1500u64);
            assert_eq(p.pay_max, 2000u64);
        };
    }

    @test
    fn test_pay_not_shown_no_currency() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final {
            f1.run(); f2.run();
            let p: kalux_jobs_v1.aleo::Posting = kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 1field });
            assert_eq(p.pay_type, 0u8);
            assert_eq(p.currency, 0u8);
        };
    }

    @test
    fn test_update_sets_currency() -> Final {
        // Pay not shown, then shown in dollars: `update` sets the currency with the pay.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 6u8, currency: 1u8, pay_min: 250000u64, pay_max: 250000u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final {
            f1.run(); f2.run(); f3.run();
            let p: kalux_jobs_v1.aleo::Posting = kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 1field });
            assert_eq(p.pay_type, 6u8);
            assert_eq(p.currency, 1u8);
            assert_eq(p.pay_min, 250000u64);
        };
    }

    @test
    fn test_update_clears_currency() -> Final {
        // Pay shown in dollars, then hidden: the currency goes back to 0.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 1u8, pay_min: 1500u64, pay_max: 2000u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_jobs_v1.aleo::close(1field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            let p: kalux_jobs_v1.aleo::Posting = kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 1field });
            assert_eq(p.currency, 0u8);
            assert_eq(p.pay_max, 0u64);
            // Closing keeps the currency as it was.
            assert_eq(p.status, 2u8);
        };
    }

    @test
    fn test_currency_kept_on_close() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 5u8, currency: 1u8, pay_min: 4000000u64, pay_max: 5000000u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::close(1field);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 1field }).currency, 1u8);
        };
    }

    // ---- What must fail ----

    @test
    @should_fail
    fn test_hidden_pay_usd_fails() -> Final {
        // Pay not shown, with a currency.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 1u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_hidden_pay_held_code_fails() -> Final {
        // Pay not shown, with a held code.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 2u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_shown_pay_none_fails() -> Final {
        // Pay shown, with no currency.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 0u8, pay_min: 1500u64, pay_max: 2000u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_usdcx_held_fails() -> Final {
        // USDCx (2) is held until the app shows USDCx pay.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 2u8, pay_min: 1500u64, pay_max: 2000u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_currency_three_fails() -> Final {
        // The first code with no meaning yet.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 3u8, pay_min: 1500u64, pay_max: 2000u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_currency_max_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 255u8, pay_min: 1500u64, pay_max: 2000u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_update_hidden_usd_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 1u8, pay_min: 1500u64, pay_max: 2000u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 1u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_shown_none_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 1u8, pay_min: 1500u64, pay_max: 2000u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 0u8, pay_min: 1500u64, pay_max: 2000u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_usdcx_held_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 1u8, pay_min: 1500u64, pay_max: 2000u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 2u8, pay_min: 1500u64, pay_max: 2000u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_currency_max_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 1u8, pay_min: 1500u64, pay_max: 2000u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(1field, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 255u8, pay_min: 1500u64, pay_max: 2000u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @noupgrade
    constructor() {}
}
