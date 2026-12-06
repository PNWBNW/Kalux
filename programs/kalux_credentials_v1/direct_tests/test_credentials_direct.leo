// Tests for kalux_credentials_v1 called by the signer: what must work, with the entry read back,
// and what must fail. run_tests.py runs this folder in a pass of its own, against a copy in which
// the line `assert_eq(issuer, std::ctx::signer());` (once in `issue`, once in `revoke`) also lets
// this test program and kalux_party_issuer call: they stand in for two signing accounts, since in
// `leo test` every call comes from a program. Nothing else changes, so kalux_party_credentials, a
// program in the middle, is still refused here, while the test program it sits in front of holds
// a business name and can issue the same id itself (the same calls with one thing changed).
//
// Every test is one transaction on a fresh ledger, so every call in a test sees the same height:
// `issued_at` and `changed_at` are equal even after a revoke. That a revoke records a later height
// is not covered here (programs/README.md, kalux_credentials_v1, "Tests").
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
const BEA: field = 6382946field;
// Credential ids: any non-zero fields; the program never computes them.
const ID1: field = 259474991858178432164543585519279078870310383946620546548705907429573731295field;
const ID2: field = 369582122463774265110664652024198162378412514625764099836385074031917346154field;
// The largest field: an id is opaque, so it is taken as it is.
const ID_MAX: field = 8444461749428370424248824938781546531375899335154063827935233455917409239040field;

