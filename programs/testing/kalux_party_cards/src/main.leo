// Test only, never deployed. A second account inside kalux_cards_v1's tests: names it registers
// and cards it issues belong to kalux_party_cards.aleo, not to the test program
// (programs/README.md, "Tests").
import kalux_names_v1.aleo;
import kalux_cards_v1.aleo;

program kalux_party_cards.aleo {
    fn register(name: field, public kind: u8, public field_of_work: u8) -> Final {
        let f: Final = kalux_names_v1.aleo::register(name, kind, field_of_work);
        return final { f.run(); };
    }

    fn release() -> Final {
        let f: Final = kalux_names_v1.aleo::release();
        return final { f.run(); };
    }

    fn issue(public shown: bool) -> Final {
        let f: Final = kalux_cards_v1.aleo::issue(shown);
        return final { f.run(); };
    }

    fn set_shown(public shown: bool) -> Final {
        let f: Final = kalux_cards_v1.aleo::set_shown(shown);
        return final { f.run(); };
    }

    @noupgrade
    constructor() {}
}
