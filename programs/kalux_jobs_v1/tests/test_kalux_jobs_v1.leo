// Tests for kalux_jobs_v1, part 1 of 3: what must work, with what the board holds read back from
// its mappings at the end of each test.
//
// How the tests are set up (programs/README.md, "Tests"):
//   - Every test starts from an empty ledger and runs as one transaction, so every call in a test
//     sees the same block height. Expiry cannot be reached inside a test.
//   - The test program is the caller of every program it calls: the names it registers and the
//     postings it makes belong to this test program's address (`std::ctx::addr()`).
//   - kalux_party_jobs.aleo is a second account, with its own names and postings.
//   - The signer is the development account `leo test` uses by default, which also deploys the
//     program and so is its owner, the admin. The admin's functions accept only a direct call
//     from the owner, and here the test program is the caller, so they are refused (see
//     test_kalux_jobs_v1_admin_check.leo). What they do is tested in ../admin_tests/.
//   - A posting's key is its poster's account and its id; the tests read the mappings with it.
//
// Names, as fields: acme-bakery 146820244811142296272462689 (a business the test program
// registers), rival-co 8026308904419223922 (a business the party registers), bea 6382946.
// ACME_KEY is acme-bakery's key in kalux_names_v1, as @kalux/chain's nameKey computes it
// (packages/chain/src/programs/name_key.test.ts): `post` computes the same key in its circuit.
import kalux_names_v1.aleo;
import kalux_jobs_v1.aleo;
import kalux_party_jobs.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const RIVAL: field = 8026308904419223922field;
const KEY: [field; 2] = [2field, 0field];
// The last block a post may land in: as late as a u32 goes, so no test here is refused for it.
const LATEST: u32 = 4294967295u32;
const KEY_ODD: [field; 2] = [228810132122998301870851594391326655668821058943169737211283987430092661763field, 65535field];
const DAY: u32 = 28800u32;

// An ML-KEM-768 encapsulation key's shape: algorithm 1, 1,184 bytes. The words are opaque to the program.
fn kem() -> kalux_jobs_v1.aleo::HiringKem {
    return kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [5field; 51] };
}

