// Test only, never deployed. A second account inside kalux_opportunities_v1's tests: names it
// registers and opportunities it posts belong to kalux_party_opportunities.aleo, not to the test
// program (programs/README.md, "Tests"). As deployed, kalux_opportunities_v1 refuses its `post`
// and `update` (a program in the middle is not the signer), and its admin calls.
import kalux_names_v1.aleo;
import kalux_opportunities_v1.aleo;

program kalux_party_opportunities.aleo {
    fn register(name: field, public kind: u8, public field_of_work: u8) -> Final {
        let f: Final = kalux_names_v1.aleo::register(name, kind, field_of_work);
        return final { f.run(); };
    }

    fn post(
        public id: field,
        public business: field,
        public field_of_work: u8,
        public facts: kalux_opportunities_v1.aleo::Facts,
        public response_key: [field; 2],
        public response_kem: kalux_opportunities_v1.aleo::ResponseKem,
        public days: u8,
        public body: kalux_opportunities_v1.aleo::Body,
        public valid_until: u32,
    ) -> Final {
        let f: Final = kalux_opportunities_v1.aleo::post(id, business, field_of_work, facts, response_key, response_kem, days, body, valid_until);
        return final { f.run(); };
    }

    fn update(
        public id: field,
        public facts: kalux_opportunities_v1.aleo::Facts,
        public response_key: [field; 2],
        public response_kem: kalux_opportunities_v1.aleo::ResponseKem,
        public days: u8,
        public body: kalux_opportunities_v1.aleo::Body,
        public valid_until: u32,
    ) -> Final {
        let f: Final = kalux_opportunities_v1.aleo::update(id, facts, response_key, response_kem, days, body, valid_until);
        return final { f.run(); };
    }

    // Programs in the middle: the admin check must refuse these calls even when the admin signs.
    fn remove(public poster: address, public id: field) -> Final {
        let f: Final = kalux_opportunities_v1.aleo::remove(poster, id);
        return final { f.run(); };
    }

    fn set_open_cap(public cap: u64) -> Final {
        let f: Final = kalux_opportunities_v1.aleo::set_open_cap(cap);
        return final { f.run(); };
    }

    fn set_opportunity_fee(public fee: u64) -> Final {
        let f: Final = kalux_opportunities_v1.aleo::set_opportunity_fee(fee);
        return final { f.run(); };
    }

    @noupgrade
    constructor() {}
}
