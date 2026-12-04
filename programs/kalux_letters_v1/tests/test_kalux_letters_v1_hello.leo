// Tests for kalux_letters_v1's `hello` as deployed: only a direct call from the signing account
// works, so every call made by a program is refused. In `leo test` every call comes from a test
// program, so here each call to `hello` must fail: from this test program, through
// kalux_party_letters (a program in the middle that passes the signer's inputs on), and through
// kalux_party_claim (a third-party program that calls `hello` with a recipient and bytes of its
// own). The inputs are valid in each, and the same calls work in hello_tests/, where run_tests.py
// lets this test program stand in for the signer; there a program in the middle is still refused.
import kalux_letters_v1.aleo;
import kalux_party_letters.aleo;
import kalux_party_claim.aleo;

const ANA: address = aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e;
// A lookup id of 32 bytes of 0xff, packed: 31 bytes, then 1 byte.
const LOOKUP: [field; 2] = [452312848583266388373324160190187140051835877600158453279131187530910662655field, 255field];

program test_kalux_letters_v1_hello.aleo {

    // A send from the same test program works: the refusals below are hello's own.
    @test
    fn test_send_from_program_works() {
        let (letter, copy) = kalux_letters_v1.aleo::send(ANA, LOOKUP, 10u16, [1field; 32]);
        assert_eq(letter.owner, ANA);
    }

    @test
    @should_fail
    fn test_hello_from_a_program_fails() {
        let (hello, copy) = kalux_letters_v1.aleo::hello(ANA, LOOKUP, 10u16, [1field; 256]);
    }

    @test
    @should_fail
    fn test_hello_relayed_fails() {
        let (hello, copy) = kalux_party_letters.aleo::hello(ANA, LOOKUP, 1218u16, [2field; 256]);
    }

    @test
    @should_fail
    fn test_hello_third_party_fails() {
        let (hello, copy) = kalux_party_claim.aleo::claim(5u64);
    }

    @noupgrade
    constructor() {}
}
