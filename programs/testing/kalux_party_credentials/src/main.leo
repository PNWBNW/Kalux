// Test only, never deployed. A program in the middle for kalux_credentials_v1's tests: it can
// hold a name of its own (it registers as itself) and passes `issue` and `revoke` on, so its
// address is the caller and the account that signed is not. kalux_credentials_v1 must refuse it
// in every pass (programs/README.md, kalux_credentials_v1, "Tests"). run_tests.py never lets it
// stand in for a signer.
import kalux_names_v1.aleo;
import kalux_credentials_v1.aleo;

program kalux_party_credentials.aleo {
    fn register(name: field, public kind: u8, public field_of_work: u8) -> Final {
        let f: Final = kalux_names_v1.aleo::register(name, kind, field_of_work);
        return final { f.run(); };
    }

    fn issue(public id: field) -> Final {
        let f: Final = kalux_credentials_v1.aleo::issue(id);
        return final { f.run(); };
    }

    fn revoke(public id: field, public why: u8) -> Final {
        let f: Final = kalux_credentials_v1.aleo::revoke(id, why);
        return final { f.run(); };
    }

    @noupgrade
    constructor() {}
}
