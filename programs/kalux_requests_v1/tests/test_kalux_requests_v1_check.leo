// Tests for kalux_requests_v1: the admin check. The admin's functions (remove, set_request_fee)
// accept only a direct call from the program's owner. Here the signer is the development account
// `leo test` uses by default, which deploys the program and so is its owner, and every call still
// comes from a program (this test program, or kalux_party_requests.aleo in the middle), so every
// call must be refused. What the admin's functions do once the check passes is tested in
// ../admin_tests/ (programs/README.md, "The admin").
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
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;

program test_kalux_requests_v1_check.aleo {

    @test
    fn test_signer_is_the_owner() -> Final {
        // The control: the signer is the program's owner, and the request that
        // test_remove_by_program_fails tries to remove exists.
        assert_eq(std::ctx::signer(), DEV);
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_remove_by_program_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f2: Final = kalux_requests_v1.aleo::remove(ID1);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_fee_by_program_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::set_request_fee(0u64);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_fee_via_party_fails() -> Final {
        // A program in the middle, in a transaction the owner signs, setting a fee that would stop
        // every new request.
        let f1: Final = kalux_party_requests.aleo::set_request_fee(1u64);
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
