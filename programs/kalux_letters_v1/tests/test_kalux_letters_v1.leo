// Tests for kalux_letters_v1: what a letter and a page must carry, and what must fail.
// These functions have no on-chain code, so each test calls one and reads the records it returns.
// The signer is the development account `leo test` uses by default. `hello` is tested in
// test_kalux_letters_v1_hello.leo.
import kalux_letters_v1.aleo;

const ANA: address = aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e;
const BEA: address = aleo1g8686979e8cc0fs0hyqcqjrpjde4np3yx40duhkqu0l70xlyuqxq8aela6;
const NOBODY: address = aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc;
// The largest value one packed field holds: 31 bytes of 0xff.
const FULL: field = 452312848583266388373324160190187140051835877600158453279131187530910662655field;
// A lookup id of 32 bytes of 0xff, packed: 31 bytes, then 1 byte.
const LOOKUP: [field; 2] = [452312848583266388373324160190187140051835877600158453279131187530910662655field, 255field];

program test_kalux_letters_v1.aleo {

    // ---- What must work ----

    @test
    fn test_send_both_copies() {
        let (letter, copy) = kalux_letters_v1.aleo::send(ANA, LOOKUP, 992u16, [FULL; 32]);
        assert_eq(letter.owner, ANA);
        assert_eq(letter.lookup[0u32], FULL);
        assert_eq(letter.lookup[1u32], 255field);
        assert_eq(letter.length, 992u16);
        assert_eq(letter.body[31u32], FULL);
        assert_eq(copy.owner, std::ctx::signer());
        assert_eq(copy.lookup[1u32], 255field);
        assert_eq(copy.length, 992u16);
        assert_eq(copy.body[0u32], FULL);
    }

    @test
    fn test_send_one_byte() {
        let (letter, copy) = kalux_letters_v1.aleo::send(ANA, [0field, 1field], 1u16, [0field; 32]);
        assert_eq(letter.length, 1u16);
        assert_eq(letter.lookup[1u32], 1field);
    }

    @test
    fn test_page_first_of_one() {
        let page = kalux_letters_v1.aleo::send_page(ANA, LOOKUP, 0u8, 1u8, 1u16, [3field; 256]);
        assert_eq(page.owner, ANA);
        assert_eq(page.page, 0u8);
        assert_eq(page.pages, 1u8);
        assert_eq(page.length, 1u16);
    }

    @test
    fn test_page_last_of_sixteen() {
        let page = kalux_letters_v1.aleo::send_page(ANA, LOOKUP, 15u8, 16u8, 7936u16, [FULL; 256]);
        assert_eq(page.page, 15u8);
        assert_eq(page.pages, 16u8);
        assert_eq(page.length, 7936u16);
        assert_eq(page.body[255u32], FULL);
        assert_eq(page.lookup[0u32], FULL);
    }

    @test
    fn test_page_ninth_of_nine() {
        // The worst case of a 64 KiB message: nine pages.
        let page = kalux_letters_v1.aleo::send_page(BEA, LOOKUP, 8u8, 9u8, 2078u16, [FULL; 256]);
        assert_eq(page.owner, BEA);
        assert_eq(page.page, 8u8);
    }

    @test
    fn test_many_each_in_place() {
        let to: [address; 8] = [ANA, BEA, ANA, BEA, ANA, BEA, ANA, BEA];
        let (a, b, c, d, e, f, g, h, copy) = kalux_letters_v1.aleo::send_many(to, LOOKUP, 992u16, [FULL; 32]);
        assert_eq(a.owner, ANA);
        assert_eq(b.owner, BEA);
        assert_eq(c.owner, ANA);
        assert_eq(d.owner, BEA);
        assert_eq(e.owner, ANA);
        assert_eq(f.owner, BEA);
        assert_eq(g.owner, ANA);
        assert_eq(h.owner, BEA);
        assert_eq(h.length, 992u16);
        assert_eq(d.body[31u32], FULL);
        assert_eq(copy.owner, std::ctx::signer());
        assert_eq(copy.lookup[0u32], FULL);
    }

    @test
    fn test_many_padded_with_signer() {
        // Two recipients; the other six places are the signer's own address.
        let me: address = std::ctx::signer();
        let to: [address; 8] = [ANA, BEA, me, me, me, me, me, me];
        let (a, b, c, d, e, f, g, h, copy) = kalux_letters_v1.aleo::send_many(to, LOOKUP, 10u16, [1field; 32]);
        assert_eq(a.owner, ANA);
        assert_eq(b.owner, BEA);
        assert_eq(c.owner, me);
        assert_eq(h.owner, me);
        assert_eq(copy.owner, me);
    }

    // ---- What must fail ----

    @test
    @should_fail
    fn test_send_to_nobody_fails() {
        let (a, b) = kalux_letters_v1.aleo::send(NOBODY, LOOKUP, 10u16, [1field; 32]);
    }

    @test
    @should_fail
    fn test_send_no_lookup_fails() {
        let (a, b) = kalux_letters_v1.aleo::send(ANA, [0field, 0field], 10u16, [1field; 32]);
    }

    @test
    @should_fail
    fn test_send_empty_fails() {
        let (a, b) = kalux_letters_v1.aleo::send(ANA, LOOKUP, 0u16, [1field; 32]);
    }

    @test
    @should_fail
    fn test_send_over_capacity_fails() {
        let (a, b) = kalux_letters_v1.aleo::send(ANA, LOOKUP, 993u16, [FULL; 32]);
    }

    @test
    @should_fail
    fn test_send_far_over_fails() {
        let (a, b) = kalux_letters_v1.aleo::send(ANA, LOOKUP, 65535u16, [FULL; 32]);
    }

    @test
    @should_fail
    fn test_page_to_nobody_fails() {
        let p = kalux_letters_v1.aleo::send_page(NOBODY, LOOKUP, 0u8, 1u8, 10u16, [1field; 256]);
    }

    @test
    @should_fail
    fn test_page_no_lookup_fails() {
        let p = kalux_letters_v1.aleo::send_page(ANA, [0field, 0field], 0u8, 1u8, 10u16, [1field; 256]);
    }

    @test
    @should_fail
    fn test_page_empty_fails() {
        let p = kalux_letters_v1.aleo::send_page(ANA, LOOKUP, 0u8, 1u8, 0u16, [1field; 256]);
    }

    @test
    @should_fail
    fn test_page_over_capacity_fails() {
        let p = kalux_letters_v1.aleo::send_page(ANA, LOOKUP, 0u8, 1u8, 7937u16, [FULL; 256]);
    }

    @test
    @should_fail
    fn test_page_equal_count_fails() {
        let p = kalux_letters_v1.aleo::send_page(ANA, LOOKUP, 1u8, 1u8, 10u16, [1field; 256]);
    }

    @test
    @should_fail
    fn test_page_beyond_count_fails() {
        let p = kalux_letters_v1.aleo::send_page(ANA, LOOKUP, 9u8, 3u8, 10u16, [1field; 256]);
    }

    @test
    @should_fail
    fn test_page_count_zero_fails() {
        let p = kalux_letters_v1.aleo::send_page(ANA, LOOKUP, 0u8, 0u8, 10u16, [1field; 256]);
    }

    @test
    @should_fail
    fn test_page_count_17_fails() {
        let p = kalux_letters_v1.aleo::send_page(ANA, LOOKUP, 0u8, 17u8, 10u16, [1field; 256]);
    }

    @test
    @should_fail
    fn test_many_nobody_first_fails() {
        let (a, b, c, d, e, f, g, h, i) = kalux_letters_v1.aleo::send_many([NOBODY, BEA, ANA, BEA, ANA, BEA, ANA, BEA], LOOKUP, 10u16, [1field; 32]);
    }

    @test
    @should_fail
    fn test_many_nobody_middle_fails() {
        let (a, b, c, d, e, f, g, h, i) = kalux_letters_v1.aleo::send_many([ANA, BEA, ANA, BEA, NOBODY, BEA, ANA, BEA], LOOKUP, 10u16, [1field; 32]);
    }

    @test
    @should_fail
    fn test_many_nobody_last_fails() {
        let (a, b, c, d, e, f, g, h, i) = kalux_letters_v1.aleo::send_many([ANA, BEA, ANA, BEA, ANA, BEA, ANA, NOBODY], LOOKUP, 10u16, [1field; 32]);
    }

    @test
    @should_fail
    fn test_many_no_lookup_fails() {
        let (a, b, c, d, e, f, g, h, i) = kalux_letters_v1.aleo::send_many([ANA, BEA, ANA, BEA, ANA, BEA, ANA, BEA], [0field, 0field], 10u16, [1field; 32]);
    }

    @test
    @should_fail
    fn test_many_empty_fails() {
        let (a, b, c, d, e, f, g, h, i) = kalux_letters_v1.aleo::send_many([ANA, BEA, ANA, BEA, ANA, BEA, ANA, BEA], LOOKUP, 0u16, [1field; 32]);
    }

    @test
    @should_fail
    fn test_many_over_capacity_fails() {
        let (a, b, c, d, e, f, g, h, i) = kalux_letters_v1.aleo::send_many([ANA, BEA, ANA, BEA, ANA, BEA, ANA, BEA], LOOKUP, 993u16, [FULL; 32]);
    }

    @noupgrade
    constructor() {}
}
