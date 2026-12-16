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

    fn offer(to: address, nonce: field, accept_by: u32, about: [field; 2], kind: u8, terms: field, partner: u16, ext: field) -> (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) {
        let (o, c, f): (kalux_reviews_v1.aleo::JobOffer, kalux_reviews_v1.aleo::OfferCopy, Final) = kalux_reviews_v1.aleo::offer(to, nonce, accept_by, about, kind, terms, partner, ext);
        return (o, c, final { f.run(); });
    }

    fn extend(copy: kalux_reviews_v1.aleo::OfferCopy, accept_by: u32) -> (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) {
        let (x, c): (kalux_reviews_v1.aleo::Extension, kalux_reviews_v1.aleo::OfferCopy) = kalux_reviews_v1.aleo::extend(copy, accept_by);
        return (x, c);
    }

    fn accept(offer: kalux_reviews_v1.aleo::JobOffer, salt: field, onward: address, public valid_until: u32) -> (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) {
        let (t, a, h, f): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept(offer, salt, onward, valid_until);
        return (t, a, h, final { f.run(); });
    }

    fn accept_extended(offer: kalux_reviews_v1.aleo::JobOffer, slip: kalux_reviews_v1.aleo::Extension, salt: field, onward: address, public valid_until: u32) -> (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) {
        let (t, a, h, f): (kalux_reviews_v1.aleo::ReviewTicket, kalux_reviews_v1.aleo::JobAccepted, kalux_reviews_v1.aleo::Accepted, Final) = kalux_reviews_v1.aleo::accept_extended(offer, slip, salt, onward, valid_until);
        return (t, a, h, final { f.run(); });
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

    fn add_partner(public id: u16) -> Final {
        let f: Final = kalux_reviews_v1.aleo::add_partner(id);
        return final { f.run(); };
    }

    fn retire_partner(public id: u16) -> Final {
        let f: Final = kalux_reviews_v1.aleo::retire_partner(id);
        return final { f.run(); };
    }

    @noupgrade
    constructor() {}
}
