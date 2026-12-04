// Test only, never deployed. A `leo test` runs every call in one test as one signer, and the
// test program is the caller of each program it calls. kalux_names_v1 gives a name to its
// caller, so this program is a second account inside a test: whatever it registers is owned by
// kalux_party_names.aleo, not by the test program.
import kalux_names_v1.aleo;

program kalux_party_names.aleo {
    fn register(public name: field, public kind: u8, public field_of_work: u8) -> Final {
        let f: Final = kalux_names_v1.aleo::register(name, kind, field_of_work);
        return final { f.run(); };
    }

    fn release() -> Final {
        let f: Final = kalux_names_v1.aleo::release();
        return final { f.run(); };
    }

    // A program in the middle: the admin check must refuse this call even when the admin signs.
    fn reserve(public name: field) -> Final {
        let f: Final = kalux_names_v1.aleo::reserve(name);
        return final { f.run(); };
    }

    @noupgrade
    constructor() {}
}
