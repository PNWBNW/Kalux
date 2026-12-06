// Tests for kalux_opportunities_v1, what must work, with what the board holds read back from its
// mappings at the end of each test.
//
// How the tests are set up (programs/README.md, "Tests"):
//   - Every test starts from an empty ledger and runs as one transaction, so every call in a test
//     sees the same block height. Expiry cannot be reached inside a test of this folder, and
//     neither can the end of a released name's hold: ../time_tests/ covers both, each against a
//     copy with one more line changed.
//   - The test program is the caller of every program it calls: the names it registers and the
//     opportunities it posts belong to this test program's address (`std::ctx::addr()`).
//   - `post` and `update` take only a direct call from the signer, and in `leo test` every call
//     comes from a test program. So this folder runs only through programs/run_tests.py, against a
//     temporary copy in which the line `assert_eq(std::ctx::caller(), std::ctx::signer());` (once
//     in each of the two) also lets the test programs of this folder and
//     kalux_party_opportunities.aleo call: they stand in for signing accounts. Nothing else
//     changes. As deployed, the same calls are refused (../tests/).
//   - kalux_party_opportunities.aleo is the second account, with its own names and opportunities.
//   - The signer is the development account `leo test` uses by default, which also deploys the
//     program and so is its owner, the admin. The admin's functions accept only a direct call
//     from the owner, and here the test program is the caller, so they are refused
//     (test_opportunities_admin_check.leo). What they do is tested in ../admin_tests/.
//   - An opportunity's key is its poster's account and its id; the tests read the mappings with it.
//
// Names, as fields: acme-bakery 146820244811142296272462689 (a business the test program
// registers, in field 7), rival-co 8026308904419223922 (a business the party registers, in field
// 3), bea 6382946 (a person). ACME_KEY and RIVAL_KEY are the names' keys in kalux_names_v1, as
// @kalux/chain's nameKey computes them: `post` computes the same key in its circuit.
import kalux_names_v1.aleo;
import kalux_opportunities_v1.aleo;
import kalux_party_opportunities.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const RIVAL: field = 8026308904419223922field;
const RIVAL_KEY: field = 155748720392144897384714475823178124972034088679780814881801352227313202747field;
const KEY: [field; 2] = [2field, 0field];
const KEY_ODD: [field; 2] = [228810132122998301870851594391326655668821058943169737211283987430092661763field, 65535field];
// The last block a call may land in: as late as a u32 goes, so no test here is refused for it.
const LATEST: u32 = 4294967295u32;
const DAY: u32 = 28800u32;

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

