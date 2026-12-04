// Tests for kalux_requests_v1: what the admin's functions do (remove, set_request_fee), and what
// the board does once they have run.
//
// These run only through programs/run_tests.py, against a temporary copy of the program in which
// the admin check reads the signer instead of the caller: the one line
// `let admin_caller: address = std::ctx::caller();` in each admin function becomes
// `std::ctx::signer()`. The runner fails unless it changes exactly that line, once in each of the
// two admin functions. Here the signer, the development account, is the program's owner, so the
// check passes and the rest of each function runs as deployed.
//
// The real check (caller, not signer) is tested in ../tests/test_kalux_requests_v1_check.leo and
// ../signer_tests/. Setup otherwise as in ../tests/test_kalux_requests_v1.leo.
import kalux_names_v1.aleo;
import kalux_requests_v1.aleo;

const ACME: field = 146820244811142296272462689field;
const RIVAL: field = 8026308904419223922field;
const BEA: field = 6382946field;
// The ids of the requests posted with the secrets 1field and 2field: the first 31 bytes of
// SHA3-256 over "KALUX::REQUEST_ID::v1" and the secret's 31 bytes, as @kalux/chain's requestId
// computes them (packages/chain/src/programs/requests.test.ts). `post` computes the same in its
// circuit.
const ID1: field = 259474991858178432164543585519279078870310383946620546548705907429573731295field;
const ID2: field = 369582122463774265110664652024198162378412514625764099836385074031917346154field;

program test_kalux_requests_v1_admin.aleo {

    // ---- What must work ----

    @test
    fn test_remove_open() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f2: Final = kalux_requests_v1.aleo::remove(ID1);
        return final {
            f1.run(); f2.run();
            assert_eq(kalux_requests_v1.aleo::requests.get(ID1).status, 3u8);
        };
    }

    @test
    fn test_remove_closed() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f2: Final = kalux_requests_v1.aleo::close(1field);
        let f3: Final = kalux_requests_v1.aleo::remove(ID1);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_requests_v1.aleo::requests.get(ID1).status, 3u8);
        };
    }

    @test
    fn test_remove_one_of_two() -> Final {
        // The control for test_answer_removed_fails.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_requests_v1.aleo::post(2field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_requests_v1.aleo::remove(ID1);
        let f5: Final = kalux_requests_v1.aleo::answer(ID2, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_requests_v1.aleo::answer_count.get(ID2), 1u32);
        };
    }

    @test
    fn test_fee_back_to_zero() -> Final {
        let f1: Final = kalux_requests_v1.aleo::set_request_fee(5u64);
        let f2: Final = kalux_requests_v1.aleo::set_request_fee(0u64);
        let f3: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_requests_v1.aleo::settings.get(0u8), 0u64);
        };
    }

    // ---- What must fail ----

    @test
    @should_fail
    fn test_fee_stops_requests_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::set_request_fee(1u64);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_remove_twice_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f2: Final = kalux_requests_v1.aleo::remove(ID1);
        let f3: Final = kalux_requests_v1.aleo::remove(ID1);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_remove_unknown_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::remove(ID1);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_answer_removed_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_requests_v1.aleo::remove(ID1);
        let f4: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_close_removed_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f2: Final = kalux_requests_v1.aleo::remove(ID1);
        let f3: Final = kalux_requests_v1.aleo::close(1field);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @noupgrade
    constructor() {}
}
