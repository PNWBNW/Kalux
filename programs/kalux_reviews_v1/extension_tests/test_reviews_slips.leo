// Tests for kalux_reviews_v1's acceptances with a slip (`accept_extended`), run in the extension pass (programs/run_tests.py,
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

program test_reviews_slips.aleo {

    // An offer extended once and accepted with the slip, past its first deadline (VU2). The slip
    // and the new copy carry the later deadline, and so do the ticket, JobAccepted and Accepted.
    // The twin of the onward, valid_until and middle-program refusals below.
    @test
    fn test_extend_then_accept() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, AB2);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o, x, 11field, ANA, VU2);
        assert_eq(x.owner, std::ctx::signer());
        assert_eq(x.business, std::ctx::signer());
        assert_eq(x.offer_id, o.offer_id);
        assert_eq(x.accept_by, AB2);
        assert_eq(c2.owner, c.owner); assert_eq(c2.to, c.to); assert_eq(c2.offer_id, c.offer_id);
        assert_eq(c2.about[0u32], c.about[0u32]); assert_eq(c2.about[1u32], c.about[1u32]);
        assert_eq(c2.kind, c.kind); assert_eq(c2.terms, c.terms); assert_eq(c2.partner, c.partner); assert_eq(c2.ext, c.ext);
        assert_eq(c2.accept_by, AB2);
        assert_eq(t.accept_by, AB2); assert_eq(a.accept_by, AB2); assert_eq(h.accept_by, AB2);
        assert_eq(a.onward, ANA); assert_eq(h.owner, ANA); assert_eq(h.handoff, a.handoff);
        assert_eq(h.kind, 2u8); assert_eq(h.terms, TERMS); assert_eq(h.partner, 1u16); assert_eq(h.ext, 0field);
        return final { f1.run(); f2.run(); };
    }

    // Twin: test_extend_then_accept, onward the zero address.
    @test
    @should_fail
    fn test_ext_onward_zero_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, AB2);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o, x, 11field, NOBODY, VU2);
        return final { f1.run(); f2.run(); };
    }

    // Twin: test_extend_then_accept, onward the business (the signer here).
    @test
    @should_fail
    fn test_ext_onward_biz_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, AB2);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o, x, 11field, std::ctx::signer(), VU2);
        return final { f1.run(); f2.run(); };
    }

    // Twin: test_extend_then_accept, through a program in the middle.
    @test
    @should_fail
    fn test_ext_relay_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, AB2);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_relay_reviews.aleo::accept_extended(o, x, 11field, ANA, VU2);
        return final { f1.run(); f2.run(); };
    }

    // valid_until at the slip's deadline itself is taken.
    @test
    fn test_ext_until_at_slip() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, AB2);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o, x, 11field, ANA, AB2);
        return final { f1.run(); f2.run(); };
    }

    // Twin: test_ext_until_at_slip, valid_until one block past the slip.
    @test
    @should_fail
    fn test_ext_until_past_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, AB2);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o, x, 11field, ANA, AB2 + 1u32);
        return final { f1.run(); f2.run(); };
    }

    // Twin: test_ext_until_at_slip, valid_until 0: the chain is already past it.
    @test
    @should_fail
    fn test_ext_height_past_fails() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, AB2);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o, x, 11field, ANA, 0u32);
        return final { f1.run(); f2.run(); };
    }

    // Extended twice: the older slip is still taken, to its own deadline, while a newer one exists.
    @test
    fn test_old_slip_while_newer() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x1, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, AB2);
        let (x2, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c2, AB2 + 1u32);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o, x1, 11field, ANA, VU2);
        assert_eq(x2.accept_by, AB2 + 1u32);
        assert_eq(c3.accept_by, AB2 + 1u32);
        assert_eq(t.accept_by, AB2);
        return final { f1.run(); f2.run(); };
    }

    // `extend` reads no height: an offer whose deadline (0) has passed is extended, then accepted.
    @test
    fn test_extend_after_deadline() -> Final {
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, 0u32, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c2): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c, AB);
        let (t, a, h, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o, x, 11field, ANA, VU);
        assert_eq(t.accept_by, AB);
        return final { f1.run(); f2.run(); };
    }

    // The same offer sent twice: one offer id, and with the same salt the same job id and hand-off
    // value through either acceptance; another salt gives others.
    @test
    fn test_either_acceptance() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o3, c3, f3): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c4): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c2, AB2);
        let (t1, a1, h1, g1): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o1, 11field, ANA, VU);
        let (t2, a2, h2, g2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o2, x, 11field, ANA, VU);
        let (t3, a3, h3, g3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o3, 12field, ANA, VU);
        assert_eq(o1.offer_id, o2.offer_id);
        assert_eq(a1.job, a2.job); assert_eq(a1.handoff, a2.handoff); assert_eq(h1.handoff, h2.handoff);
        assert_neq(a3.job, a1.job); assert_neq(a3.handoff, a1.handoff);
        assert_neq(a1.handoff, a1.job); assert_neq(a1.handoff, o1.offer_id);
        return final { f1.run(); f2.run(); f3.run(); g1.run(); g2.run(); g3.run(); };
    }

    // Two offers with other nonces; the slip of the first is taken with the first.
    @test
    fn test_slip_own_offer() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 2field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x1, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, AB2);
        let (t, a, h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o1, x1, 11field, ANA, VU);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // Twin: test_slip_own_offer, the second offer's slip with the first: a slip for another offer.
    @test
    @should_fail
    fn test_slip_other_offer_fails() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 2field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x1, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c2, AB2);
        let (t, a, h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o1, x1, 11field, ANA, VU);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // The same offer sent twice (one offer id): a slip of one copy fits the other copy. The twin of
    // the four refusals of an offer that repeats the nonce with other words.
    @test
    fn test_slip_fits_other_copy() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x1, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, AB2);
        let (t, a, h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o2, x1, 11field, ANA, VU);
        assert_eq(t.accept_by, AB2);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // Twin: test_slip_fits_other_copy, the second offer repeats the nonce with other terms.
    @test
    @should_fail
    fn test_slip_other_terms_fails() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, 12345field, 1u16, 0field);
        let (x1, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, AB2);
        let (t, a, h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o2, x1, 11field, ANA, VU);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // Twin: test_slip_fits_other_copy, the second offer repeats the nonce with another kind.
    @test
    @should_fail
    fn test_slip_other_kind_fails() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, TERMS, 1u16, 0field);
        let (x1, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, AB2);
        let (t, a, h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o2, x1, 11field, ANA, VU);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // Twin: test_slip_fits_other_copy, the second offer repeats the nonce with another partner.
    @test
    @should_fail
    fn test_slip_other_partner_fails() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 2u16, 0field);
        let (x1, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, AB2);
        let (t, a, h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o2, x1, 11field, ANA, VU);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // Twin: test_slip_fits_other_copy, the second offer repeats the nonce with another `about`.
    @test
    @should_fail
    fn test_slip_other_about_fails() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 7field], 2u8, TERMS, 1u16, 0field);
        let (x1, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, AB2);
        let (t, a, h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o2, x1, 11field, ANA, VU);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // A copy of the offer whose deadline is one block before the slip's: the slip is taken with it.
    @test
    fn test_slip_one_later() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x1, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, AB2);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB2 - 1u32, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (t, a, h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o2, x1, 11field, ANA, VU);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // Twin: test_slip_one_later, the copy's deadline equal to the slip's.
    @test
    @should_fail
    fn test_slip_equal_fails() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x1, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, AB2);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB2, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (t, a, h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o2, x1, 11field, ANA, VU);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // Twin: test_slip_one_later, the copy's deadline later than the slip's.
    @test
    @should_fail
    fn test_slip_earlier_fails() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x1, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, AB2);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB2 + 1u32, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (t, a, h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o2, x1, 11field, ANA, VU);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // Two copies of one offer, at AB and AB2. A slip at AB3, later than both, is taken with the
    // first.
    @test
    fn test_late_slip_first_copy() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB2, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, AB3);
        let (t, a, h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o1, x, 11field, ANA, AB3);
        assert_eq(t.accept_by, AB3);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // The same, taken with the second.
    @test
    fn test_late_slip_second_copy() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB2, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, AB3);
        let (t, a, h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o2, x, 11field, ANA, AB3);
        assert_eq(t.accept_by, AB3);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // A slip at MID, between the two copies' deadlines, is taken with the copy at AB.
    @test
    fn test_mid_slip_first_copy() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB2, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, MID);
        let (t, a, h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o1, x, 11field, ANA, MID);
        assert_eq(t.accept_by, MID);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // Twin: test_mid_slip_first_copy, with the copy at AB2, which the slip is not later than.
    @test
    @should_fail
    fn test_mid_slip_second_fails() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB2, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, MID);
        let (t, a, h, f3): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o2, x, 11field, ANA, MID);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // Two copies, two slips: each copy is accepted with its own slip. The twin of the next two.
    @test
    fn test_two_slips_two_copies() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x1, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, AB2);
        let (x2, c4): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c3, AB3);
        let (t1, a1, h1, g1): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o1, x1, 11field, ANA, VU);
        let (t2, a2, h2, g2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o2, x2, 12field, ANA, VU);
        return final { f1.run(); f2.run(); g1.run(); g2.run(); };
    }

    // Twin: test_two_slips_two_copies, the first slip used for both: a slip is spent once.
    @test
    @should_fail
    fn test_slip_twice_fails() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x1, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, AB2);
        let (x2, c4): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c3, AB3);
        let (t1, a1, h1, g1): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o1, x1, 11field, ANA, VU);
        let (t2, a2, h2, g2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o2, x1, 12field, ANA, VU);
        return final { f1.run(); f2.run(); g1.run(); g2.run(); };
    }

    // Twin: test_two_slips_two_copies, the first JobOffer used for both: a JobOffer is spent once.
    @test
    @should_fail
    fn test_offer_twice_ext_fails() -> Final {
        let (o1, c1, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (o2, c2, f2): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 2u8, TERMS, 1u16, 0field);
        let (x1, c3): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c1, AB2);
        let (x2, c4): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(c3, AB3);
        let (t1, a1, h1, g1): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o1, x1, 11field, ANA, VU);
        let (t2, a2, h2, g2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(o1, x2, 12field, ANA, VU);
        return final { f1.run(); f2.run(); g1.run(); g2.run(); };
    }
    @noupgrade
    constructor() {}
}
