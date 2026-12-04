// Test only, never deployed. A second account inside kalux_listings_v1's tests: names it registers
// and listings it publishes belong to kalux_party_listings.aleo, not to the test program
// (programs/README.md, "Tests").
import kalux_names_v1.aleo;
import kalux_listings_v1.aleo;

program kalux_party_listings.aleo {
    fn register(name: field, public kind: u8, public field_of_work: u8) -> Final {
        let f: Final = kalux_names_v1.aleo::register(name, kind, field_of_work);
        return final { f.run(); };
    }

    fn publish(
        public listing_id: field,
        public business: field,
        public taking_clients: bool,
        public body: kalux_listings_v1.aleo::Body,
    ) -> Final {
        let f: Final = kalux_listings_v1.aleo::publish(listing_id, business, taking_clients, body);
        return final { f.run(); };
    }

    // A program in the middle: the admin check must refuse this call even when the admin signs.
    fn set_listing_fee(public fee: u64) -> Final {
        let f: Final = kalux_listings_v1.aleo::set_listing_fee(fee);
        return final { f.run(); };
    }

    @noupgrade
    constructor() {}
}
