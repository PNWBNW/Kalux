// Tests for kalux_letters_v1 signed by an account other than the development account.
// programs/run_tests.py makes a throwaway account for each run and writes its private key in
// place of OTHER_SIGNER_PRIVATE_KEY in a temporary copy of this file; no key is kept in the
// repository. Run `leo test` in the program folder directly and this file is not part of it.
import kalux_letters_v1.aleo;
import kalux_party_letters.aleo;

const ANA: address = aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;

program test_kalux_letters_v1_signer.aleo {
    // The sender's copy goes to whoever signs, not to a fixed account.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    fn test_copy_follows_signer() {
        let (letter, copy) = kalux_letters_v1.aleo::send(ANA, [1field, 0field], 10u16, [1field; 32]);
        assert_eq(letter.owner, ANA);
        assert_eq(copy.owner, std::ctx::signer());
        assert_neq(copy.owner, DEV);
    }

    // A hello names whoever signs, called directly or through a program in the middle.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    fn test_hello_follows_signer() {
        let (hello, copy) = kalux_letters_v1.aleo::hello(ANA, [1field, 0field], 10u16, [1field; 256]);
        assert_eq(hello.from, std::ctx::signer());
        assert_neq(hello.from, DEV);
        assert_eq(copy.owner, std::ctx::signer());
        let (relayed, relayed_copy) = kalux_party_letters.aleo::hello(ANA, [1field, 0field], 10u16, [1field; 256]);
        assert_eq(relayed.from, std::ctx::signer());
        assert_neq(relayed.from, DEV);
        assert_eq(relayed_copy.from, std::ctx::signer());
    }

    @noupgrade
    constructor() {}
}
