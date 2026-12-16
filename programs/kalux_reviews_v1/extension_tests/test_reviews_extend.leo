// Tests for kalux_reviews_v1's `extend`, run in the extension pass (programs/run_tests.py,
// pass 8; docs/architecture/HANDOFF.md, part 13, "How these are run"). In `leo test` a test is one
// transaction signed by one account and a record input must belong to the signer, so in the
// direct-call pass no test can spend the business's OfferCopy. In this pass the direct-call copy
// also changes two lines of `offer`, and nothing else: the business is the signer, not the
// caller, and an offer to oneself is let through. The signer (the development account) is then
// both the business and the acceptor, so one test offers, extends and accepts; the onward account
// is ANA, and onward "the business" is the signer. Each test that must fail stands beside a twin
// that passes and differs only in the faulty input, named in its comment. Refusals that need a
// record of another account (someone else's slip, JobOffer or OfferCopy, a slip from another
// business) are run with `leo run` on hand-written records (run_tests.py, RUN_CASES).
import kalux_names_v1.aleo;
import kalux_reviews_v1.aleo;
import kalux_party_reviews.aleo;
import kalux_relay_reviews.aleo;

const ANA: address = aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e;
const NOBODY: address = aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc;
// Deadlines: 14, 28, 21 and 42 days of blocks. The test ledger's height is below 100.
const AB: u32 = 403200u32;
const AB2: u32 = 806400u32;
const MID: u32 = 604800u32;
const AB3: u32 = 1209600u32;
// What an acceptance names as its last block: VU is before every deadline; VU2 is past AB and
// before AB2, so only a slip makes it good.
const VU: u32 = 1000u32;
const VU2: u32 = 500000u32;
// The latest deadline an offer may carry: 4,294,967,295 - 365 x 28,800.
const MAX_AB: u32 = 4284455295u32;
// A terms hash: any nonzero field below 2^248.
const TERMS: field = 120865623717656327820523058817543481527400023203589551368693387221558421659field;

program test_reviews_extend.aleo {

    // `extend` one block later than the copy's deadline. The twin of the equal and earlier refusals
    // and of the middle-program refusal.
    @test
    fn test_extend_one_later() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, AB + 1u32);
        assert_eq(x.accept_by, AB + 1u32);
        return final { f1.run(); };
    }

    // Twin: test_extend_one_later, the same height.
    @test
    @should_fail
    fn test_extend_equal_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, AB);
        return final { f1.run(); };
    }

    // Twin: test_extend_one_later, an earlier height.
    @test
    @should_fail
    fn test_extend_earlier_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, AB - 1u32);
        return final { f1.run(); };
    }

    // Twin: test_extend_one_later, through a program in the middle.
    @test
    @should_fail
    fn test_extend_relay_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_relay_reviews.aleo::extend(c, AB + 1u32);
        return final { f1.run(); };
    }

    // `extend` to MAX_ACCEPT_BY, accepted there. The twin of the next.
    @test
    fn test_extend_to_max() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, MAX_AB);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o, x, 11field, ANA, MAX_AB);
        assert_eq(t.accept_by, MAX_AB);
        return final { f1.run(); f2.run(); };
    }

    // Twin: test_extend_to_max, one block past MAX_ACCEPT_BY.
    @test
    @should_fail
    fn test_extend_past_max_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, MAX_AB + 1u32);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o, x, 11field, ANA, MAX_AB);
        return final { f1.run(); f2.run(); };
    }

    // Extending again spends the new copy. The twin of the next.
    @test
    fn test_extend_new_copy() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x1, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, AB2);
        let (x2, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c2, AB2 + 1u32);
        assert_eq(c3.accept_by, AB2 + 1u32);
        return final { f1.run(); };
    }

    // Twin: test_extend_new_copy, the spent copy extended again: an OfferCopy is spent once.
    @test
    @should_fail
    fn test_copy_twice_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x1, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, AB2);
        let (x2, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, AB2 + 1u32);
        return final { f1.run(); };
    }

    // kalux_party_reviews, a second account, passes `extend` on (it stands in for an account here).
    @test
    fn test_extend_from_party() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_party_reviews.aleo::extend(c, AB2);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_party_reviews.aleo::accept_extended(o, x, 11field, ANA, VU2);
        assert_eq(h.accept_by, AB2);
        return final { f1.run(); f2.run(); };
    }
    @noupgrade
    constructor() {}
}
