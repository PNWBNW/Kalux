// Test only, never deployed. A program in the middle for kalux_reviews_v1's tests: it passes its
// inputs on, so the tests can check that every function a person signs refuses a call that comes
// through a program, even with inputs the signer chose. Unlike kalux_party_reviews, run_tests.py
// never lets it stand in for an account, so it is refused in every pass (programs/README.md,
// "Tests").
import kalux_reviews_v1.aleo;

program kalux_relay_reviews.aleo {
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

    fn revise(authored: kalux_reviews_v1.aleo::Authored, public stars: u8, public tags: u8, public text: kalux_reviews_v1.aleo::Text) -> (kalux_reviews_v1.aleo::Authored, Final) {
        let (a, f): (kalux_reviews_v1.aleo::Authored, Final) = kalux_reviews_v1.aleo::revise(authored, stars, tags, text);
        return (a, final { f.run(); });
    }

    fn withdraw(authored: kalux_reviews_v1.aleo::Authored) -> Final {
        let f: Final = kalux_reviews_v1.aleo::withdraw(authored);
        return final { f.run(); };
    }

    fn reply(public job: field, public text: kalux_reviews_v1.aleo::Text) -> Final {
        let f: Final = kalux_reviews_v1.aleo::reply(job, text);
        return final { f.run(); };
    }

    @noupgrade
    constructor() {}
}