program test_kalux_jobs_v1.aleo {

    // ---- What must work ----

    @test
    fn test_post_update_close() -> Final {
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 2u8, pay_type: 1u8, currency: 1u8, pay_min: 2000u64, pay_max: 2500u64, field_of_work: 7u8 };
        let other: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 6u8, place: 3u8, pay_type: 5u8, currency: 1u8, pay_min: 4000000u64, pay_max: 5000000u64, field_of_work: 9u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 100u16, words: [5field; 48] };
        let edited: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 40u16, words: [6field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(11field, ACME, facts, KEY, kem(), 10u8, body, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::update(11field, other, KEY_ODD, kem(), 30u8, edited);
        let f4: Final = kalux_jobs_v1.aleo::close(11field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            let p: kalux_jobs_v1.aleo::Posting = kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 11field });
            let h: u32 = std::ctx::block_height();
            assert_eq(p.business, ACME);
            // The key post computed is the one kalux_names_v1 stored the name under.
            assert_eq(p.business_key, ACME_KEY);
            assert_eq(kalux_names_v1.aleo::name_of.get(std::ctx::addr()), ACME_KEY);
            assert_eq(p.poster, std::ctx::addr());
            assert_eq(p.work_kind, 6u8);
            assert_eq(p.place, 3u8);
            assert_eq(p.pay_type, 5u8);
            assert_eq(p.currency, 1u8);
            assert_eq(p.pay_min, 4000000u64);
            assert_eq(p.pay_max, 5000000u64);
            assert_eq(p.field_of_work, 9u8);
            assert_eq(p.hiring_key[1u32], 65535field);
            assert_eq(p.posted_at, h);
            // Every call in a test sees the same height, so this cannot tell the close's height
            // from the post's; the local devnode run did (programs/README.md, "The admin").
            assert_eq(p.updated_at, h);
            assert_eq(p.expires_at, h + 30u32 * DAY);
            assert_eq(p.status, 2u8);
            assert_eq(kalux_jobs_v1.aleo::bodies.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 11field }).length, 40u16);
            assert_eq(kalux_jobs_v1.aleo::bodies.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 11field }).words[47u32], 6field);
            assert_eq(kalux_jobs_v1.aleo::board_count.get(0u8), 1u32);
            assert_eq(kalux_jobs_v1.aleo::board_at.get(0u32), kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 11field });
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 0u32);
        };
    }

    @test
    fn test_post_reads_back() -> Final {
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 2u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 255u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 1488u16, words: [7field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(12field, ACME, facts, KEY, kem(), 1u8, body, LATEST);
        return final {
            f1.run(); f2.run();
            let p: kalux_jobs_v1.aleo::Posting = kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 12field });
            let h: u32 = std::ctx::block_height();
            assert_eq(p.status, 1u8);
            assert_eq(p.pay_type, 0u8);
            assert_eq(p.field_of_work, 255u8);
            assert_eq(p.hiring_key[0u32], 2field);
            assert_eq(p.expires_at, h + DAY);
            assert_eq(kalux_jobs_v1.aleo::bodies.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 12field }).length, 1488u16);
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_jobs_v1.aleo::business_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_jobs_v1.aleo::business_at.get(kalux_jobs_v1.aleo::BusinessSlot { poster: std::ctx::addr(), index: 0u32 }), 12field);
        };
    }

    @test
    fn test_every_kind_place_and_pay() -> Final {
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 1u16, words: [0field; 48] };
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 1u8, pay_min: 1u64, pay_max: 1u64, field_of_work: 1u8 }, KEY, kem(), 1u8, body, LATEST);
        let f2: Final = kalux_jobs_v1.aleo::post(2field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 2u8, place: 2u8, pay_type: 2u8, currency: 1u8, pay_min: 0u64, pay_max: 1u64, field_of_work: 2u8 }, KEY, kem(), 2u8, body, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::post(3field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 3u8, place: 3u8, pay_type: 3u8, currency: 1u8, pay_min: 5u64, pay_max: 9u64, field_of_work: 3u8 }, KEY, kem(), 3u8, body, LATEST);
        let f4: Final = kalux_jobs_v1.aleo::post(4field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 4u8, place: 1u8, pay_type: 4u8, currency: 1u8, pay_min: 5u64, pay_max: 9u64, field_of_work: 4u8 }, KEY, kem(), 4u8, body, LATEST);
        let f5: Final = kalux_jobs_v1.aleo::post(5field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 5u8, place: 2u8, pay_type: 5u8, currency: 1u8, pay_min: 5u64, pay_max: 9u64, field_of_work: 5u8 }, KEY, kem(), 5u8, body, LATEST);
        let f6: Final = kalux_jobs_v1.aleo::post(6field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 6u8, place: 3u8, pay_type: 6u8, currency: 1u8, pay_min: 18446744073709551615u64, pay_max: 18446744073709551615u64, field_of_work: 6u8 }, KEY, kem(), 30u8, body, LATEST);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run();
            assert_eq(kalux_jobs_v1.aleo::board_count.get(0u8), 6u32);
            assert_eq(kalux_jobs_v1.aleo::board_at.get(5u32), kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 6field });
            assert_eq(kalux_jobs_v1.aleo::business_count.get(std::ctx::addr()), 6u32);
            assert_eq(kalux_jobs_v1.aleo::business_at.get(kalux_jobs_v1.aleo::BusinessSlot { poster: std::ctx::addr(), index: 3u32 }), 4field);
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 6u32);
        };
    }

    @test
    fn test_two_businesses() -> Final {
        // The board indexes both; each business's own index holds only its postings.
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_party_jobs.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_jobs.aleo::post(21field, RIVAL, facts, KEY, kem(), 5u8, body, LATEST);
        let f4: Final = kalux_jobs_v1.aleo::post(22field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        let f5: Final = kalux_party_jobs.aleo::post(23field, RIVAL, facts, KEY, kem(), 5u8, body, LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_jobs_v1.aleo::board_count.get(0u8), 3u32);
            assert_eq(kalux_jobs_v1.aleo::board_at.get(0u32), kalux_jobs_v1.aleo::PostingKey { poster: kalux_party_jobs.aleo, id: 21field });
            assert_eq(kalux_jobs_v1.aleo::board_at.get(1u32), kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 22field });
            assert_eq(kalux_jobs_v1.aleo::board_at.get(2u32), kalux_jobs_v1.aleo::PostingKey { poster: kalux_party_jobs.aleo, id: 23field });
            assert_eq(kalux_jobs_v1.aleo::business_count.get(kalux_party_jobs.aleo), 2u32);
            assert_eq(kalux_jobs_v1.aleo::business_at.get(kalux_jobs_v1.aleo::BusinessSlot { poster: kalux_party_jobs.aleo, index: 1u32 }), 23field);
            assert_eq(kalux_jobs_v1.aleo::business_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: kalux_party_jobs.aleo, id: 21field }).business, RIVAL);
            assert_eq(kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 22field }).business, ACME);
        };
    }

    @test
    fn test_close_after_name_released() -> Final {
        // A business that gave its name up can still close what it posted.
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(81field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_jobs_v1.aleo::close(81field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 81field }).status, 2u8);
        };
    }

    @test
    fn test_update_after_take_back() -> Final {
        // A business that releases its name and takes it back keeps its postings.
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(82field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f5: Final = kalux_jobs_v1.aleo::update(82field, facts, KEY, kem(), 5u8, body);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    fn test_same_id_two_accounts() -> Final {
        // Ids are per account: the party and the test program both use id 1.
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_jobs.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_jobs.aleo::post(1field, RIVAL, facts, KEY, kem(), 5u8, body, LATEST);
        let f4: Final = kalux_jobs_v1.aleo::post(1field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        let f5: Final = kalux_jobs_v1.aleo::close(1field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: kalux_party_jobs.aleo, id: 1field }).status, 1u8);
            assert_eq(kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 1field }).status, 2u8);
            assert_eq(kalux_jobs_v1.aleo::board_count.get(0u8), 2u32);
            assert_eq(kalux_jobs_v1.aleo::open_count.get(kalux_party_jobs.aleo), 1u32);
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 0u32);
        };
    }

    @test
    fn test_close_one_of_two() -> Final {
        // The control for test_close_twice_of_two_fails: closing one of two open postings leaves
        // one counted open.
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::post(2field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        let f4: Final = kalux_jobs_v1.aleo::close(1field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_jobs_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_jobs_v1.aleo::postings.get(kalux_jobs_v1.aleo::PostingKey { poster: std::ctx::addr(), id: 2field }).status, 1u8);
        };
    }

    @noupgrade
    constructor() {}
}
