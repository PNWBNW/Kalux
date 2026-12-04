// Tests for kalux_requests_v1 signed by an account that is not the admin. programs/run_tests.py
// makes a throwaway account for each run and writes its private key in place of
// OTHER_SIGNER_PRIVATE_KEY in a temporary copy of this file; no key is kept in the repository.
// Run `leo test` in the program folder directly and this file is not part of it.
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
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;

program test_kalux_requests_v1_signer.aleo {

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    fn test_other_signer_posts() -> Final {
        // The control: this signer is someone else, and posting, answering and closing work for
        // them as for anyone.
        assert_neq(std::ctx::signer(), DEV);
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_requests_v1.aleo::answer(ID1, kalux_requests_v1.aleo::Reply { length: 100u16, words: [4field; 96] });
        let f4: Final = kalux_requests_v1.aleo::close(1field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_remove_not_admin_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::post(1field, 7u8, kalux_requests_v1.aleo::AnswerKey { length: 1601u16, words: [3field; 52] }, 5u8, kalux_requests_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f2: Final = kalux_requests_v1.aleo::remove(ID1);
        return final { f1.run(); f2.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_fee_not_admin_fails() -> Final {
        let f1: Final = kalux_requests_v1.aleo::set_request_fee(0u64);
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
