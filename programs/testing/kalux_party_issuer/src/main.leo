// Test only, never deployed. A second issuing account for kalux_credentials_v1's tests: names it
// registers and credentials it issues belong to kalux_party_issuer.aleo. As deployed it is a
// program in the middle and is refused like any other. In the pass of direct_tests/,
// run_tests.py lets it stand in for a second signing account, beside the test programs, so two
// issuers can be tested in one transaction (programs/README.md, kalux_credentials_v1, "Tests").
import kalux_names_v1.aleo;
import kalux_credentials_v1.aleo;

program kalux_party_issuer.aleo {
    fn register(name: field, public kind: u8, public field_of_work: u8) -> Final {
        let f: Final = kalux_names_v1.aleo::register(name, kind, field_of_work);
        return final { f.run(); };
    }

    fn release() -> Final {
        let f: Final = kalux_names_v1.aleo::release();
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
