// Tests for kalux_names_v1: what the admin's functions do (reserve, reserve_many, reserve_for,
// unreserve, claim_reserved).
//
// These run only through programs/run_tests.py, against a temporary copy of the program in which
// the admin check reads the signer instead of the caller: the one line
// `let admin_caller: address = std::ctx::caller();` in each admin function becomes
// `std::ctx::signer()`. The runner fails unless it changes exactly that line, once in each of the
// five admin functions. The copy is needed because every call in `leo test` comes from a test
// program, which the real check refuses; here the signer, the development account, is the
// program's owner, so the check passes and the rest of each function runs as deployed.
//
// The real check (caller, not signer) is tested in ../tests/test_kalux_names_v1_admin_check.leo
// (a program calling is refused, even when the owner signs) and on a local devnode (a direct call
// from the owner works): programs/README.md, "The admin".
//
// Setup otherwise as in ../tests/test_kalux_names_v1.leo: one transaction per test, the test
// program is one account and kalux_party_names.aleo another, and the signer (DEV) is a third.
//
// Names, as fields: ana 6385249, bea 6382946, acme-bakery 146820244811142296272462689,
// kalux 517366112619. The admin reserves keys, never names; the X_KEY constants are the keys
// @kalux/chain's nameKey computes (packages/chain/src/programs/name_key.test.ts).
import kalux_names_v1.aleo;
import kalux_party_names.aleo;

const ANA: field = 6385249field;
const BEA: field = 6382946field;
const ACME: field = 146820244811142296272462689field;
const KALUX: field = 517366112619field;
const ANA_KEY: field = 149035079236213401058343755907464304628712979498220515738714704828461568890field;
const BEA_KEY: field = 324185765183191368446148076538054147398865509453594045379850273163336482422field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const KALUX_KEY: field = 76993510506104957914822134448200441275707179168022897948396624213565469632field;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;
const BUSINESS: u8 = 1u8;
const PERSON: u8 = 2u8;

// ana's key in slot 0, kalux's in slot 7, acme-bakery's in the last slot; the rest empty.
const BATCH: [field; 16] = [
    149035079236213401058343755907464304628712979498220515738714704828461568890field,
    0field, 0field, 0field, 0field, 0field, 0field,
    76993510506104957914822134448200441275707179168022897948396624213565469632field,
    0field, 0field, 0field, 0field, 0field, 0field, 0field,
    356413739985471149949505508209818982480810304899275137548087515859798364736field,
];
// The same, with bea's key in slot 3.
const BATCH_WITH_BEA: [field; 16] = [
    149035079236213401058343755907464304628712979498220515738714704828461568890field,
    0field, 0field,
    324185765183191368446148076538054147398865509453594045379850273163336482422field,
    0field, 0field, 0field,
    76993510506104957914822134448200441275707179168022897948396624213565469632field,
    0field, 0field, 0field, 0field, 0field, 0field, 0field,
    356413739985471149949505508209818982480810304899275137548087515859798364736field,
];
const EMPTY: [field; 16] = [0field; 16];

