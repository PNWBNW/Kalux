// Tests for kalux_requests_v1, part 1 of 3: what must work, with what the board holds read back
// from its mappings at the end of each test.
//
// How the tests are set up (programs/README.md, "Tests"):
//   - Every test starts from an empty ledger and runs as one transaction, so every call in a test
//     sees the same block height. Expiry cannot be reached inside a test.
//   - The test program is the caller of every program it calls. A request names no account, so
//     the same test program can post a request and, holding a business name, answer it.
//   - kalux_party_requests.aleo is a second account.
//   - The secrets are small numbers here; the app makes each one from 31 random bytes.
//
// Names, as fields: acme-bakery 146820244811142296272462689 (a business in field of work 7),
// rival-co 8026308904419223922 (a business the party registers), bea 6382946 (a person).
import kalux_names_v1.aleo;
import kalux_requests_v1.aleo;
import kalux_party_requests.aleo;

const ACME: field = 146820244811142296272462689field;
const RIVAL: field = 8026308904419223922field;
const BEA: field = 6382946field;
// The ids of the requests posted with the secrets 1field and 2field: the first 31 bytes of
// SHA3-256 over "KALUX::REQUEST_ID::v1" and the secret's 31 bytes, as @kalux/chain's requestId
// computes them (packages/chain/src/programs/requests.test.ts). `post` computes the same in its
// circuit.
const ID1: field = 259474991858178432164543585519279078870310383946620546548705907429573731295field;
const ID2: field = 369582122463774265110664652024198162378412514625764099836385074031917346154field;