program test_credentials_direct.aleo {

    // ---- What must work ----

    @test
    fn test_issue() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        return final {
            f1.run(); f2.run();
            let c: kalux_credentials_v1.aleo::Credential = kalux_credentials_v1.aleo::credentials.get(
                kalux_credentials_v1.aleo::CredentialKey { issuer: std::ctx::addr(), id: ID1 });
            assert_eq(c.issuer_key, ACME_KEY);
            assert_eq(c.status, 1u8);
            assert_eq(c.issued_at, std::ctx::block_height());
            assert_eq(c.changed_at, std::ctx::block_height());
        };
    }

    @test
    fn test_issue_two_ids() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_credentials_v1.aleo::issue(ID_MAX);
        return final {
            f1.run(); f2.run(); f3.run();
            let a: kalux_credentials_v1.aleo::Credential = kalux_credentials_v1.aleo::credentials.get(
                kalux_credentials_v1.aleo::CredentialKey { issuer: std::ctx::addr(), id: ID1 });
            let b: kalux_credentials_v1.aleo::Credential = kalux_credentials_v1.aleo::credentials.get(
                kalux_credentials_v1.aleo::CredentialKey { issuer: std::ctx::addr(), id: ID_MAX });
            assert_eq(a.status, 1u8);
            assert_eq(b.status, 1u8);
            assert_eq(b.issuer_key, ACME_KEY);
        };
    }

    @test
    fn test_two_issuers_same_id() -> Final {
        // Each issuer's entry sits under its own account, with its own name's key.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_issuer.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_issuer.aleo::issue(ID1);
        let f4: Final = kalux_credentials_v1.aleo::issue(ID1);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            let mine: kalux_credentials_v1.aleo::Credential = kalux_credentials_v1.aleo::credentials.get(
                kalux_credentials_v1.aleo::CredentialKey { issuer: std::ctx::addr(), id: ID1 });
            let theirs: kalux_credentials_v1.aleo::Credential = kalux_credentials_v1.aleo::credentials.get(
                kalux_credentials_v1.aleo::CredentialKey { issuer: kalux_party_issuer.aleo, id: ID1 });
            assert_eq(mine.issuer_key, ACME_KEY);
            assert_eq(theirs.issuer_key, kalux_names_v1.aleo::name_of.get(kalux_party_issuer.aleo));
            assert_neq(theirs.issuer_key, ACME_KEY);
            assert_eq(mine.status, 1u8);
            assert_eq(theirs.status, 1u8);
        };
    }

    @test
    fn test_revoke_replaced() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_credentials_v1.aleo::revoke(ID1, 2u8);
        return final {
            f1.run(); f2.run(); f3.run();
            let c: kalux_credentials_v1.aleo::Credential = kalux_credentials_v1.aleo::credentials.get(
                kalux_credentials_v1.aleo::CredentialKey { issuer: std::ctx::addr(), id: ID1 });
            assert_eq(c.status, 2u8);
            assert_eq(c.issuer_key, ACME_KEY);
            assert_eq(c.issued_at, std::ctx::block_height());
            assert_eq(c.changed_at, std::ctx::block_height());
        };
    }

    @test
    fn test_revoke_both_whys() -> Final {
        // `why` 2 on one id and 3 on another; each id keeps its own status.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_credentials_v1.aleo::issue(ID2);
        let f4: Final = kalux_credentials_v1.aleo::revoke(ID1, 2u8);
        let f5: Final = kalux_credentials_v1.aleo::revoke(ID2, 3u8);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            let a: kalux_credentials_v1.aleo::Credential = kalux_credentials_v1.aleo::credentials.get(
                kalux_credentials_v1.aleo::CredentialKey { issuer: std::ctx::addr(), id: ID1 });
            let b: kalux_credentials_v1.aleo::Credential = kalux_credentials_v1.aleo::credentials.get(
                kalux_credentials_v1.aleo::CredentialKey { issuer: std::ctx::addr(), id: ID2 });
            assert_eq(a.status, 2u8);
            assert_eq(b.status, 3u8);
            assert_eq(b.issuer_key, ACME_KEY);
            assert_eq(b.issued_at, std::ctx::block_height());
            assert_eq(b.changed_at, std::ctx::block_height());
        };
    }

    @test
    fn test_revoke_leaves_other_issuer() -> Final {
        // Withdrawing the test program's ID1 leaves the other issuer's ID1 active.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_issuer.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_issuer.aleo::issue(ID1);
        let f4: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f5: Final = kalux_credentials_v1.aleo::revoke(ID1, 3u8);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_credentials_v1.aleo::credentials.get(
                kalux_credentials_v1.aleo::CredentialKey { issuer: std::ctx::addr(), id: ID1 }).status, 3u8);
            assert_eq(kalux_credentials_v1.aleo::credentials.get(
                kalux_credentials_v1.aleo::CredentialKey { issuer: kalux_party_issuer.aleo, id: ID1 }).status, 1u8);
        };
    }

    @test
    fn test_release_then_revoke() -> Final {
        // The issuer gives up its name, then withdraws: it need not still hold the name, and the
        // entry keeps the key the name had.
        let f1: Final = kalux_party_issuer.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_issuer.aleo::issue(ID1);
        let f3: Final = kalux_party_issuer.aleo::release();
        let f4: Final = kalux_party_issuer.aleo::revoke(ID1, 3u8);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert(!kalux_names_v1.aleo::name_of.contains(kalux_party_issuer.aleo));
            let c: kalux_credentials_v1.aleo::Credential = kalux_credentials_v1.aleo::credentials.get(
                kalux_credentials_v1.aleo::CredentialKey { issuer: kalux_party_issuer.aleo, id: ID1 });
            assert_eq(c.status, 3u8);
            assert_neq(c.issuer_key, 0field);
        };
    }

    @test
    fn test_release_keeps_entry() -> Final {
        // A released name leaves the credential as it was: active, with the old key.
        let f1: Final = kalux_party_issuer.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_issuer.aleo::issue(ID1);
        let f3: Final = kalux_party_issuer.aleo::release();
        return final {
            f1.run(); f2.run(); f3.run();
            let c: kalux_credentials_v1.aleo::Credential = kalux_credentials_v1.aleo::credentials.get(
                kalux_credentials_v1.aleo::CredentialKey { issuer: kalux_party_issuer.aleo, id: ID1 });
            assert_eq(c.status, 1u8);
            assert_eq(kalux_names_v1.aleo::released.get(c.issuer_key).by, kalux_party_issuer.aleo);
            assert(!kalux_names_v1.aleo::owner_of.contains(c.issuer_key));
        };
    }

    // ---- What must fail: issue ----

    @test
    @should_fail
    fn test_issue_id_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(0field);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_issue_without_name_fails() -> Final {
        let f1: Final = kalux_credentials_v1.aleo::issue(ID1);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_issue_person_name_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(BEA, 2u8, 0u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_issue_after_release_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_names_v1.aleo::release();
        let f3: Final = kalux_credentials_v1.aleo::issue(ID1);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_issue_used_active_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_credentials_v1.aleo::issue(ID1);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_issue_used_replaced_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_credentials_v1.aleo::revoke(ID1, 2u8);
        let f4: Final = kalux_credentials_v1.aleo::issue(ID1);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_issue_used_withdrawn_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_credentials_v1.aleo::revoke(ID1, 3u8);
        let f4: Final = kalux_credentials_v1.aleo::issue(ID1);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    // ---- What must fail: revoke ----

    @test
    @should_fail
    fn test_revoke_why_0_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_credentials_v1.aleo::revoke(ID1, 0u8);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_revoke_why_1_fails() -> Final {
        // 1 is "active": a revoke cannot set it back.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_credentials_v1.aleo::revoke(ID1, 1u8);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_revoke_why_4_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_credentials_v1.aleo::revoke(ID1, 4u8);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_revoke_why_255_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_credentials_v1.aleo::revoke(ID1, 255u8);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_revoke_unknown_id_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_credentials_v1.aleo::revoke(ID2, 3u8);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_revoke_id_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_credentials_v1.aleo::revoke(0field, 3u8);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_revoke_twice_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_credentials_v1.aleo::revoke(ID1, 2u8);
        let f4: Final = kalux_credentials_v1.aleo::revoke(ID1, 3u8);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_revoke_3_twice_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_credentials_v1.aleo::revoke(ID1, 3u8);
        let f4: Final = kalux_credentials_v1.aleo::revoke(ID1, 3u8);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_revoke_others_fails() -> Final {
        // The test program issued ID1; another account, holding a business name of its own,
        // tries to withdraw it.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_party_issuer.aleo::register(RIVAL, 1u8, 3u8);
        let f4: Final = kalux_party_issuer.aleo::revoke(ID1, 3u8);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_revoke_others_noname_fails() -> Final {
        // The same, by an account that holds no name.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_party_issuer.aleo::revoke(ID1, 2u8);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_revoke_not_its_id_fails() -> Final {
        // The other account issued ID2, never ID1; the test program issued ID1. Revoking ID1 from
        // the other account looks under its own account and finds nothing.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_issuer.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_issuer.aleo::issue(ID2);
        let f4: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f5: Final = kalux_party_issuer.aleo::revoke(ID1, 3u8);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_revoke_reverse_fails() -> Final {
        // And the reverse: the test program cannot withdraw the other account's credential.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_issuer.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_issuer.aleo::issue(ID2);
        let f4: Final = kalux_credentials_v1.aleo::revoke(ID2, 3u8);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    // ---- What must fail: a program in the middle ----
    // The signer (this test program, standing in) holds a business name and can issue ID1 itself
    // (test_issue); the same call through kalux_party_credentials is refused.

    @test
    @should_fail
    fn test_mid_issue_named_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_credentials.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_credentials.aleo::issue(ID1);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_mid_issue_unnamed_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_credentials.aleo::issue(ID1);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_mid_revoke_named_fails() -> Final {
        // The test program issued ID1 and could withdraw it (test_revoke_both_whys).
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_party_credentials.aleo::register(RIVAL, 1u8, 3u8);
        let f4: Final = kalux_party_credentials.aleo::revoke(ID1, 3u8);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_mid_revoke_unnamed_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_credentials_v1.aleo::issue(ID1);
        let f3: Final = kalux_party_credentials.aleo::revoke(ID1, 2u8);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @noupgrade
    constructor() {}
}
