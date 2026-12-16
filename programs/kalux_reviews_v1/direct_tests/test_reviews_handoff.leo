// Tests for kalux_reviews_v1 called directly, part 5 of 5: the hand-off's cases that need no slip
// (docs/architecture/HANDOFF.md, part 13). Run in the direct-call pass with the rest of
// direct_tests/ (see test_kalux_reviews_v1_direct.leo for the pass and for who is who): the test
// program (std::ctx::addr()) is the business, the signer is the acceptor. Each test that must fail
// stands beside a twin that passes and differs only in the faulty input, named in its comment.
// `extend` and `accept_extended` are in extension_tests/: here the business is a program, so no
// test can spend its OfferCopy.
import kalux_names_v1.aleo;
import kalux_reviews_v1.aleo;
import kalux_party_reviews.aleo;

const ANA: address = aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e;
const NOBODY: address = aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc;
// 14 days of blocks: a deadline the test ledger's height (below 100) is always before.
const AB: u32 = 403200u32;
// 28 days: a second deadline, later than AB.
const AB2: u32 = 806400u32;
// A height the test ledger is always before, and before every deadline here.
const VU: u32 = 1000u32;
// A terms hash: any nonzero field below 2^248 (part 4 hashes real terms; the program sees a field).
const TERMS: field = 120865623717656327820523058817543481527400023203589551368693387221558421659field;

