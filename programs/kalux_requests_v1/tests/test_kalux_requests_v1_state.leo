// Tests for kalux_requests_v1, part 3 of 3: calls that must fail because of who calls or what the
// chain holds (a secret not the request's, a closed request, an answer from the wrong account).
// Removed requests and the fee setting need the admin's functions and are in ../admin_tests/. The
// setup is described in test_kalux_requests_v1.leo; kalux_party_requests.aleo is the second
// account.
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

program test_kalux_requests_v1_state.aleo {

    @test
    @should_fail
    fn test_same_secret_twice_fails() -> Final {
        // One secret, one id: a second request under it is refused.
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f2: Final = kalux_requests_v1.aleo::post(1field, 9u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_close_wrong_secret_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f2: Final = kalux_requests_v1.aleo::close(2field);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_close_twice_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f2: Final = kalux_requests_v1.aleo::close(1field);
        let f3: Final = kalux_requests_v1.aleo::close(1field);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_close_unknown_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::close(1field);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_answer_closed_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_requests_v1.aleo::post(2field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_requests_v1.aleo::close(1field);
        let f5: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_answer_unknown_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_answer_twice_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        let f4: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 7u16, words: [4field; 96] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_answer_by_person_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(BEA, 2u8, 0u8);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_answer_without_name_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f2: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_answer_other_field_fails() -> Final {
        // A business in field 8 answering a request in field 7.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 8u8);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_answer_after_release_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_party_closed_fails() -> Final {
        // The party posts, closes and then answers its own closed request.
        let f1: Final = kalux_party_requests.aleo::register(RIVAL, 1u8, 7u8);
        let f2: Final = kalux_party_requests.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_party_requests.aleo::close(1field);
        let f4: Final = kalux_party_requests.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @noupgrade
    constructor() {}
}
