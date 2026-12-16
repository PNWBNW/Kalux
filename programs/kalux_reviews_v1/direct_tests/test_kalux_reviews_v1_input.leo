// Tests for kalux_reviews_v1 called directly, part 2 of 5: what must fail on its inputs. Each makes the calls of a test that works, with one
// thing changed. run_tests.py runs direct_tests/ in a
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

program test_kalux_reviews_v1_input.aleo {

    // The control: the same offer, with nothing changed, works.
    @test
    fn test_offer_alone() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        return final {
            f0.run(); f1.run();
        };
    }

    @test
    @should_fail
    fn test_offer_to_nobody_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(NOBODY, 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        return final {
            f0.run(); f1.run();
        };
    }

    // An offer to the business's own account.
    @test
    @should_fail
    fn test_offer_to_itself_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::addr(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        return final {
            f0.run(); f1.run();
        };
    }

    @test
    @should_fail
    fn test_offer_nonce_zero_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 0field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        return final {
            f0.run(); f1.run();
        };
    }

    // A nonce with a bit set above its 31 bytes.
    @test
    @should_fail
    fn test_offer_nonce_too_wide_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), WIDE, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        return final {
            f0.run(); f1.run();
        };
    }

    // One block past the latest deadline, where the review window would overflow.
    @test
    @should_fail
    fn test_offer_deadline_over_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, 4284455296u32, [5field, 6field], 1u8, 7field, 1u16, 0field);
        return final {
            f0.run(); f1.run();
        };
    }

    @test
    @should_fail
    fn test_offer_deadline_max_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, 4294967295u32, [5field, 6field], 1u8, 7field, 1u16, 0field);
        return final {
            f0.run(); f1.run();
        };
    }

    // A deadline of height 0, which the test ledger's height (above 0) is past: the acceptance
    // can name no block after it, so the chain refuses it.
    @test
    @should_fail
    fn test_accept_past_deadline_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, 0u32, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), 0u32);
        return final {
            f0.run(); f1.run(); f2.run();
        };
    }

    // An acceptance that names a block after the offer's deadline as its last.
    @test
    @should_fail
    fn test_accept_until_over_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), 403201u32);
        return final {
            f0.run(); f1.run(); f2.run();
        };
    }

    // An acceptance whose last block (0) the chain is already past, though the deadline is not.
    @test
    @should_fail
    fn test_accept_until_behind_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), 0u32);
        return final {
            f0.run(); f1.run(); f2.run();
        };
    }

    // A review that names a block after its window as its last: the deadline plus 365 days of
    // blocks, plus one.
    @test
    @should_fail
    fn test_review_until_over_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, 10915201u32);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
        };
    }

    // A review whose last block (0) the chain is already past.
    @test
    @should_fail
    fn test_review_until_behind_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, 0u32);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
        };
    }

    // An offer made to ANA cannot be accepted by the signer: only a record's owner can spend it.
    @test
    @should_fail
    fn test_accept_not_signers_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(ANA, 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        return final {
            f0.run(); f1.run(); f2.run();
        };
    }

    @test
    @should_fail
    fn test_review_stars_zero_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 0u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
        };
    }

    @test
    @should_fail
    fn test_review_stars_six_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 6u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
        };
    }

    // 993 bytes.
    @test
    @should_fail
    fn test_review_text_over_cap_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 993u16, words: [7field; 32] }, VU);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
        };
    }

    @test
    @should_fail
    fn test_review_text_far_over_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 65535u16, words: [7field; 32] }, VU);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
        };
    }

    @test
    @should_fail
    fn test_revise_stars_zero_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let (w2, f4): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::revise(w, 0u8, 1u8, kalux_reviews_v1.aleo::Text { length: 20u16, words: [8field; 32] });
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
        };
    }

    @test
    @should_fail
    fn test_revise_stars_six_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let (w2, f4): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::revise(w, 6u8, 1u8, kalux_reviews_v1.aleo::Text { length: 20u16, words: [8field; 32] });
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
        };
    }

    @test
    @should_fail
    fn test_revise_text_over_cap_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let (w2, f4): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::revise(w, 2u8, 1u8, kalux_reviews_v1.aleo::Text { length: 993u16, words: [8field; 32] });
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
        };
    }

    @test
    @should_fail
    fn test_reply_empty_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 0u16, words: [9field; 32] });
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
        };
    }

    @test
    @should_fail
    fn test_reply_text_over_cap_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 993u16, words: [9field; 32] });
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
        };
    }

    @noupgrade
    constructor() {}
}
