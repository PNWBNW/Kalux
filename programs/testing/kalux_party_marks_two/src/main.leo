// Test only, never deployed. A third account inside kalux_marks_v1's marker pass
// (run_tests.py): a second marker that is not the admin, beside kalux_party_marks, so that one
// marker's marks can be tried against another's. Names it registers and marks it makes belong to
// kalux_party_marks_two.aleo.
import kalux_names_v1.aleo;
import kalux_marks_v1.aleo;

program kalux_party_marks_two.aleo {
    fn register(name: field, public kind: u8, public field_of_work: u8) -> Final {
        let f: Final = kalux_names_v1.aleo::register(name, kind, field_of_work);
        return final { f.run(); };
    }

    fn mark(
        public key: field,
        public account: address,
        public checks: u8,
        public domain_len: u16,
        public domain: [field; 9],
        public evidence: field,
        public days: u16,
    ) -> Final {
        let f: Final = kalux_marks_v1.aleo::mark(key, account, checks, domain_len, domain, evidence, days);
        return final { f.run(); };
    }

    fn unmark(public key: field) -> Final {
        let f: Final = kalux_marks_v1.aleo::unmark(key);
        return final { f.run(); };
    }

    @noupgrade
    constructor() {}
}