program test_kalux_names_v1_admin.aleo {

    // ---- What must work ----

    @test
    fn test_reserve_and_claim() -> Final {
        // The name goes to the admin's own account, the signer here.
        let f1: Final = kalux_names_v1.aleo::reserve(KALUX_KEY);
        let f2: Final = kalux_names_v1.aleo::claim_reserved(KALUX, BUSINESS, 1u8);
        let f3: Final = kalux_names_v1.aleo::assert_business(KALUX_KEY, DEV);
        return final {
            f1.run(); f2.run(); f3.run();
            assert(kalux_names_v1.aleo::reserved.get(KALUX_KEY));
        };
    }

    @test
    fn test_reserve_unreserve_register() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve(ANA_KEY);
        let f2: Final = kalux_names_v1.aleo::unreserve(ANA_KEY);
        let f3: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f4: Final = kalux_names_v1.aleo::assert_person(ANA_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    fn test_take_back_no_reserve() -> Final {
        // The control for test_reserve_inside_hold_fails: the same release, a reservation of
        // another name, and the take-back.
        let f1: Final = kalux_party_names.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_party_names.aleo::release();
        let f3: Final = kalux_names_v1.aleo::reserve(KALUX_KEY);
        let f4: Final = kalux_party_names.aleo::register(ANA, PERSON, 0u8);
        let f5: Final = kalux_names_v1.aleo::assert_person(ANA_KEY, kalux_party_names.aleo);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    fn test_reserve_many() -> Final {
        // bea is held by the party; the batch leaves it out. Empty slots are skipped, and the
        // first, a middle and the last slot are all reserved.
        let f1: Final = kalux_party_names.aleo::register(BEA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::reserve_many(BATCH);
        return final {
            f1.run(); f2.run();
            assert(kalux_names_v1.aleo::reserved.get(ANA_KEY));
            assert(kalux_names_v1.aleo::reserved.get(KALUX_KEY));
            assert(kalux_names_v1.aleo::reserved.get(ACME_KEY));
            assert(!kalux_names_v1.aleo::reserved.contains(BEA_KEY));
            assert(!kalux_names_v1.aleo::reserved.contains(0field));
        };
    }

    @test
    fn test_reserve_for_registers() -> Final {
        // Reserved for the test program's account: that account, and only that one, registers it.
        let f1: Final = kalux_names_v1.aleo::reserve_for(ACME_KEY, std::ctx::addr());
        let f2: Final = kalux_names_v1.aleo::register(ACME, BUSINESS, 4u8);
        let f3: Final = kalux_names_v1.aleo::assert_business(ACME_KEY, std::ctx::addr());
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_names_v1.aleo::reserved_for.get(ACME_KEY), std::ctx::addr());
        };
    }

    @test
    fn test_for_replaces_reserve() -> Final {
        // A plain reservation becomes a reservation for one account.
        let f1: Final = kalux_names_v1.aleo::reserve(ACME_KEY);
        let f2: Final = kalux_names_v1.aleo::reserve_for(ACME_KEY, kalux_party_names.aleo);
        let f3: Final = kalux_party_names.aleo::register(ACME, BUSINESS, 4u8);
        let f4: Final = kalux_names_v1.aleo::assert_business(ACME_KEY, kalux_party_names.aleo);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert(!kalux_names_v1.aleo::reserved.contains(ACME_KEY));
        };
    }

    @test
    fn test_unreserve_for_frees() -> Final {
        // Unreserving a key reserved for the party lets any account register it.
        let f1: Final = kalux_names_v1.aleo::reserve_for(ACME_KEY, kalux_party_names.aleo);
        let f2: Final = kalux_names_v1.aleo::unreserve(ACME_KEY);
        let f3: Final = kalux_names_v1.aleo::register(ACME, BUSINESS, 4u8);
        let f4: Final = kalux_names_v1.aleo::assert_business(ACME_KEY, std::ctx::addr());
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert(!kalux_names_v1.aleo::reserved_for.contains(ACME_KEY));
        };
    }

    // ---- What must fail ----

    @test
    @should_fail
    fn test_reserved_name_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve(KALUX_KEY);
        let f2: Final = kalux_names_v1.aleo::register(KALUX, BUSINESS, 1u8);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_reserved_by_party_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve(KALUX_KEY);
        let f2: Final = kalux_party_names.aleo::register(KALUX, PERSON, 0u8);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_reserve_owned_fails() -> Final {
        // A name someone holds cannot be reserved, so the admin can never end up with it.
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::reserve(ANA_KEY);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_reserve_inside_hold_fails() -> Final {
        // A released name inside its hold cannot be reserved, so the account that released it
        // keeps its way back (test_take_back_no_reserve).
        let f1: Final = kalux_party_names.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_party_names.aleo::release();
        let f3: Final = kalux_names_v1.aleo::reserve(ANA_KEY);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_reserve_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve(0field);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_many_blocks_register_fails() -> Final {
        // kalux's key sits in slot 7, after six empty slots.
        let f1: Final = kalux_names_v1.aleo::reserve_many(BATCH);
        let f2: Final = kalux_party_names.aleo::register(KALUX, BUSINESS, 1u8);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_many_held_fails() -> Final {
        // As test_reserve_many, but the batch also holds bea's key, which the party holds: the
        // whole call fails.
        let f1: Final = kalux_party_names.aleo::register(BEA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::reserve_many(BATCH_WITH_BEA);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_many_inside_hold_fails() -> Final {
        let f1: Final = kalux_party_names.aleo::register(BEA, PERSON, 0u8);
        let f2: Final = kalux_party_names.aleo::release();
        let f3: Final = kalux_names_v1.aleo::reserve_many(BATCH_WITH_BEA);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_many_all_empty_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve_many(EMPTY);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_many_over_for_fails() -> Final {
        // A key reserved for one account is not turned back into a plain reservation by a batch.
        let f1: Final = kalux_names_v1.aleo::reserve_for(ANA_KEY, kalux_party_names.aleo);
        let f2: Final = kalux_names_v1.aleo::reserve_many(BATCH);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_for_third_account_fails() -> Final {
        // Reserved for the party; the test program, a third account (the admin signs), cannot
        // register it.
        let f1: Final = kalux_names_v1.aleo::reserve_for(ACME_KEY, kalux_party_names.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, BUSINESS, 4u8);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_for_admin_not_party_fails() -> Final {
        // Reserved for the admin's own account; the party cannot register it.
        let f1: Final = kalux_names_v1.aleo::reserve_for(ACME_KEY, DEV);
        let f2: Final = kalux_party_names.aleo::register(ACME, BUSINESS, 4u8);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_for_owned_fails() -> Final {
        let f1: Final = kalux_party_names.aleo::register(ACME, BUSINESS, 4u8);
        let f2: Final = kalux_names_v1.aleo::reserve_for(ACME_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_for_inside_hold_fails() -> Final {
        let f1: Final = kalux_party_names.aleo::register(ACME, BUSINESS, 4u8);
        let f2: Final = kalux_party_names.aleo::release();
        let f3: Final = kalux_names_v1.aleo::reserve_for(ACME_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_for_zero_key_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve_for(0field, std::ctx::addr());
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_for_nobody_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve_for(ACME_KEY, aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_reserve_over_for_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve_for(ACME_KEY, kalux_party_names.aleo);
        let f2: Final = kalux_names_v1.aleo::reserve(ACME_KEY);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_claim_unreserved_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::claim_reserved(KALUX, BUSINESS, 1u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_claim_reserved_for_fails() -> Final {
        // claim_reserved takes a plain reservation only.
        let f1: Final = kalux_names_v1.aleo::reserve_for(KALUX_KEY, DEV);
        let f2: Final = kalux_names_v1.aleo::claim_reserved(KALUX, BUSINESS, 1u8);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_claim_bad_kind_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::reserve(KALUX_KEY);
        let f2: Final = kalux_names_v1.aleo::claim_reserved(KALUX, BUSINESS, 0u8);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_claim_malformed_fails() -> Final {
        // "Kalux" (a capital K): claim_reserved checks the name as register does.
        let f1: Final = kalux_names_v1.aleo::reserve(KALUX_KEY);
        let f2: Final = kalux_names_v1.aleo::claim_reserved(517366112587field, BUSINESS, 1u8);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_admin_second_name_fails() -> Final {
        // The admin holds one name at a time too: a second reserved name stays blocked, unused.
        let f1: Final = kalux_names_v1.aleo::reserve(KALUX_KEY);
        let f2: Final = kalux_names_v1.aleo::reserve(ACME_KEY);
        let f3: Final = kalux_names_v1.aleo::claim_reserved(KALUX, BUSINESS, 1u8);
        let f4: Final = kalux_names_v1.aleo::claim_reserved(ACME, BUSINESS, 1u8);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_unreserve_unset_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::unreserve(KALUX_KEY);
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
