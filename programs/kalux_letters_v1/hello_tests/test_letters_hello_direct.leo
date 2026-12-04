// Tests for kalux_letters_v1's `hello` called directly: the record names the account that signed,
// what must fail, and a program in the middle refused. run_tests.py runs this folder in a pass of
// its own, against a copy in which the line `assert_eq(std::ctx::caller(), signer);` also lets
// this test program call (it stands in for the signing account, since in `leo test` every call
// comes from a test program). Nothing else changes, so kalux_party_letters and kalux_party_claim,
// programs in the middle, are still refused here. The signer is the development account `leo test`
// uses by default; it is not this test program, so a hello's `from` equal to the signer shows it is
// the signer and not the caller.
import kalux_letters_v1.aleo;
import kalux_party_letters.aleo;
import kalux_party_claim.aleo;

const ANA: address = aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e;
const BEA: address = aleo1g8686979e8cc0fs0hyqcqjrpjde4np3yx40duhkqu0l70xlyuqxq8aela6;
const NOBODY: address = aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc;
// The development account `leo test` signs with.
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;
// The largest value one packed field holds: 31 bytes of 0xff.
const FULL: field = 452312848583266388373324160190187140051835877600158453279131187530910662655field;
// A lookup id of 32 bytes of 0xff, packed: 31 bytes, then 1 byte.
const LOOKUP: [field; 2] = [452312848583266388373324160190187140051835877600158453279131187530910662655field, 255field];

program test_letters_hello_direct.aleo {

    @test
    fn test_hello_is_signer() {
        let (hello, copy) = kalux_letters_v1.aleo::hello(ANA, LOOKUP, 7936u16, [FULL; 256]);
        assert_eq(hello.owner, ANA);
        assert_eq(hello.from, std::ctx::signer());
        assert_eq(hello.from, DEV);
        assert_eq(hello.lookup[0u32], FULL);
        assert_eq(hello.lookup[1u32], 255field);
        assert_eq(hello.length, 7936u16);
        assert_eq(hello.body[255u32], FULL);
        // The sender's own copy, named the same way.
        assert_eq(copy.owner, DEV);
        assert_eq(copy.from, DEV);
        assert_eq(copy.length, 7936u16);
        assert_eq(copy.body[0u32], FULL);
    }

    @test
    fn test_hello_one_byte() {
        let (hello, copy) = kalux_letters_v1.aleo::hello(BEA, [0field, 1field], 1u16, [0field; 256]);
        assert_eq(hello.owner, BEA);
        assert_eq(hello.from, DEV);
        assert_eq(hello.length, 1u16);
    }

    // The same inputs as a call that works, through a program in the middle: refused.
    @test
    @should_fail
    fn test_hello_relayed_fails() {
        let (hello, copy) = kalux_party_letters.aleo::hello(ANA, LOOKUP, 1218u16, [2field; 256]);
    }

    // A third-party program that calls `hello` with a recipient and bytes of its own: refused, so
    // it cannot make a hello that names whoever signed its function.
    @test
    @should_fail
    fn test_hello_third_party_fails() {
        let (hello, copy) = kalux_party_claim.aleo::claim(5u64);
    }

    @test
    @should_fail
    fn test_hello_to_nobody_fails() {
        let (hello, copy) = kalux_letters_v1.aleo::hello(NOBODY, LOOKUP, 10u16, [1field; 256]);
    }

    @test
    @should_fail
    fn test_hello_no_lookup_fails() {
        let (hello, copy) = kalux_letters_v1.aleo::hello(ANA, [0field, 0field], 10u16, [1field; 256]);
    }

    @test
    @should_fail
    fn test_hello_empty_fails() {
        let (hello, copy) = kalux_letters_v1.aleo::hello(ANA, LOOKUP, 0u16, [1field; 256]);
    }

    @test
    @should_fail
    fn test_hello_over_cap_fails() {
        let (hello, copy) = kalux_letters_v1.aleo::hello(ANA, LOOKUP, 7937u16, [FULL; 256]);
    }

    @test
    @should_fail
    fn test_hello_far_over_fails() {
        let (hello, copy) = kalux_letters_v1.aleo::hello(ANA, LOOKUP, 65535u16, [FULL; 256]);
    }

    @test
    @should_fail
    fn test_hello_relayed_nobody_fails() {
        let (hello, copy) = kalux_party_letters.aleo::hello(NOBODY, LOOKUP, 10u16, [1field; 256]);
    }

    @noupgrade
    constructor() {}
}
