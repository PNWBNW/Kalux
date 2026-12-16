// Tests for kalux_reviews_v1 called directly, part 3 of 5: what must fail on what the chain holds, on who calls, and through a program in the
// middle, the admin's functions included (with two controls). run_tests.py runs direct_tests/ in a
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
import kalux_party_reviews.aleo;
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

program test_kalux_reviews_v1_state.aleo {

    // A ticket from an offer by a person's account: a person is never reviewed (R-8).
    @test
    @should_fail
    fn test_review_person_fails() -> Final {
        let f0: Final = kalux_party_reviews.aleo::register(BEA, 2u8, 0u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_party_reviews.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
        };
    }

    // A ticket from an offer by an account that never registered a name (it has no kind).
    @test
    @should_fail
    fn test_review_no_kind_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        return final {
            f1.run(); f2.run(); f3.run();
        };
    }

    // One review per job id. The same nonce sent twice to the same customer and both accepted with
    // the same salt give the same job id twice: the second review is refused. (With a salt of its
    // own each acceptance has its own job id: test_same_nonce_same_customer.)
    @test
    @should_fail
    fn test_review_job_twice_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t1, a1, a1h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o1, 11field, std::ctx::signer(), VU);
        let (t2, a2, a2h, f4): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o2, 11field, std::ctx::signer(), VU);
        let (w1, f5): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t1, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let (w2, f6): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t2, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run();
        };
    }

    // A withdrawn review keeps its job id taken for good: a second ticket for the same job id
    // (the same nonce and the same salt) cannot write a new review there.
    @test
    @should_fail
    fn test_rereview_withdrawn_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t1, a1, a1h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o1, 11field, std::ctx::signer(), VU);
        let (t2, a2, a2h, f4): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o2, 11field, std::ctx::signer(), VU);
        let (w1, f5): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t1, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f6: Final = kalux_reviews_v1.aleo::withdraw(w1);
        let (w2, f7): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t2, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); f7.run();
        };
    }

    // The control for the test above: the same calls without the second review.
    @test
    fn test_withdraw_two_tickets() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t1, a1, a1h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o1, 11field, std::ctx::signer(), VU);
        let (t2, a2, a2h, f4): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o2, 11field, std::ctx::signer(), VU);
        assert_eq(t1.job, t2.job);
        let (w1, f5): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t1, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f6: Final = kalux_reviews_v1.aleo::withdraw(w1);
        let job: field = t1.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run();
            assert_eq(kalux_reviews_v1.aleo::reviews.get(job).status, 2u8);
        };
    }

    // A ticket is spent by its review.
    @test
    @should_fail
    fn test_review_ticket_twice_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w1, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let (w2, f4): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
        };
    }

    // A second revision.
    @test
    @should_fail
    fn test_revise_twice_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let (w2, f4): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::revise(w, 2u8, 1u8, kalux_reviews_v1.aleo::Text { length: 20u16, words: [8field; 32] });
        let (w3, f5): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::revise(w2, 3u8, 1u8, kalux_reviews_v1.aleo::Text { length: 20u16, words: [8field; 32] });
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
        };
    }

    // The Authored record is spent by `withdraw`, so the network refuses the second spend before
    // the status is read. The status check itself is tested where the record is still unspent:
    // admin_tests/ (test_revise_removed_fails, test_withdraw_removed_fails).
    @test
    @should_fail
    fn test_revise_withdrawn_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::withdraw(w);
        let (w2, f5): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::revise(w, 2u8, 1u8, kalux_reviews_v1.aleo::Text { length: 20u16, words: [8field; 32] });
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
        };
    }

    // The Authored record is spent by `withdraw`; the network refuses the second spend.
    @test
    @should_fail
    fn test_withdraw_twice_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::withdraw(w);
        let f5: Final = kalux_reviews_v1.aleo::withdraw(w);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
        };
    }

    // Another business account replies to a review of acme-bakery.
    @test
    @should_fail
    fn test_reply_other_business_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let f3: Final = kalux_party_reviews.aleo::register(RIVAL, 1u8, 7u8);
        let (w, f4): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f5: Final = kalux_party_reviews.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
        };
    }

    // The customer's account (the test program, which wrote the review) replies to it.
    @test
    @should_fail
    fn test_reply_customer_fails() -> Final {
        let f0: Final = kalux_party_reviews.aleo::register(RIVAL, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_party_reviews.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
        };
    }

    @test
    @should_fail
    fn test_reply_twice_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        let f5: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 31u16, words: [9field; 32] });
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
        };
    }

    @test
    @should_fail
    fn test_reply_twice_revised_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        let (w2, f5): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::revise(w, 2u8, 1u8, kalux_reviews_v1.aleo::Text { length: 20u16, words: [8field; 32] });
        let f6: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        let f7: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); f7.run();
        };
    }

    @test
    @should_fail
    fn test_reply_withdrawn_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::withdraw(w);
        let f5: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
        };
    }

    // An accepted job with no review yet.
    @test
    @should_fail
    fn test_reply_no_review_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let f3: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
        };
    }

    // The admin's functions, with the program's owner signing (in `leo test` the development
    // account is the owner) and a program in the middle. In this pass the admin check is as
    // committed: it reads the caller. A review and a reply exist, so nothing but that check can
    // refuse these calls. The control: the same calls without the admin's.
    @test
    fn test_review_and_reply_exist() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_reviews_v1.aleo::reviews.get(job).status, 1u8);
            assert_eq(kalux_reviews_v1.aleo::replies.get(job).status, 1u8);
        };
    }

    // The owner signs; the test program is in the middle.
    @test
    @should_fail
    fn test_remove_in_the_middle_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        let f5: Final = kalux_reviews_v1.aleo::remove(t.job);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
        };
    }

    @test
    @should_fail
    fn test_remove_reply_middle_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        let f5: Final = kalux_reviews_v1.aleo::remove_reply(t.job);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
        };
    }

    // The owner signs; a second program, kalux_party_reviews, is in the middle.
    @test
    @should_fail
    fn test_remove_party_middle_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        let f5: Final = kalux_party_reviews.aleo::remove(t.job);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
        };
    }

    @test
    @should_fail
    fn test_reply_removal_party_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        let f5: Final = kalux_party_reviews.aleo::remove_reply(t.job);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
        };
    }

    // The same inputs as a call that works, through a program in the middle.
    @test
    @should_fail
    fn test_offer_relayed_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_relay_reviews.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        return final {
            f0.run(); f1.run();
        };
    }

    @test
    @should_fail
    fn test_accept_relayed_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_relay_reviews.aleo::accept(o, 11field, std::ctx::signer(), VU);
        return final {
            f0.run(); f1.run(); f2.run();
        };
    }

    @test
    @should_fail
    fn test_review_relayed_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_relay_reviews.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
        };
    }

    @test
    @should_fail
    fn test_revise_relayed_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let (w2, f4): (kalux_reviews_v1.aleo::Authored, Final) = kalux_relay_reviews.aleo::revise(w, 2u8, 1u8, kalux_reviews_v1.aleo::Text { length: 20u16, words: [8field; 32] });
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
        };
    }

    @test
    @should_fail
    fn test_withdraw_relayed_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_relay_reviews.aleo::withdraw(w);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
        };
    }

    @test
    @should_fail
    fn test_reply_relayed_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_relay_reviews.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
        };
    }

    @noupgrade
    constructor() {}
}
