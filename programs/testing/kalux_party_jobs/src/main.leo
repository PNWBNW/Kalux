// Test only, never deployed. A second account inside kalux_jobs_v1's tests: names it registers
// and postings it makes belong to kalux_party_jobs.aleo, not to the test program
// (programs/README.md, "Tests").
import kalux_names_v1.aleo;
import kalux_jobs_v1.aleo;

program kalux_party_jobs.aleo {
    fn register(name: field, public kind: u8, public field_of_work: u8) -> Final {
        let f: Final = kalux_names_v1.aleo::register(name, kind, field_of_work);
        return final { f.run(); };
    }

    fn post(
        public posting_id: field,
        public business: field,
        public facts: kalux_jobs_v1.aleo::Facts,
        public hiring_key: [field; 2],
        public hiring_kem: kalux_jobs_v1.aleo::HiringKem,
        public days: u8,
        public body: kalux_jobs_v1.aleo::Body,
        public valid_until: u32,
    ) -> Final {
        let f: Final = kalux_jobs_v1.aleo::post(posting_id, business, facts, hiring_key, hiring_kem, days, body, valid_until);
        return final { f.run(); };
    }

    // A program in the middle: the admin check must refuse this call even when the admin signs.
    fn set_posting_fee(public fee: u64) -> Final {
        let f: Final = kalux_jobs_v1.aleo::set_posting_fee(fee);
        return final { f.run(); };
    }

    @noupgrade
    constructor() {}
}
