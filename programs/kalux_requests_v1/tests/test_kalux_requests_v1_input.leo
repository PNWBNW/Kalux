// Tests for kalux_requests_v1, part 2 of 3: inputs that must fail. Each test makes the same calls
// as a passing test with one input changed. The setup is described in test_kalux_requests_v1.leo.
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

program test_kalux_requests_v1_input.aleo {

    @test
    @should_fail
    fn test_zero_secret_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(0field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_secret_high_bits_fail() -> Final {
        // A secret with a bit set above its 31 bytes (2^248 + 1).
        let f1: Final = kalux_requests_v1.aleo::post(452312848583266388373324160190187140051835877600158453279131187530910662657field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_field_zero_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(1field, 0u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_key_too_short_fails() -> Final {
        // Shorter than a P-256 key.
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 32u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_key_too_long_fails() -> Final {
        // Malformed packed bytes: a length the 52 fields cannot hold.
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1613u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_days_zero_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 0u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_days_beyond_limit_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 31u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_body_empty_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 0u16, words: [1field; 48] });
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_body_too_long_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 1489u16, words: [1field; 48] });
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_reply_empty_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 0u16, words: [4field; 96] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_reply_too_long_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 2977u16, words: [4field; 96] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_close_zero_secret_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f2: Final = kalux_requests_v1.aleo::close(0field);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_close_high_secret_fails() -> Final {
        // The secret 1field with bit 248 set: the same 31 bytes, refused rather than hashed to
        // the same id.
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f2: Final = kalux_requests_v1.aleo::close(452312848583266388373324160190187140051835877600158453279131187530910662656field);
        return final { f1.run(); f2.run(); };
    }

    @noupgrade
    constructor() {}
}