program test_reviews_handoff.aleo {

    // An acceptance mints the ticket, JobAccepted and Accepted, each with the offer's values. The
    // hand-off value is in both hand-off records and is not the job id, the offer id or 0. Nothing
    // public is written: no review, no partner.
    @test
    fn test_handoff_records() -> Final {
        let me: address = std::ctx::addr();
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, TERMS, 1u16, 0field);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, ANA, VU);
        assert_eq(o.kind, 1u8); assert_eq(o.terms, TERMS); assert_eq(o.partner, 1u16); assert_eq(o.ext, 0field);
        assert_eq(c.kind, 1u8); assert_eq(c.terms, TERMS); assert_eq(c.partner, 1u16); assert_eq(c.ext, 0field);
        assert_eq(c.offer_id, o.offer_id);
        assert_eq(t.owner, std::ctx::signer());
        assert_eq(t.accept_by, AB);
        assert_eq(a.owner, me);
        assert_eq(a.offer_id, o.offer_id);
        assert_eq(a.job, t.job);
        assert_eq(a.onward, ANA);
        assert_eq(a.kind, 1u8); assert_eq(a.terms, TERMS); assert_eq(a.partner, 1u16); assert_eq(a.ext, 0field);
        assert_eq(a.accept_by, AB);
        assert_eq(h.owner, ANA);
        assert_eq(h.business, me);
        assert_eq(h.offer_id, o.offer_id);
        assert_eq(h.kind, 1u8); assert_eq(h.terms, TERMS); assert_eq(h.partner, 1u16); assert_eq(h.ext, 0field);
        assert_eq(h.accept_by, AB);
        assert_eq(h.handoff, a.handoff);
        assert_neq(a.handoff, a.job);
        assert_neq(a.handoff, o.offer_id);
        assert_neq(a.handoff, 0field);
        let job: field = t.job;
        return final {
            f1.run(); f2.run();
            assert(!kalux_reviews_v1.aleo::reviews.contains(job));
            assert(!kalux_reviews_v1.aleo::partners.contains(1u16));
        };
    }

    // The onward account may be the acceptor's own (the default). Twin of the two onward refusals.
    @test
    fn test_onward_self() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, TERMS, 1u16, 0field);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        assert_eq(h.owner, std::ctx::signer());
        assert_eq(a.onward, std::ctx::signer());
        return final { f1.run(); f2.run(); };
    }

    // Twin: test_onward_self, onward the zero address.
    @test
    @should_fail
    fn test_onward_zero_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, TERMS, 1u16, 0field);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, NOBODY, VU);
        return final { f1.run(); f2.run(); };
    }

    // Twin: test_onward_self, onward the business (the test program).
    @test
    @should_fail
    fn test_onward_business_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, TERMS, 1u16, 0field);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::addr(), VU);
        return final { f1.run(); f2.run(); };
    }

    // An offer with partner 0 (no hand-off) still gives all three records on acceptance, so the
    // chain shows no difference between an offer with a partner and one without.
    @test
    fn test_partner_zero_three() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 3u8, TERMS, 0u16, 0field);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, ANA, VU);
        assert_eq(a.partner, 0u16);
        assert_eq(h.partner, 0u16);
        assert_eq(h.owner, ANA);
        assert_eq(h.handoff, a.handoff);
        assert_eq(a.kind, 3u8);
        return final { f1.run(); f2.run(); };
    }

    // `offer` does not read the partner list: an id on no list is taken, and nothing is written.
    @test
    fn test_partner_unlisted() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 65535u16, 0field);
        assert_eq(o.partner, 65535u16);
        return final {
            f1.run();
            assert(!kalux_reviews_v1.aleo::partners.contains(65535u16));
        };
    }

    // The control for the kind, terms and ext refusals: kind 1, terms 1, ext 0.
    @test
    fn test_kind_one() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 1field, 1u16, 0field);
        return final { f1.run(); };
    }

    // Twin: test_kind_one, kind 0.
    @test
    @should_fail
    fn test_kind_zero_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 0u8, 1field, 1u16, 0field);
        return final { f1.run(); };
    }

    // Twin: test_kind_one, terms 0.
    @test
    @should_fail
    fn test_terms_zero_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 0field, 1u16, 0field);
        return final { f1.run(); };
    }

    // Twin: test_kind_one, ext 1.
    @test
    @should_fail
    fn test_ext_one_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 1field, 1u16, 1field);
        return final { f1.run(); };
    }

    // Kinds 2 and 3, the other ends of the range.
    @test
    fn test_kind_three() -> Final {
        let (o2, c2, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, 1field, 1u16, 0field);
        let (o, c, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 2field, AB, [5field, 6field], 3u8, 1field, 1u16, 0field);
        assert_eq(o2.kind, 2u8);
        assert_eq(o.kind, 3u8);
        return final { f1.run(); f2.run(); };
    }

    // Twin: test_kind_three's second offer, kind 4.
    @test
    @should_fail
    fn test_kind_four_fails() -> Final {
        let (o2, c2, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, 1field, 1u16, 0field);
        let (o, c, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 2field, AB, [5field, 6field], 4u8, 1field, 1u16, 0field);
        return final { f1.run(); f2.run(); };
    }

    // A JobOffer is spent once: the control accepts it once.
    @test
    fn test_accept_once() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, TERMS, 1u16, 0field);
        let (t1, a1, h1, g1): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, ANA, VU);
        return final { f1.run(); g1.run(); };
    }

    // Twin: test_accept_once, the same JobOffer accepted a second time; the network refuses the
    // second spend.
    @test
    @should_fail
    fn test_accept_twice_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, TERMS, 1u16, 0field);
        let (t1, a1, h1, g1): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, ANA, VU);
        let (t2, a2, h2, g2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 12field, ANA, VU);
        return final { f1.run(); g1.run(); g2.run(); };
    }

    // The same offer sent twice has one offer id; the same salt then gives the same job id and
    // hand-off value, and another salt gives others.
    @test
    fn test_sent_twice_one_id() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o3, c3, f3): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (t1, a1, h1, g1): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o1, 11field, ANA, VU);
        let (t2, a2, h2, g2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o2, 11field, ANA, VU);
        let (t3, a3, h3, g3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o3, 12field, ANA, VU);
        assert_eq(o1.offer_id, o2.offer_id);
        assert_eq(a1.job, a2.job);
        assert_eq(a1.handoff, a2.handoff);
        assert_eq(h1.handoff, h2.handoff);
        assert_neq(a3.job, a1.job);
        assert_neq(a3.handoff, a1.handoff);
        return final { f1.run(); f2.run(); f3.run(); g1.run(); g2.run(); g3.run(); };
    }

    // The same nonce to the same account with anything else changed is another offer id: other
    // terms, another kind, another partner, another `about`. Another deadline alone is not.
    @test
    fn test_offer_id_binds_all() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, 12345field, 1u16, 0field);
        let (o3, c3, f3): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, TERMS, 1u16, 0field);
        let (o4, c4, f4): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 2u16, 0field);
        let (o5, c5, f5): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 7field], 2u8, TERMS, 1u16, 0field);
        let (o6, c6, f6): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB2, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        assert_neq(o2.offer_id, o1.offer_id);
        assert_neq(o3.offer_id, o1.offer_id);
        assert_neq(o4.offer_id, o1.offer_id);
        assert_neq(o5.offer_id, o1.offer_id);
        assert_eq(o6.offer_id, o1.offer_id);
        assert_eq(c6.offer_id, c1.offer_id);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); };
    }

    // The same offer sent again with another deadline is two copies with one offer id, each
    // accepted alone to its own deadline: the first at AB, the second at AB2.
    @test
    fn test_two_copies_own_deadline() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB2, [5field, 6field], 1u8, TERMS, 1u16, 0field);
        let (t1, a1, h1, g1): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o1, 11field, ANA, AB);
        let (t2, a2, h2, g2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o2, 12field, ANA, AB2);
        assert_eq(o1.offer_id, o2.offer_id);
        assert_eq(t1.accept_by, AB);
        assert_eq(t2.accept_by, AB2);
        assert_eq(h2.accept_by, AB2);
        return final { f1.run(); f2.run(); g1.run(); g2.run(); };
    }

    // Twin: test_two_copies_own_deadline, the first copy named to the second copy's deadline.
    @test
    @should_fail
    fn test_copy_past_own_fails() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB2, [5field, 6field], 1u8, TERMS, 1u16, 0field);
        let (t1, a1, h1, g1): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o1, 11field, ANA, AB2);
        let (t2, a2, h2, g2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o2, 12field, ANA, AB2);
        return final { f1.run(); f2.run(); g1.run(); g2.run(); };
    }

    // A second business account (kalux_party_reviews) makes an offer: the hand-off records name it.
    @test
    fn test_party_offer_handoff() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_party_reviews.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 3u8, TERMS, 2u16, 0field);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::addr(), VU);
        assert_eq(a.owner, kalux_party_reviews.aleo);
        assert_eq(h.business, kalux_party_reviews.aleo);
        assert_eq(h.owner, std::ctx::addr());
        assert_eq(h.partner, 2u16);
        return final { f1.run(); f2.run(); };
    }

    @noupgrade
    constructor() {}
}