program test_kalux_requests_v1.aleo {

    // ---- What must work ----

    @test
    fn test_post_answer_close() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        let f4: Final = kalux_requests_v1.aleo::close(1field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            let r: kalux_requests_v1.aleo::Request = kalux_requests_v1.aleo::requests.get(ID1);
            let h: u32 = std::ctx::block_height();
            assert_eq(r.field_of_work, 7u8);
            assert_eq(r.posted_at, h);
            assert_eq(r.updated_at, h);
            assert_eq(r.expires_at, h + 5u32 * 28800u32);
            assert_eq(r.status, 2u8);
            assert_eq(kalux_requests_v1.aleo::bodies.get(ID1).length, 9u16);
            assert_eq(kalux_requests_v1.aleo::answer_keys.get(ID1).length, 1601u16);
            assert_eq(kalux_requests_v1.aleo::answer_keys.get(ID1).words[51u32], 3field);
            assert_eq(kalux_requests_v1.aleo::board_count.get(0u8), 1u32);
            assert_eq(kalux_requests_v1.aleo::board_at.get(0u32), ID1);
            assert_eq(kalux_requests_v1.aleo::field_count.get(7u8), 1u32);
            assert_eq(kalux_requests_v1.aleo::field_at.get(kalux_requests_v1.aleo::FieldSlot { field_of_work: 7u8, index: 0u32 }), ID1);
            let a: kalux_requests_v1.aleo::Answer = kalux_requests_v1.aleo::answers.get(kalux_requests_v1.aleo::AnswerRef { request: ID1, business: std::ctx::addr() });
            assert_eq(a.business_key, kalux_names_v1.aleo::name_of.get(std::ctx::addr()));
            assert_eq(a.answered_at, h);
            assert_eq(a.length, 100u16);
            assert_eq(a.words[95u32], 4field);
            assert_eq(kalux_requests_v1.aleo::answer_count.get(ID1), 1u32);
            assert_eq(kalux_requests_v1.aleo::answer_at.get(kalux_requests_v1.aleo::AnswerSlot { request: ID1, index: 0u32 }), std::ctx::addr());
        };
    }

    @test
    fn test_largest_sizes() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1612u16, words: [3field; 52] }, 30u8, kalux_requests_v1.aleo::Body { length: 1488u16, words: [1field; 48] });
        let f3: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 2976u16, words: [4field; 96] });
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_requests_v1.aleo::requests.get(ID1).expires_at, std::ctx::block_height() + 30u32 * 28800u32);
            assert_eq(kalux_requests_v1.aleo::answer_keys.get(ID1).length, 1612u16);
            assert_eq(kalux_requests_v1.aleo::bodies.get(ID1).length, 1488u16);
            assert_eq(kalux_requests_v1.aleo::answers.get(kalux_requests_v1.aleo::AnswerRef { request: ID1, business: std::ctx::addr() }).length, 2976u16);
        };
    }

    @test
    fn test_smallest_sizes() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 33u16, words: [3field; 52] }, 1u8, kalux_requests_v1.aleo::Body { length: 1u16, words: [1field; 48] });
        let f3: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 1u16, words: [4field; 96] });
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_requests_v1.aleo::requests.get(ID1).expires_at, std::ctx::block_height() + 28800u32);
        };
    }

    @test
    fn test_two_answers() -> Final {
        // Two businesses in the field answer one request; the index keeps their order.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_requests.aleo::register(RIVAL, 1u8, 7u8);
        let f3: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_party_requests.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        let f5: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_requests_v1.aleo::answer_count.get(ID1), 2u32);
            assert_eq(kalux_requests_v1.aleo::answer_at.get(kalux_requests_v1.aleo::AnswerSlot { request: ID1, index: 0u32 }), kalux_party_requests.aleo);
            assert_eq(kalux_requests_v1.aleo::answer_at.get(kalux_requests_v1.aleo::AnswerSlot { request: ID1, index: 1u32 }), std::ctx::addr());
            assert_eq(kalux_requests_v1.aleo::answers.get(kalux_requests_v1.aleo::AnswerRef { request: ID1, business: kalux_party_requests.aleo }).business_key, kalux_names_v1.aleo::name_of.get(kalux_party_requests.aleo));
        };
    }

    @test
    fn test_two_fields() -> Final {
        // Two requests in two fields, posted by an account that holds no name at all.
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f2: Final = kalux_requests_v1.aleo::post(2field, 9u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final {
            f1.run(); f2.run();
            assert_eq(kalux_requests_v1.aleo::board_count.get(0u8), 2u32);
            assert_eq(kalux_requests_v1.aleo::board_at.get(1u32), ID2);
            assert_eq(kalux_requests_v1.aleo::field_count.get(7u8), 1u32);
            assert_eq(kalux_requests_v1.aleo::field_count.get(9u8), 1u32);
            assert_eq(kalux_requests_v1.aleo::field_at.get(kalux_requests_v1.aleo::FieldSlot { field_of_work: 9u8, index: 0u32 }), ID2);
            assert_eq(kalux_requests_v1.aleo::requests.get(ID2).field_of_work, 9u8);
        };
    }

    @test
    fn test_secret_closes_not_account() -> Final {
        // The party posts, and the test program, another account, closes with the secret: the
        // secret decides, never the account.
        let f1: Final = kalux_party_requests.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f2: Final = kalux_requests_v1.aleo::close(1field);
        return final {
            f1.run(); f2.run();
            assert_eq(kalux_requests_v1.aleo::requests.get(ID1).status, 2u8);
        };
    }

    @test
    fn test_answer_one_of_two() -> Final {
        // One business answers two requests: one answer per request, not per business.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_requests_v1.aleo::post(2field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        let f5: Final = kalux_requests_v1.aleo::answer(ID2, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_requests_v1.aleo::answer_count.get(ID2), 1u32);
        };
    }

    @test
    fn test_answer_two_fields_hop() -> Final {
        // A known limit, recorded: the field check sorts answers by field and keeps nobody out.
        // One account answers in field 7, releases its name, takes it back in field 3 and answers
        // there, all in one block (programs/README.md, kalux_requests_v1, Known limits).
        let f1: Final = kalux_party_requests.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f2: Final = kalux_party_requests.aleo::post(2field, 3u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        let f5: Final = kalux_names_v1.aleo::release();
        let f6: Final = kalux_names_v1.aleo::register(ACME, 1u8, 3u8);
        let f7: Final = kalux_requests_v1.aleo::answer(ID2, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); f7.run();
            assert_eq(kalux_requests_v1.aleo::answer_count.get(ID1), 1u32);
            assert_eq(kalux_requests_v1.aleo::answer_count.get(ID2), 1u32);
            assert_eq(kalux_requests_v1.aleo::answer_at.get(kalux_requests_v1.aleo::AnswerSlot { request: ID1, index: 0u32 }), std::ctx::addr());
            assert_eq(kalux_requests_v1.aleo::answer_at.get(kalux_requests_v1.aleo::AnswerSlot { request: ID2, index: 0u32 }), std::ctx::addr());
        };
    }

    @test
    fn test_close_one_of_two() -> Final {
        // The control for test_answer_closed_fails: the other request still takes answers.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_requests_v1.aleo::post(2field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_requests_v1.aleo::close(1field);
        let f5: Final = kalux_requests_v1.aleo::answer(ID2, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_requests_v1.aleo::requests.get(ID2).status, 1u8);
        };
    }

    @noupgrade
    constructor() {}
}
