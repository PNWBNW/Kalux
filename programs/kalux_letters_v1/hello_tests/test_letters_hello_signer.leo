// Tests for kalux_letters_v1's `hello` signed by an account other than the development account,
// in the same pass as test_letters_hello_direct.leo (this test program stands in for the
// signing account). programs/run_tests.py makes a throwaway account for each run and writes its
// private key in place of OTHER_SIGNER_PRIVATE_KEY in a temporary copy of this file; no key is
// kept in the repository.
import kalux_letters_v1.aleo;
import kalux_party_letters.aleo;
import kalux_party_claim.aleo;

const ANA: address = aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;

program test_letters_hello_signer.aleo {
    // The control: a hello and its copy name whoever signs, not a fixed account.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    fn test_hello_follows_signer() {
        let (hello, copy) = kalux_letters_v1.aleo::hello(ANA, [1field, 0field], 10u16, [1field; 256]);
        assert_eq(hello.owner, ANA);
        assert_eq(hello.from, std::ctx::signer());
        assert_neq(hello.from, DEV);
        assert_eq(copy.owner, std::ctx::signer());
        assert_eq(copy.from, std::ctx::signer());
    }

    // The same call through a program in the middle, as the same signer: refused.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_hello_relayed_fails() {
        let (hello, copy) = kalux_party_letters.aleo::hello(ANA, [1field, 0field], 10u16, [1field; 256]);
    }

    // A third-party program's function, signed by this account: it cannot make a hello in its name.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_hello_third_party_fails() {
        let (hello, copy) = kalux_party_claim.aleo::claim(5u64);
    }

    @noupgrade
    constructor() {}
}
