// Tests for kalux_reviews_v1 called directly, part 4 of 4: signed by an account other than the development account. programs/run_tests.py
// makes a throwaway account for each run and writes its private key in place of
// OTHER_SIGNER_PRIVATE_KEY in a temporary copy of this file; no key is kept in the repository. run_tests.py runs direct_tests/ in a
// pass of its own, against a copy in which the line `assert_eq(std::ctx::caller(), std::ctx::signer());`
// in each function a person signs also lets this folder's test programs and kalux_party_reviews
// call: in `leo test` every call comes from a program, so they stand in for accounts that sign for
// themselves. Nothing else changes; kalux_relay_reviews, a program in the middle, is still refused.
//
// Who is who: the test program (std::ctx::addr()) and kalux_party_reviews are the business
// accounts, since a business is the caller of `offer` and `reply`. The customer is the signer,
// the development account `leo test` signs with, because only a record's owner can spend it; its
// direct calls (`accept`, `review`, `revise`, `withdraw`) are made by the test program standing in
// for it. Every test is one transaction on a fresh ledger at one height, below 100.
//
// Names, as fields: acme-bakery 146820244811142296272462689 (a business in field of work 7),
// rival-co 8026308904419223922 (a business), bea 6382946 (a person).
import kalux_names_v1.aleo;
import kalux_reviews_v1.aleo;
import kalux_relay_reviews.aleo;

const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;
const ACME: field = 146820244811142296272462689field;
const RIVAL: field = 8026308904419223922field;
const BEA: field = 6382946field;
const ANA: address = aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e;
const NOBODY: address = aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc;
// 14 days of blocks: a deadline the test ledger's height (below 100) is always before.
const AB: u32 = 403200u32;
// A height the test ledger is always before, and before every deadline here: what the customer's
// calls name as the last block they may land in.
const VU: u32 = 1000u32;
// The latest deadline an offer may carry: 4,294,967,295 - 365 x 28,800.
const MAX_AB: u32 = 4284455295u32;
// The largest nonce: 31 bytes of 0xff.
const FULL: field = 452312848583266388373324160190187140051835877600158453279131187530910662655field;
// The smallest nonce with a bit above its 31 bytes: 2^248.
const WIDE: field = 452312848583266388373324160190187140051835877600158453279131187530910662656field;

program test_kalux_reviews_v1_signer.aleo {

    // The control: another customer accepts and reviews; the ticket and the Authored record are
    // its own. The same nonce to the development account gives another offer id.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    fn test_other_customer() -> Final {
        let me: address = std::ctx::addr();
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(DEV, 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        assert_neq(c1.offer_id, c2.offer_id);
        let (t, a, ah, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o1, 11field, std::ctx::signer(), VU);
        let (w, f4): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        assert_eq(t.owner, std::ctx::signer());
        assert_neq(t.owner, DEV);
        assert_eq(w.owner, std::ctx::signer());
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_reviews_v1.aleo::reviews.get(job).business, me);
            assert_eq(kalux_reviews_v1.aleo::business_count.get(me), 1u32);
        };
    }

    // The development account's offer, accepted by this signer: refused.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_accept_others_offer_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(DEV, 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        return final {
            f0.run(); f1.run(); f2.run();
        };
    }

    // As this signer, through a program in the middle.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_offer_relayed_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_relay_reviews.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        return final {
            f0.run(); f1.run();
        };
    }

    @noupgrade
    constructor() {}
}
