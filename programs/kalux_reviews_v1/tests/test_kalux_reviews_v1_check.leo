// Tests for kalux_reviews_v1 as deployed: nothing in the program is changed. In `leo test` every
// call comes from a program, so every function of kalux_reviews_v1 refuses every call here, made
// from the test program and through a program in the middle. The control shows the test
// program's calls to kalux_names_v1 work.
//
// What each refusal proves. `offer`, `set_offer_fee` and `add_partner` need nothing on chain, so
// here only the caller check can refuse them: `offer` because the caller is not the signer,
// `set_offer_fee` and `add_partner` because the caller is not the owner (the development account,
// the owner in `leo test`, signs). `retire_partner` needs an id `add_partner` added, which as
// deployed no test can add, so its two tests show only that the calls do not go through. Its
// admin check alone refuses a program in the middle in admin_tests/test_reviews_partners.leo
// (test_retire_party_fails) and another signer in the retire pass
// (admin_retire_tests/test_reviews_retire_other.leo), each with the id active.
// `reply`, `remove` and `remove_reply` are called on a job with no review, because as deployed no
// review can be made (`offer` refuses every call), so they would be refused here whatever their
// caller checks did: these six tests show only that the calls do not go through. Their caller
// checks are proven in direct_tests/test_kalux_reviews_v1_state.leo, where a review and a reply
// exist: `reply` through kalux_relay_reviews, `remove` and `remove_reply` from a program in the
// middle while the owner signs. `accept`, `review`, `revise` and `withdraw` spend records that
// only `offer` makes, so as deployed they cannot be reached at all; direct_tests/ refuses them
// through a program in the middle. So do `extend` and `accept_extended`, which spend records too;
// extension_tests/ refuses them through a program in the middle.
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

program test_kalux_reviews_v1_check.aleo {

    // The control: the same setup works.
    @test
    fn test_control() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_party_reviews.aleo::register(RIVAL, 1u8, 7u8);
        return final {
            f0.run(); f1.run();
            assert_eq(kalux_names_v1.aleo::account_kind.get(kalux_party_reviews.aleo), 1u8);
        };
    }

    @test
    @should_fail
    fn test_offer_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        return final {
            f0.run(); f1.run();
        };
    }

    @test
    @should_fail
    fn test_offer_party_fails() -> Final {
        let f0: Final = kalux_party_reviews.aleo::register(RIVAL, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_party_reviews.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        return final {
            f0.run(); f1.run();
        };
    }

    @test
    @should_fail
    fn test_offer_relay_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let (o, c, f1): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_relay_reviews.aleo::offer(std::ctx::signer(), 1field, AB, [5field, 6field], 1u8, 7field, 1u16, 0field);
        return final {
            f0.run(); f1.run();
        };
    }

    @test
    @should_fail
    fn test_reply_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_reviews_v1.aleo::reply(1field, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        return final {
            f0.run(); f1.run();
        };
    }

    @test
    @should_fail
    fn test_reply_party_fails() -> Final {
        let f0: Final = kalux_party_reviews.aleo::register(RIVAL, 1u8, 7u8);
        let f1: Final = kalux_party_reviews.aleo::reply(1field, kalux_reviews_v1.aleo::Text { length: 30u16, words: [9field; 32] });
        return final {
            f0.run(); f1.run();
        };
    }

    @test
    @should_fail
    fn test_remove_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_reviews_v1.aleo::remove(1field);
        return final {
            f0.run(); f1.run();
        };
    }

    // Through a program in the middle, even when the owner signs.
    @test
    @should_fail
    fn test_remove_party_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_party_reviews.aleo::remove(1field);
        return final {
            f0.run(); f1.run();
        };
    }

    @test
    @should_fail
    fn test_remove_reply_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_reviews_v1.aleo::remove_reply(1field);
        return final {
            f0.run(); f1.run();
        };
    }

    // Through a program in the middle, even when the owner signs.
    @test
    @should_fail
    fn test_remove_reply_party_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_party_reviews.aleo::remove_reply(1field);
        return final {
            f0.run(); f1.run();
        };
    }

    @test
    @should_fail
    fn test_set_offer_fee_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_reviews_v1.aleo::set_offer_fee(0u64);
        return final {
            f0.run(); f1.run();
        };
    }

    // Through a program in the middle, even when the owner signs.
    @test
    @should_fail
    fn test_set_offer_fee_party_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_party_reviews.aleo::set_offer_fee(0u64);
        return final {
            f0.run(); f1.run();
        };
    }

    @test
    @should_fail
    fn test_add_partner_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_reviews_v1.aleo::add_partner(1u16);
        return final {
            f0.run(); f1.run();
        };
    }

    // Through a program in the middle, even when the owner signs.
    @test
    @should_fail
    fn test_add_partner_party_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_party_reviews.aleo::add_partner(1u16);
        return final {
            f0.run(); f1.run();
        };
    }

    @test
    @should_fail
    fn test_retire_partner_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_reviews_v1.aleo::retire_partner(1u16);
        return final {
            f0.run(); f1.run();
        };
    }

    // Through a program in the middle, even when the owner signs.
    @test
    @should_fail
    fn test_retire_partner_party_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_party_reviews.aleo::retire_partner(1u16);
        return final {
            f0.run(); f1.run();
        };
    }

    @noupgrade
    constructor() {}
}
