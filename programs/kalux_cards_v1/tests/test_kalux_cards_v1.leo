// Tests for kalux_cards_v1: what must work, with the card read back, and what must fail.
//
// How the tests are set up (programs/README.md, "Tests"):
//   - Every test starts from an empty ledger and runs as one transaction, so every call in a test
//     sees the same block height. A name cannot change hands inside a test (the release hold is
//     365 days), so the replacing of a card left by an earlier holder is not tested here.
//   - The test program is the caller of every program it calls: the names it registers and the
//     cards it issues belong to this test program's address (`std::ctx::addr()`).
//   - kalux_party_cards.aleo is a second account.
//
// Names, as fields: acme-bakery 146820244811142296272462689 (a business), rival-co
// 8026308904419223922 (a business the party registers), bea 6382946 (a person). ACME_KEY is
// acme-bakery's key in kalux_names_v1, as @kalux/chain's nameKey computes it.
import kalux_names_v1.aleo;
import kalux_cards_v1.aleo;
import kalux_party_cards.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const RIVAL: field = 8026308904419223922field;
const BEA: field = 6382946field;

program test_kalux_cards_v1.aleo {

    // ---- What must work ----

    @test
    fn test_issue_shown() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_cards_v1.aleo::issue(true);
        return final {
            f1.run(); f2.run();
            let c: kalux_cards_v1.aleo::Card = kalux_cards_v1.aleo::cards.get(ACME_KEY);
            assert_eq(c.holder, std::ctx::addr());
            assert_eq(c.issued_at, std::ctx::block_height());
            assert_eq(c.shown, true);
        };
    }

    @test
    fn test_issue_hidden_then_show() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_cards_v1.aleo::issue(false);
        let f3: Final = kalux_cards_v1.aleo::set_shown(true);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_cards_v1.aleo::cards.get(ACME_KEY).shown, true);
            assert_eq(kalux_cards_v1.aleo::cards.get(ACME_KEY).issued_at, std::ctx::block_height());
        };
    }

    @test
    fn test_person_hides() -> Final {
        // A person's card, under the key of its name, which is never an input.
        let f1: Final = kalux_names_v1.aleo::register(BEA, 2u8, 0u8);
        let f2: Final = kalux_cards_v1.aleo::issue(true);
        let f3: Final = kalux_cards_v1.aleo::set_shown(false);
        return final {
            f1.run(); f2.run(); f3.run();
            let c: kalux_cards_v1.aleo::Card = kalux_cards_v1.aleo::cards.get(kalux_names_v1.aleo::name_of.get(std::ctx::addr()));
            assert_eq(c.shown, false);
            assert_eq(c.holder, std::ctx::addr());
        };
    }

    @test
    fn test_two_accounts() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_cards.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_cards.aleo::issue(false);
        let f4: Final = kalux_cards_v1.aleo::issue(true);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_cards_v1.aleo::cards.get(ACME_KEY).shown, true);
            let p: kalux_cards_v1.aleo::Card = kalux_cards_v1.aleo::cards.get(kalux_names_v1.aleo::name_of.get(kalux_party_cards.aleo));
            assert_eq(p.holder, kalux_party_cards.aleo);
            assert_eq(p.shown, false);
        };
    }

    @test
    fn test_take_back_keeps_card() -> Final {
        // The same account releases its name and takes it back: its card stays, and it can
        // still switch it.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_cards_v1.aleo::issue(true);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f5: Final = kalux_cards_v1.aleo::set_shown(false);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_cards_v1.aleo::cards.get(ACME_KEY).holder, std::ctx::addr());
            assert_eq(kalux_cards_v1.aleo::cards.get(ACME_KEY).shown, false);
        };
    }

    @test
    fn test_show_hide_show() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_cards_v1.aleo::issue(true);
        let f3: Final = kalux_cards_v1.aleo::set_shown(false);
        let f4: Final = kalux_cards_v1.aleo::set_shown(true);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_cards_v1.aleo::cards.get(ACME_KEY).shown, true);
        };
    }

    // ---- What must fail ----

    @test
    @should_fail
    fn test_issue_without_name_fails() -> Final {
        let f1: Final = kalux_cards_v1.aleo::issue(true);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_issue_twice_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_cards_v1.aleo::issue(true);
        let f3: Final = kalux_cards_v1.aleo::issue(false);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_issue_after_release_fails() -> Final {
        // A released name is no longer the account's: it holds no name to issue for.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_names_v1.aleo::release();
        let f3: Final = kalux_cards_v1.aleo::issue(true);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_reissue_take_back_fails() -> Final {
        // Taking a name back does not let its holder issue the card again with a new height.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_cards_v1.aleo::issue(true);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f5: Final = kalux_cards_v1.aleo::issue(true);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_show_without_card_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_cards_v1.aleo::set_shown(true);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_show_without_name_fails() -> Final {
        let f1: Final = kalux_cards_v1.aleo::set_shown(true);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_show_when_shown_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_cards_v1.aleo::issue(true);
        let f3: Final = kalux_cards_v1.aleo::set_shown(true);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_hide_when_hidden_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_cards_v1.aleo::issue(false);
        let f3: Final = kalux_cards_v1.aleo::set_shown(false);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_show_after_release_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_cards_v1.aleo::issue(false);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_cards_v1.aleo::set_shown(true);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_switch_others_fails() -> Final {
        // The party holds a hidden card; the test program, holding another name with no card,
        // cannot switch anything.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_cards.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_cards.aleo::issue(false);
        let f4: Final = kalux_cards_v1.aleo::set_shown(true);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @noupgrade
    constructor() {}
}
