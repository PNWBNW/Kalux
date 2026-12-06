// Test only, never deployed. A second account inside kalux_reviews_v1's tests: names it registers,
// offers it makes and replies it gives belong to kalux_party_reviews.aleo, not to the test program
// (programs/README.md, "Tests"). As deployed, kalux_reviews_v1 refuses every call it passes on (it
// is a program in the middle). In the direct-call pass, run_tests.py lets it call as well, so it
// stands in for a second account that signs for itself, as the test programs stand in for the
// first.
import kalux_names_v1.aleo;
import kalux_reviews_v1.aleo;

program kalux_party_reviews.aleo {
    fn register(name: field, public kind: u8, public field_of_work: u8) -> Final {
        let f: Final = kalux_names_v1.aleo::register(name, kind, field_of_work);
        return final { f.run(); };
    }

    fn release() -> Final {
        let f: Final = kalux_names_v1.aleo::release();
        return final { f.run(); };
    }

    fn offer(to: address, nonce: field, accept_by: u32, about: [field; 2]) -> (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) {
        let (o, c, f): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(to, nonce, accept_by, about);
        return (o, c, final { f.run(); });
    }

    fn accept(offer: kalux_reviews_v1.aleo::JobOffer, salt: field, public valid_until: u32) -> (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, Final) {
        let (t, a, f): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, Final) = kalux_reviews_v1.aleo::accept(offer, salt, valid_until);
        return (t, a, final { f.run(); });
    }

    fn review(ticket: kalux_reviews_v1.aleo::ReviewTicket, public stars: u8, public tags: u8, public text: kalux_reviews_v1.aleo::Text, public valid_until: u32) -> (kalux_reviews_v1.aleo::Authored, Final) {
        let (a, f): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::review(ticket, stars, tags, text, valid_until);
        return (a, final { f.run(); });
    }

    fn reply(public job: field, public text: kalux_reviews_v1.aleo::Text) -> Final {
        let f: Final = kalux_reviews_v1.aleo::reply(job, text);
        return final { f.run(); };
    }

    // Programs in the middle: the admin check must refuse these calls even when the admin signs.
    fn remove(public job: field) -> Final {
        let f: Final = kalux_reviews_v1.aleo::remove(job);
        return final { f.run(); };
    }

    fn remove_reply(public job: field) -> Final {
        let f: Final = kalux_reviews_v1.aleo::remove_reply(job);
        return final { f.run(); };
    }

    fn set_offer_fee(public fee: u64) -> Final {
        let f: Final = kalux_reviews_v1.aleo::set_offer_fee(fee);
        return final { f.run(); };
    }

    @noupgrade
    constructor() {}
}
