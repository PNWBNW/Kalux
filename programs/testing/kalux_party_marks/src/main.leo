// Test only, never deployed. A second account inside kalux_marks_v1's tests: names it registers,
// marks it makes as a marker and marks it accepts or drops as a holder belong to
// kalux_party_marks.aleo, not to the test program (programs/README.md, "Tests").
//
// As deployed, every call it makes to `mark`, `unmark`, `accept_mark`, `add_marker` and
// `retire_marker` must be refused: it is a program in the middle. Only in kalux_marks_v1's marker
// pass (run_tests.py) does the copy let it act as a marker or holder account.
import kalux_names_v1.aleo;
import kalux_marks_v1.aleo;

program kalux_party_marks.aleo {
    fn register(name: field, public kind: u8, public field_of_work: u8) -> Final {
        let f: Final = kalux_names_v1.aleo::register(name, kind, field_of_work);
        return final { f.run(); };
    }

    fn release() -> Final {
        let f: Final = kalux_names_v1.aleo::release();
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

    fn accept_mark(
        public checks: u8,
        public domain_len: u16,
        public domain: [field; 9],
        public evidence: field,
    ) -> Final {
        let f: Final = kalux_marks_v1.aleo::accept_mark(checks, domain_len, domain, evidence);
        return final { f.run(); };
    }

    fn drop_mark() -> Final {
        let f: Final = kalux_marks_v1.aleo::drop_mark();
        return final { f.run(); };
    }

    // A program in the middle: the admin check must refuse these even when the admin signs.
    fn add_marker(public marker: address) -> Final {
        let f: Final = kalux_marks_v1.aleo::add_marker(marker);
        return final { f.run(); };
    }

    fn retire_marker(public marker: address, public void_from: u32) -> Final {
        let f: Final = kalux_marks_v1.aleo::retire_marker(marker, void_from);
        return final { f.run(); };
    }

    @noupgrade
    constructor() {}
}
