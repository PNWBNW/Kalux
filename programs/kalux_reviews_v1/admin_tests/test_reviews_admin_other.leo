// Tests for kalux_reviews_v1's admin functions, part 2 of 3: signed by an account that is not the owner. programs/run_tests.py makes a
// throwaway account for each run and writes its private key in place of OTHER_SIGNER_PRIVATE_KEY
// in a temporary copy of this file; no key is kept in the repository. run_tests.py runs admin_tests/ against
// a copy in which the admin check reads the signer (`std::ctx::signer()`) in place of the caller
// when the caller is one of that folder's test programs (run_tests.py, ADMIN_LINE_MARKER), so the
// development account, the program's owner, passes it from a test program, and in which
// the direct-call check also lets this folder's test programs and kalux_party_reviews call, as in
// direct_tests/ (see test_kalux_reviews_v1_direct.leo for who is who). Nothing else changes.
// That the admin functions refuse a call through a program, even when the owner signs, is
// tested where the check reads the caller, as committed: for `remove` and `remove_reply` in
// direct_tests/test_kalux_reviews_v1_state.leo (a review and a reply exist there, so only the
// admin check can refuse), for `set_offer_fee` and `add_partner` as deployed, in
// tests/test_kalux_reviews_v1_check.leo, and for `add_partner` and `retire_partner` in this pass,
// in test_reviews_partners.leo (through kalux_party_reviews, with the id active).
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

program test_reviews_admin_other.aleo {

    // The control: the same flow as this signer, which is not the program's owner.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    fn test_control() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_reviews_v1.aleo::replies.get(job).status, 1u8);
        };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_remove_other_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        let f5: Final = kalux_reviews_v1.aleo::remove(t.job);
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
        };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_remove_reply_other_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        let (t, a, ah, f2): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(o, 11field, std::ctx::signer(), VU);
        let (w, f3): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(t, 4u8, 5u8, kalux_reviews_v1.aleo::Text { length: 10u16, words: [7field; 32] }, VU);
        let f4: Final = kalux_reviews_v1.aleo::reply(t.job, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        let f5: Final = kalux_reviews_v1.aleo::remove_reply(t.job);
        let job: field = t.job;
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
        };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_set_offer_fee_other_fails() -> Final {
        let g0: Final = kalux_reviews_v1.aleo::set_offer_fee(0u64);
        return final {
            g0.run();
        };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_add_partner_other_fails() -> Final {
        let g0: Final = kalux_reviews_v1.aleo::add_partner(1u16);
        return final {
            g0.run();
        };
    }

    // No id can be added by this signer, so this shows only that the call does not go through. That
    // `retire_partner` refuses this signer by its admin check alone, with the id active, is shown in
    // the retire pass (../admin_retire_tests/test_reviews_retire_other.leo).
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_retire_partner_other_fails() -> Final {
        let g0: Final = kalux_reviews_v1.aleo::retire_partner(1u16);
        return final {
            g0.run();
        };
    }

    @noupgrade
    constructor() {}
}
