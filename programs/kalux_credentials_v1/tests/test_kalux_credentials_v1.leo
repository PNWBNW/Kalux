// Tests for kalux_credentials_v1 as deployed: `issue` and `revoke` refuse any caller but the
// signer, and in `leo test` every call comes from a test program, so here every call to them
// must fail, from the test program itself and through the programs in the middle
// (kalux_party_credentials, kalux_party_issuer), with and without a business name. What the two
// functions do when the signer calls them is tested in direct_tests/ (programs/README.md,
// kalux_credentials_v1, "Tests"), and the committed caller check, unchanged, in run_tests.py's
// `leo run` pass.
//
// The test program is the caller of everything it calls: names it registers belong to this test
// program's address. The development account signs.
//
// Names, as fields: acme-bakery 146820244811142296272462689 (a business), rival-co
// 8026308904419223922 (a business), bea 6382946 (a person). ACME_KEY is acme-bakery's key in
// kalux_names_v1, as @kalux/chain's nameKey computes it.
import kalux_names_v1.aleo;
import kalux_credentials_v1.aleo;
import kalux_party_credentials.aleo;
import kalux_party_issuer.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const RIVAL: field = 8026308904419223922field;
// A credential id: any non-zero field; the program never computes it.
const ID: field = 259474991858178432164543585519279078870310383946620546548705907429573731295field;

program test_kalux_credentials_v1.aleo {

    // ---- What must work: the setup the refusals below share ----

    @test
    fn test_setup_registers() -> Final {
        // The test program and both parties can hold business names; nothing is issued.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_credentials.aleo::register(RIVAL, 1u8, 3u8);
        return final {
            f1.run(); f2.run();
            assert_eq(kalux_names_v1.aleo::name_of.get(std::ctx::addr()), ACME_KEY);
            assert_eq(kalux_names_v1.aleo::info.get(ACME_KEY).kind, 1u8);
            assert(kalux_names_v1.aleo::name_of.contains(kalux_party_credentials.aleo));
            assert(!kalux_credentials_v1.aleo::credentials.contains(
                kalux_credentials_v1.aleo::CredentialKey { issuer: std::ctx::addr(), id: ID }));
        };
    }

    @test
    fn test_setup_issuer_registers() -> Final {
        let f1: Final = kalux_party_issuer.aleo::register(RIVAL, 1u8, 3u8);
        return final {
            f1.run();
            assert_eq(kalux_names_v1.aleo::info.get(kalux_names_v1.aleo::name_of.get(kalux_party_issuer.aleo)).kind, 1u8);
        };
    }

    // ---- What must fail: every call from a program ----

    @test
    @should_fail
    fn test_issue_from_tester_fails() -> Final {
        // The test program holds a business name, but it is a program, not the signer.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_revoke_from_tester_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::revoke(ID, 3u8);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_party_issue_named_fails() -> Final {
        // A program in the middle that holds a business name of its own.
        let f1: Final = kalux_party_credentials.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_credentials.aleo::issue(ID);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_party_issue_noname_fails() -> Final {
        // A program in the middle with no name, while the test program holds one.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_credentials.aleo::issue(ID);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_party_revoke_named_fails() -> Final {
        let f1: Final = kalux_party_credentials.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_credentials.aleo::revoke(ID, 2u8);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_party_revoke_noname_fails() -> Final {
        let f1: Final = kalux_party_credentials.aleo::revoke(ID, 3u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_issuer_issue_fails() -> Final {
        // The program that stands in for a second signer in direct_tests/ is, as deployed, a
        // program in the middle like any other.
        let f1: Final = kalux_party_issuer.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_issuer.aleo::issue(ID);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_issuer_revoke_fails() -> Final {
        let f1: Final = kalux_party_issuer.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_issuer.aleo::revoke(ID, 3u8);
        return final { f1.run(); f2.run(); };
    }

    @noupgrade
    constructor() {}
}