program test_opportunities.aleo {

    // ---- What must work ----

    @test
    fn test_post_update_close() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(11field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 2u8, value_type: 1u8, currency: 1u8, value_min: 2000u64, value_max: 2500u64 }, KEY, kem(), 10u8, kalux_opportunities_v1.aleo::Body { length: 100u16, words: [5field; 48] }, LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(11field, kalux_opportunities_v1.aleo::Facts { kind: 2u8, direction: 2u8, place: 3u8, value_type: 3u8, currency: 1u8, value_min: 400000u64, value_max: 500000u64 }, KEY_ODD, kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1184u16, words: [8field; 51] }, 30u8, kalux_opportunities_v1.aleo::Body { length: 40u16, words: [6field; 48] }, LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::close(11field, LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            let o: kalux_opportunities_v1.aleo::Opportunity = kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 11field });
            let h: u32 = std::ctx::block_height();
            assert_eq(o.business, ACME);
            // The key post computed is the one kalux_names_v1 stored the name under.
            assert_eq(o.business_key, ACME_KEY);
            assert_eq(kalux_names_v1.aleo::name_of.get(std::ctx::addr()), ACME_KEY);
            assert_eq(o.poster, std::ctx::addr());
            assert_eq(o.kind, 2u8);
            assert_eq(o.direction, 2u8);
            assert_eq(o.place, 3u8);
            assert_eq(o.value_type, 3u8);
            assert_eq(o.currency, 1u8);
            assert_eq(o.value_min, 400000u64);
            assert_eq(o.value_max, 500000u64);
            // update has no field input: the opportunity is still for field 7, indexed there once.
            assert_eq(o.field_of_work, 7u8);
            assert_eq(o.response_key[1u32], 65535field);
            assert_eq(o.posted_at, h);
            // Every call in a test sees the same height, so this cannot tell the close's height from
            // the post's.
            assert_eq(o.updated_at, h);
            assert_eq(o.expires_at, h + 30u32 * DAY);
            assert_eq(o.status, 2u8);
            assert_eq(kalux_opportunities_v1.aleo::bodies.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 11field }).length, 40u16);
            assert_eq(kalux_opportunities_v1.aleo::bodies.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 11field }).words[47u32], 6field);
            assert_eq(kalux_opportunities_v1.aleo::response_kems.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 11field }).words[50u32], 8field);
            assert_eq(kalux_opportunities_v1.aleo::board_count.get(0u8), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::board_at.get(0u32), kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 11field });
            assert_eq(kalux_opportunities_v1.aleo::field_count.get(7u8), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 0u32);
        };
    }

    @test
    fn test_post_reads_back() -> Final {
        // No value shown (currency 0), open to any field, the longest body, one day.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(12field, ACME, 0u8, plain(), KEY, kem(), 1u8, kalux_opportunities_v1.aleo::Body { length: 1488u16, words: [7field; 48] }, LATEST);
        return final {
            f1.run(); f2.run();
            let o: kalux_opportunities_v1.aleo::Opportunity = kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 12field });
            let h: u32 = std::ctx::block_height();
            assert_eq(o.status, 1u8);
            assert_eq(o.value_type, 0u8);
            assert_eq(o.currency, 0u8);
            assert_eq(o.value_min, 0u64);
            assert_eq(o.value_max, 0u64);
            assert_eq(o.field_of_work, 0u8);
            assert_eq(o.response_key[0u32], 2field);
            assert_eq(o.posted_at, h);
            assert_eq(o.expires_at, h + DAY);
            assert_eq(kalux_opportunities_v1.aleo::bodies.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 12field }).length, 1488u16);
            assert_eq(kalux_opportunities_v1.aleo::response_kems.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 12field }).alg, 1u8);
            assert_eq(kalux_opportunities_v1.aleo::response_kems.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 12field }).length, 1184u16);
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::business_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::business_at.get(kalux_opportunities_v1.aleo::BusinessSlot { poster: std::ctx::addr(), index: 0u32 }), 12field);
            // An opportunity open to any field is indexed under field 0, and nowhere else.
            assert_eq(kalux_opportunities_v1.aleo::field_count.get(0u8), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::field_at.get(kalux_opportunities_v1.aleo::FieldSlot { field_of_work: 0u8, index: 0u32 }), kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 12field });
            assert(!kalux_opportunities_v1.aleo::field_count.contains(7u8));
        };
    }

    @test
    fn test_every_kind_and_value() -> Final {
        // Every kind (1 to 5), both directions, every place, every value type (1 to 5 in US dollars,
        // and not shown), the smallest and largest amounts, 1 and 30 days.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 1u8, value_type: 1u8, currency: 1u8, value_min: 1u64, value_max: 1u64 }, KEY, kem(), 1u8, kalux_opportunities_v1.aleo::Body { length: 1u16, words: [0field; 48] }, LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::post(2field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 2u8, direction: 2u8, place: 2u8, value_type: 2u8, currency: 1u8, value_min: 0u64, value_max: 1u64 }, KEY, kem(), 2u8, kalux_opportunities_v1.aleo::Body { length: 1u16, words: [0field; 48] }, LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::post(3field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 3u8, direction: 1u8, place: 3u8, value_type: 3u8, currency: 1u8, value_min: 5u64, value_max: 9u64 }, KEY, kem(), 3u8, kalux_opportunities_v1.aleo::Body { length: 1u16, words: [0field; 48] }, LATEST);
        let f5: Final = kalux_opportunities_v1.aleo::post(4field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 4u8, direction: 2u8, place: 1u8, value_type: 4u8, currency: 1u8, value_min: 5u64, value_max: 9u64 }, KEY, kem(), 4u8, kalux_opportunities_v1.aleo::Body { length: 1u16, words: [0field; 48] }, LATEST);
        let f6: Final = kalux_opportunities_v1.aleo::post(5field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 5u8, direction: 1u8, place: 2u8, value_type: 5u8, currency: 1u8, value_min: 18446744073709551615u64, value_max: 18446744073709551615u64 }, KEY, kem(), 30u8, kalux_opportunities_v1.aleo::Body { length: 1u16, words: [0field; 48] }, LATEST);
        let f7: Final = kalux_opportunities_v1.aleo::post(6field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 5u8, direction: 2u8, place: 3u8, value_type: 0u8, currency: 0u8, value_min: 0u64, value_max: 0u64 }, KEY, kem(), 30u8, kalux_opportunities_v1.aleo::Body { length: 1u16, words: [0field; 48] }, LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); f7.run();
            assert_eq(kalux_opportunities_v1.aleo::board_count.get(0u8), 6u32);
            assert_eq(kalux_opportunities_v1.aleo::board_at.get(5u32), kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 6field });
            assert_eq(kalux_opportunities_v1.aleo::business_count.get(std::ctx::addr()), 6u32);
            assert_eq(kalux_opportunities_v1.aleo::business_at.get(kalux_opportunities_v1.aleo::BusinessSlot { poster: std::ctx::addr(), index: 3u32 }), 4field);
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 6u32);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 5field }).value_min, 18446744073709551615u64);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 4field }).kind, 4u8);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 4field }).direction, 2u8);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 3field }).place, 3u8);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 2field }).value_type, 2u8);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 2field }).currency, 1u8);
        };
    }

    @test
    fn test_field_indexes() -> Final {
        // The field an opportunity is for: 0 (any field) is indexed under 0, 7 under 7, 255 under 255.
        // The poster's own field (7) does not limit which field it posts for.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 0u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::post(2field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::post(3field, ACME, 255u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f5: Final = kalux_opportunities_v1.aleo::post(4field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_opportunities_v1.aleo::field_count.get(0u8), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::field_count.get(7u8), 2u32);
            assert_eq(kalux_opportunities_v1.aleo::field_count.get(255u8), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::field_at.get(kalux_opportunities_v1.aleo::FieldSlot { field_of_work: 0u8, index: 0u32 }), kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field });
            assert_eq(kalux_opportunities_v1.aleo::field_at.get(kalux_opportunities_v1.aleo::FieldSlot { field_of_work: 7u8, index: 0u32 }), kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 2field });
            assert_eq(kalux_opportunities_v1.aleo::field_at.get(kalux_opportunities_v1.aleo::FieldSlot { field_of_work: 7u8, index: 1u32 }), kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 4field });
            assert_eq(kalux_opportunities_v1.aleo::field_at.get(kalux_opportunities_v1.aleo::FieldSlot { field_of_work: 255u8, index: 0u32 }), kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 3field });
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 3field }).field_of_work, 255u8);
            assert_eq(kalux_opportunities_v1.aleo::board_count.get(0u8), 4u32);
        };
    }

    @test
    fn test_update_keeps_the_field() -> Final {
        // update has no field input, so two updates leave the field and every index as posted. The
        // second update takes the value away again: the currency goes back to 0 with it.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 9u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::update(1field, kalux_opportunities_v1.aleo::Facts { kind: 2u8, direction: 2u8, place: 3u8, value_type: 3u8, currency: 1u8, value_min: 400000u64, value_max: 500000u64 }, KEY_ODD, kem(), 30u8, kalux_opportunities_v1.aleo::Body { length: 40u16, words: [6field; 48] }, LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).field_of_work, 9u8);
            assert_eq(kalux_opportunities_v1.aleo::field_count.get(9u8), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::field_at.get(kalux_opportunities_v1.aleo::FieldSlot { field_of_work: 9u8, index: 0u32 }), kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field });
            assert_eq(kalux_opportunities_v1.aleo::board_count.get(0u8), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::business_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).value_type, 0u8);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).currency, 0u8);
        };
    }

    @test
    fn test_two_businesses() -> Final {
        // The board and a field's index hold both; each business's own index holds only its own.
        let f1: Final = kalux_party_opportunities.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_opportunities.aleo::post(21field, RIVAL, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::post(22field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f5: Final = kalux_party_opportunities.aleo::post(23field, RIVAL, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_opportunities_v1.aleo::board_count.get(0u8), 3u32);
            assert_eq(kalux_opportunities_v1.aleo::board_at.get(0u32), kalux_opportunities_v1.aleo::OpportunityKey { poster: kalux_party_opportunities.aleo, id: 21field });
            assert_eq(kalux_opportunities_v1.aleo::board_at.get(1u32), kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 22field });
            assert_eq(kalux_opportunities_v1.aleo::board_at.get(2u32), kalux_opportunities_v1.aleo::OpportunityKey { poster: kalux_party_opportunities.aleo, id: 23field });
            assert_eq(kalux_opportunities_v1.aleo::business_count.get(kalux_party_opportunities.aleo), 2u32);
            assert_eq(kalux_opportunities_v1.aleo::business_at.get(kalux_opportunities_v1.aleo::BusinessSlot { poster: kalux_party_opportunities.aleo, index: 1u32 }), 23field);
            assert_eq(kalux_opportunities_v1.aleo::business_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: kalux_party_opportunities.aleo, id: 21field }).business, RIVAL);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: kalux_party_opportunities.aleo, id: 21field }).business_key, RIVAL_KEY);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 22field }).business, ACME);
            assert_eq(kalux_opportunities_v1.aleo::field_count.get(7u8), 3u32);
        };
    }

    @test
    fn test_same_id_two_accounts() -> Final {
        // Ids are per account: the party and the test program both use id 1.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_opportunities.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_opportunities.aleo::post(1field, RIVAL, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f5: Final = kalux_opportunities_v1.aleo::close(1field, LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: kalux_party_opportunities.aleo, id: 1field }).status, 1u8);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).status, 2u8);
            assert_eq(kalux_opportunities_v1.aleo::board_count.get(0u8), 2u32);
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(kalux_party_opportunities.aleo), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 0u32);
        };
    }

    @test
    fn test_close_after_name_released() -> Final {
        // A business that gave its name up can still close what it posted.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(81field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_opportunities_v1.aleo::close(81field, LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 81field }).status, 2u8);
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 0u32);
        };
    }

    @test
    fn test_update_after_take_back() -> Final {
        // A business that releases its name and takes it back keeps its opportunities.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(82field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f5: Final = kalux_opportunities_v1.aleo::update(82field, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    fn test_close_one_of_two() -> Final {
        // The control for test_close_twice_of_two_fails: closing one of two open opportunities leaves
        // one counted open.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::post(2field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f4: Final = kalux_opportunities_v1.aleo::close(1field, LATEST);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 2field }).status, 1u8);
        };
    }

    @test
    fn test_ten_open_by_default() -> Final {
        // The cap is 10 while the admin has set none: ten posts work. The eleventh is refused
        // (test_opportunities_state.leo, test_eleventh_open_fails).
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
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); f7.run(); f8.run(); f9.run(); f10.run(); f11.run();
            assert_eq(kalux_opportunities_v1.aleo::open_count.get(std::ctx::addr()), 10u32);
            assert(!kalux_opportunities_v1.aleo::settings.contains(0u8));
        };
    }

    @noupgrade
    constructor() {}
}
