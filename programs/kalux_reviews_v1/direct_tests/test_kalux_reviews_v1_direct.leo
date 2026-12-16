// Tests for kalux_reviews_v1 called directly, part 1 of 5: what must work, with what the mappings hold read back at the end. run_tests.py runs direct_tests/ in a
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

program test_kalux_reviews_v1_direct.aleo {

    // An offer and its copy; accepting it gives the customer a ticket and the business a JobAccepted.
    // Both name the offer accepted and the job id, which is not the offer id. Nothing public is
    // written for either: no review, no count.
    @test
    fn test_offer_accept() -> Final {
        let me: address = std::ctx::addr();
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        assert_eq(o.owner, std::ctx::signer());
        assert_eq(o.business, me);
        assert_eq(o.offer_id, c.offer_id);
        assert_neq(c.offer_id, 0field);
        assert_eq(o.accept_by, AB);
        assert_eq(o.about[0u32], 5field);
        assert_eq(o.about[1u32], 6field);
        assert_eq(c.owner, me);
        assert_eq(c.to, std::ctx::signer());
        assert_eq(c.accept_by, AB);
        assert_eq(c.about[0u32], 5field);
        assert_eq(c.about[1u32], 6field);
        assert_eq(t.owner, std::ctx::signer());
        assert_eq(t.business, me);
        assert_eq(t.offer_id, c.offer_id);
        assert_neq(t.job, c.offer_id);
        assert_neq(t.job, 0field);
        assert_eq(t.accept_by, AB);
        assert_eq(a.owner, me);
        assert_eq(a.offer_id, c.offer_id);
        assert_eq(a.job, t.job);
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run();
            assert(!kalux_reviews_v1.aleo::reviews.contains(job));
            assert(!kalux_reviews_v1.aleo::business_count.contains(me));
        };
    }

    // A review stores every field and is the business's first.
    @test
    fn test_review_stored() -> Final {
        let me: address = std::ctx::addr();
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        assert_eq(w.owner, std::ctx::signer());
        assert_eq(w.job, t.job);
        assert_eq(w.revision, 0u8);
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
            let r: kalux_reviews_v1.aleo::Review = kalux_reviews_v1.aleo::reviews.get(job);
            let h: u32 = std::ctx::block_height();
            assert_eq(r.business, me);
            assert_eq(r.reviewed_at, h);
            assert_eq(r.updated_at, h);
            assert_eq(r.revision, 0u8);
            assert_eq(r.status, 1u8);
            assert_eq(r.stars, 4u8);
            assert_eq(r.tags, 5u8);
            assert_eq(kalux_reviews_v1.aleo::texts.get(job).length, 10u16);
            assert_eq(kalux_reviews_v1.aleo::texts.get(job).words[31u32], 7field);
            assert_eq(kalux_reviews_v1.aleo::business_count.get(me), 1u32);
            assert_eq(kalux_reviews_v1.aleo::business_at.get(kalux_reviews_v1.aleo::Slot { business: me, index: 0u32 }), job);
            assert(!kalux_reviews_v1.aleo::replies.contains(job));
        };
    }

    // A second job between the same two gives a second review, at index 1.
    @test
    fn test_second_job_second_review() -> Final {
        let me: address = std::ctx::addr();
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 2field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t1, a1, a1h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o1, 11field, std::ctx::signer(), VU);
        let (t2, a2, a2h, f4): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o2, 12field, std::ctx::signer(), VU);
        let (w1, f5): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t1, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let (w2, f6): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t2, 2u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        assert_neq(c1.offer_id, c2.offer_id);
        assert_neq(t1.job, t2.job);
        let j1: field = t1.job;
        let j2: field = t2.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run();
            assert_eq(kalux_reviews_v1.aleo::business_count.get(me), 2u32);
            assert_eq(kalux_reviews_v1.aleo::business_at.get(kalux_reviews_v1.aleo::Slot { business: me, index: 0u32 }), j1);
            assert_eq(kalux_reviews_v1.aleo::business_at.get(kalux_reviews_v1.aleo::Slot { business: me, index: 1u32 }), j2);
            assert_eq(kalux_reviews_v1.aleo::reviews.get(j2).stars, 2u8);
        };
    }

    // The same nonce sent to two customers gives two offer ids. Only the signer can accept here (the
    // other's offer is ANA's to spend); test_kalux_reviews_v1_signer.leo has another customer accepting.
    @test
    fn test_same_nonce_two_customers() -> Final {
        let me: address = std::ctx::addr();
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(ANA, 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        assert_neq(c1.offer_id, c2.offer_id);
        assert_eq(o2.owner, ANA);
        let (t1, a1, a1h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o1, 11field, std::ctx::signer(), VU);
        let (w1, f4): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t1, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let j1: field = t1.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_reviews_v1.aleo::business_at.get(kalux_reviews_v1.aleo::Slot { business: me, index: 0u32 }), j1);
            assert_eq(kalux_reviews_v1.aleo::business_count.get(me), 1u32);
        };
    }

    // Two businesses with the same nonce to the same customer: two offer ids, and with the same
    // salt at both acceptances still two job ids; each business its own index.
    @test
    fn test_two_businesses_same_nonce() -> Final {
        let me: address = std::ctx::addr();
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_party_reviews.aleo::register(RIVAL, 1u8, 7u8);
        let (o1, c1, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_party_reviews.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (o2, c2, f3): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        assert_neq(c1.offer_id, c2.offer_id);
        assert_eq(o1.business, kalux_party_reviews.aleo);
        let (t1, a1, a1h, f4): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o1, 11field, std::ctx::signer(), VU);
        let (t2, a2, a2h, f5): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o2, 11field, std::ctx::signer(), VU);
        assert_neq(t1.job, t2.job);
        let (w1, f6): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t1, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let (w2, f7): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t2, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let j1: field = t1.job;
        let j2: field = t2.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); f7.run();
            assert_eq(kalux_reviews_v1.aleo::business_count.get(kalux_party_reviews.aleo), 1u32);
            assert_eq(kalux_reviews_v1.aleo::business_count.get(me), 1u32);
            assert_eq(kalux_reviews_v1.aleo::business_at.get(kalux_reviews_v1.aleo::Slot { business: kalux_party_reviews.aleo, index: 0u32 }), j1);
            assert_eq(kalux_reviews_v1.aleo::business_at.get(kalux_reviews_v1.aleo::Slot { business: me, index: 0u32 }), j2);
            assert_eq(kalux_reviews_v1.aleo::reviews.get(j1).business, kalux_party_reviews.aleo);
        };
    }

    // R-9: an account holding a business name can review another business. kalux_party_reviews is the
    // business; the test program, which holds the business name acme-bakery, makes the customer's calls.
    @test
    fn test_business_reviews_business() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_party_reviews.aleo::register(RIVAL, 1u8, 7u8);
        let (o, c, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_party_reviews.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f4): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_reviews_v1.aleo::reviews.get(job).business, kalux_party_reviews.aleo);
            assert_eq(kalux_reviews_v1.aleo::business_count.get(kalux_party_reviews.aleo), 1u32);
            assert(!kalux_reviews_v1.aleo::business_count.contains(std::ctx::addr()));
        };
    }

    // One revision changes the stars, tags and words, and counts as revision 1.
    @test
    fn test_revise_once() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let (w2, f4): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::revise(w, 2u8, 1u8, kalux_reviews_v1.aleo::Text { length: 20u16, words: [8field; 32] });
        assert_eq(w2.revision, 1u8);
        assert_eq(w2.owner, std::ctx::signer());
        assert_eq(w2.job, t.job);
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
            let r: kalux_reviews_v1.aleo::Review = kalux_reviews_v1.aleo::reviews.get(job);
            let h: u32 = std::ctx::block_height();
            assert_eq(r.revision, 1u8);
            assert_eq(r.status, 1u8);
            assert_eq(r.stars, 2u8);
            assert_eq(r.tags, 1u8);
            assert_eq(r.reviewed_at, h);
            assert_eq(r.updated_at, h);
            assert_eq(kalux_reviews_v1.aleo::texts.get(job).length, 20u16);
            assert_eq(kalux_reviews_v1.aleo::texts.get(job).words[0u32], 8field);
            assert_eq(kalux_reviews_v1.aleo::business_count.get(std::ctx::addr()), 1u32);
        };
    }

    // Withdrawing clears the words, stars and tags, and hides and clears the reply.
    // The index keeps the job, so a reader counts it as left out.
    @test
    fn test_withdraw_clears() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        let f5: Final = kalux_reviews_v1.aleo::withdraw(w);
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            let r: kalux_reviews_v1.aleo::Review = kalux_reviews_v1.aleo::reviews.get(job);
            assert_eq(r.status, 2u8);
            assert_eq(r.stars, 0u8);
            assert_eq(r.tags, 0u8);
            assert_eq(r.revision, 0u8);
            assert_eq(kalux_reviews_v1.aleo::texts.get(job).length, 0u16);
            assert_eq(kalux_reviews_v1.aleo::texts.get(job).words[0u32], 0field);
            assert_eq(kalux_reviews_v1.aleo::texts.get(job).words[31u32], 0field);
            let p: kalux_reviews_v1.aleo::Reply = kalux_reviews_v1.aleo::replies.get(job);
            assert_eq(p.status, 2u8);
            assert_eq(p.length, 0u16);
            assert_eq(p.words[0u32], 0field);
            assert_eq(p.words[31u32], 0field);
            assert_eq(kalux_reviews_v1.aleo::business_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_reviews_v1.aleo::business_at.get(kalux_reviews_v1.aleo::Slot { business: std::ctx::addr(), index: 0u32 }), job);
        };
    }

    // A revised review can be withdrawn with the newer Authored record.
    @test
    fn test_withdraw_after_revise() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let (w2, f4): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::revise(w, 2u8, 1u8, kalux_reviews_v1.aleo::Text { length: 20u16, words: [8field; 32] });
        let f5: Final = kalux_reviews_v1.aleo::withdraw(w2);
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_reviews_v1.aleo::reviews.get(job).status, 2u8);
            assert_eq(kalux_reviews_v1.aleo::reviews.get(job).revision, 1u8);
            assert(!kalux_reviews_v1.aleo::replies.contains(job));
        };
    }

    // The business replies to a shown review.
    @test
    fn test_reply() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
            let p: kalux_reviews_v1.aleo::Reply = kalux_reviews_v1.aleo::replies.get(job);
            assert_eq(p.revision, 0u8);
            assert_eq(p.replied_at, std::ctx::block_height());
            assert_eq(p.status, 1u8);
            assert_eq(p.length, 30u16);
            assert_eq(p.words[31u32], 9field);
            assert_eq(kalux_reviews_v1.aleo::reviews.get(job).status, 1u8);
        };
    }

    // One reply per revision: once to the review, once more after it is revised.
    @test
    fn test_reply_each_revision() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        let (w2, f5): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::revise(w, 2u8, 1u8, kalux_reviews_v1.aleo::Text { length: 20u16, words: [8field; 32] });
        let f6: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 40u16, words: [3field; 32] });
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run();
            let p: kalux_reviews_v1.aleo::Reply = kalux_reviews_v1.aleo::replies.get(job);
            assert_eq(p.revision, 1u8);
            assert_eq(p.status, 1u8);
            assert_eq(p.length, 40u16);
            assert_eq(p.words[0u32], 3field);
        };
    }

    // The smallest and largest: 1 star with no words (a rating alone) and a 1-byte reply; 5 stars,
    // every tag, 992 bytes of words and a 992-byte reply.
    @test
    fn test_sizes() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 2field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t1, a1, a1h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o1, 11field, std::ctx::signer(), VU);
        let (t2, a2, a2h, f4): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o2, 12field, std::ctx::signer(), VU);
        let (w1, f5): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t1, 1u8, 0u8, kalux_reviews_v1.aleo::Text { length: 0u16, words: [0field; 32] }, VU);
        let (w2, f6): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t2, 5u8, 255u8, kalux_reviews_v1.aleo::Text { length: 992u16, words: [7field; 32] }, VU);
        let f7: Final = kalux_reviews_v1.aleo::reply(t1.job, kalux_reviews_v1.aleo::Text { length: 1u16, words: [9field; 32] });
        let f8: Final = kalux_reviews_v1.aleo::reply(t2.job, kalux_reviews_v1.aleo::Text { length: 992u16, words: [9field; 32] });
        let j1: field = t1.job;
        let j2: field = t2.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); f7.run(); f8.run();
            assert_eq(kalux_reviews_v1.aleo::reviews.get(j1).stars, 1u8);
            assert_eq(kalux_reviews_v1.aleo::texts.get(j1).length, 0u16);
            assert_eq(kalux_reviews_v1.aleo::reviews.get(j2).stars, 5u8);
            assert_eq(kalux_reviews_v1.aleo::reviews.get(j2).tags, 255u8);
            assert_eq(kalux_reviews_v1.aleo::texts.get(j2).length, 992u16);
            assert_eq(kalux_reviews_v1.aleo::replies.get(j1).length, 1u16);
            assert_eq(kalux_reviews_v1.aleo::replies.get(j2).length, 992u16);
        };
    }

    // The latest deadline (so the review window ends at the largest u32) and a nonce of 31 bytes of
    // 0xff. The acceptance is good until the deadline itself and the review until the largest u32,
    // the end of its window.
    @test
    fn test_largest_deadline_and_nonce() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), FULL, MAX_AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, FULL, std::ctx::signer(), MAX_AB);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, 4294967295u32);
        assert_eq(t.accept_by, MAX_AB);
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
            assert_eq(kalux_reviews_v1.aleo::reviews.get(job).status, 1u8);
        };
    }

    // The same nonce sent twice to the same customer gives the same offer id twice. Each
    // acceptance has its own salt, so the two jobs have two ids and both reviews go in.
    @test
    fn test_same_nonce_same_customer() -> Final {
        let me: address = std::ctx::addr();
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        assert_eq(c1.offer_id, c2.offer_id);
        let (t1, a1, a1h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o1, 11field, std::ctx::signer(), VU);
        let (t2, a2, a2h, f4): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o2, 12field, std::ctx::signer(), VU);
        assert_eq(t1.offer_id, t2.offer_id);
        assert_neq(t1.job, t2.job);
        assert_eq(a1.job, t1.job);
        assert_eq(a2.job, t2.job);
        let (w1, f5): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t1, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let (w2, f6): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t2, 2u8, 0u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let j1: field = t1.job;
        let j2: field = t2.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run();
            assert_eq(kalux_reviews_v1.aleo::business_count.get(me), 2u32);
            assert_eq(kalux_reviews_v1.aleo::reviews.get(j1).stars, 4u8);
            assert_eq(kalux_reviews_v1.aleo::reviews.get(j2).stars, 2u8);
        };
    }

    // A later job whose offer repeats the nonce of a job already reviewed: a business cannot make
    // the new ticket useless that way. The second offer says the same but for another deadline,
    // which is not in the offer id, so the two share an offer id; it is made after the first
    // review, and its review goes in at index 1.
    @test
    fn test_later_job_same_nonce() -> Final {
        let me: address = std::ctx::addr();
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t1, a1, a1h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o1, 11field, std::ctx::signer(), VU);
        let (w1, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t1, 5u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let (o2, c2, f4): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, 806400u32, [5field, 6field], 1u8, 7field, 1u16, 0field);
        assert_eq(c1.offer_id, c2.offer_id);
        let (t2, a2, a2h, f5): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o2, 12field, std::ctx::signer(), VU);
        assert_neq(t2.job, t1.job);
        let (w2, f6): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t2, 1u8, 0u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let j1: field = t1.job;
        let j2: field = t2.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run();
            assert_eq(kalux_reviews_v1.aleo::business_count.get(me), 2u32);
            assert_eq(kalux_reviews_v1.aleo::business_at.get(kalux_reviews_v1.aleo::Slot { business: me, index: 1u32 }), j2);
            assert_eq(kalux_reviews_v1.aleo::reviews.get(j1).stars, 5u8);
            assert_eq(kalux_reviews_v1.aleo::reviews.get(j2).stars, 1u8);
        };
    }

    // A later job with the same nonce, after the first review was withdrawn: its review goes in too.
    @test
    fn test_later_job_after_withdrawal() -> Final {
        let me: address = std::ctx::addr();
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t1, a1, a1h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o1, 11field, std::ctx::signer(), VU);
        let (w1, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t1, 5u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::withdraw(w1);
        let (o2, c2, f5): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t2, a2, a2h, f6): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o2, 12field, std::ctx::signer(), VU);
        let (w2, f7): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t2, 1u8, 0u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let j1: field = t1.job;
        let j2: field = t2.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); f7.run();
            assert_eq(kalux_reviews_v1.aleo::reviews.get(j1).status, 2u8);
            assert_eq(kalux_reviews_v1.aleo::reviews.get(j2).status, 1u8);
            assert_eq(kalux_reviews_v1.aleo::business_count.get(me), 2u32);
        };
    }

    // The last block a call may land in: an acceptance good until the deadline itself, and a
    // review good until the last block of its window (the deadline plus 365 days of blocks).
    @test
    fn test_valid_until_at_the_bounds() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), AB);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, 10915200u32);
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
            assert_eq(kalux_reviews_v1.aleo::reviews.get(job).status, 1u8);
        };
    }

    // The program does not hold a deadline to a whole day (the app sends one): 403,201 is taken.
    // Nothing public shows it: an acceptance and a review name only the block they are good until.
    @test
    fn test_deadline_any_height() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, 403201u32, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        assert_eq(t.accept_by, 403201u32);
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
            assert_eq(kalux_reviews_v1.aleo::reviews.get(job).status, 1u8);
        };
    }

    // The program does not tie a text's length to its words: a rating alone (length 0) may carry
    // words, which the mapping keeps. A reader shows only the first `length` bytes.
    @test
    fn test_words_past_length_kept() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 0u16, words: [7field; 32] }, VU);
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
            assert_eq(kalux_reviews_v1.aleo::texts.get(job).length, 0u16);
            assert_eq(kalux_reviews_v1.aleo::texts.get(job).words[31u32], 7field);
        };
    }

    // The customer's account needs no name (the test program holds none here); the business
    // kalux_party_reviews replies to its review.
    @test
    fn test_customer_without_name() -> Final {
        let f0: Final = kalux_party_reviews.aleo::register(RIVAL, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_party_reviews.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_party_reviews.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_reviews_v1.aleo::replies.get(job).status, 1u8);
            assert_eq(kalux_reviews_v1.aleo::reviews.get(job).business, kalux_party_reviews.aleo);
        };
    }

    // The control for the kind check: a person's name elsewhere does not stop a review of a
    // business.
    @test
    fn test_kind_read_is_business() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let f3: Final = kalux_party_reviews.aleo::register(BEA, 2u8, 0u8);
        let (w, f4): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_reviews_v1.aleo::reviews.get(job).status, 1u8);
        };
    }

    @noupgrade
    constructor() {}
}
