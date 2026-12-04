// Tests for kalux_names_v1, run with the admin's functions as test_kalux_names_v1_admin.leo is
// (same copy, same setup; read its header): the registration gate, and how reserve_many skips a
// key it cannot reserve.
//
// In this pass, and only here, run_tests.py leaves the gate in `register` as committed, so
// registration starts closed, as it is when the program is deployed. Every other pass runs with
// the gate open, so that the tests that register names can run.
//
// Names, as fields: ana 6385249, bea 6382946, acme-bakery 146820244811142296272462689,
// kalux 517366112619. The X_KEY constants are the keys @kalux/chain's nameKey computes.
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

program test_kalux_names_v1_admin_gate.aleo {

    // ---- What must work ----

    @test
    fn test_open_then_register() -> Final {
        // The control for the closed-registration tests below: the same calls after opening.
        let f0: Final = kalux_names_v1.aleo::open_registration();
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_party_names.aleo::register(BEA, PERSON, 0u8);
        let f3: Final = kalux_names_v1.aleo::assert_person(ANA_KEY, std::ctx::addr());
        let f4: Final = kalux_names_v1.aleo::assert_person(BEA_KEY, kalux_party_names.aleo);
        return final {
            assert(!kalux_names_v1.aleo::registration_open.contains(0u8));
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run();
            assert(kalux_names_v1.aleo::registration_open.get(0u8));
        };
    }

    @test
    fn test_claim_while_closed() -> Final {
        // Before registration opens, the admin reserves a batch and claims one of its names.
        let f1: Final = kalux_names_v1.aleo::reserve_many(BATCH);
        let f2: Final = kalux_names_v1.aleo::claim_reserved(KALUX, BUSINESS, 1u8);
        let f3: Final = kalux_names_v1.aleo::assert_business(KALUX_KEY, DEV);
        return final {
            f1.run(); f2.run(); f3.run();
            assert(!kalux_names_v1.aleo::registration_open.contains(0u8));
        };
    }

    @test
    fn test_many_skips_held() -> Final {
        // The batch also holds bea's key, which the party holds: bea is skipped and stays the
        // party's, and the batch's other keys are reserved.
        let f0: Final = kalux_names_v1.aleo::open_registration();
        let f1: Final = kalux_party_names.aleo::register(BEA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::reserve_many(BATCH_WITH_BEA);
        let f3: Final = kalux_names_v1.aleo::assert_person(BEA_KEY, kalux_party_names.aleo);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
            assert(!kalux_names_v1.aleo::reserved.contains(BEA_KEY));
            assert(kalux_names_v1.aleo::reserved.get(ANA_KEY));
            assert(kalux_names_v1.aleo::reserved.get(KALUX_KEY));
            assert(kalux_names_v1.aleo::reserved.get(ACME_KEY));
        };
    }

    @test
    fn test_many_skips_hold() -> Final {
        // bea was released by the party and is inside its hold: the batch skips it, reserves the
        // rest, and the party can still take bea back.
        let f0: Final = kalux_names_v1.aleo::open_registration();
        let f1: Final = kalux_party_names.aleo::register(BEA, PERSON, 0u8);
        let f2: Final = kalux_party_names.aleo::release();
        let f3: Final = kalux_names_v1.aleo::reserve_many(BATCH_WITH_BEA);
        let f4: Final = kalux_party_names.aleo::register(BEA, PERSON, 0u8);
        let f5: Final = kalux_names_v1.aleo::assert_person(BEA_KEY, kalux_party_names.aleo);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
            assert(!kalux_names_v1.aleo::reserved.contains(BEA_KEY));
            assert(kalux_names_v1.aleo::reserved.get(ANA_KEY));
            assert(kalux_names_v1.aleo::reserved.get(ACME_KEY));
            f4.run(); f5.run();
        };
    }

    @test
    fn test_many_skips_for() -> Final {
        // A key reserved for one account is not turned back into a plain reservation by a batch:
        // it is skipped, and stays reserved for that account.
        let f1: Final = kalux_names_v1.aleo::reserve_for(ANA_KEY, kalux_party_names.aleo);
        let f2: Final = kalux_names_v1.aleo::reserve_many(BATCH);
        return final {
            f1.run(); f2.run();
            assert(!kalux_names_v1.aleo::reserved.contains(ANA_KEY));
            assert_eq(kalux_names_v1.aleo::reserved_for.get(ANA_KEY), kalux_party_names.aleo);
            assert(kalux_names_v1.aleo::reserved.get(KALUX_KEY));
            assert(kalux_names_v1.aleo::reserved.get(ACME_KEY));
        };
    }

    // ---- What must fail ----

    @test
    @should_fail
    fn test_closed_register_fails() -> Final {
        // test_open_then_register without opening: the test program's own registration.
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_closed_party_fails() -> Final {
        // The same for another account, the party.
        let f2: Final = kalux_party_names.aleo::register(BEA, PERSON, 0u8);
        return final { f2.run(); };
    }

    @test
    @should_fail
    fn test_closed_reserved_for_fails() -> Final {
        // A name reserved for an account cannot be registered by it before opening either
        // (test_reserve_for_registers, in test_kalux_names_v1_admin.leo, is the same after opening).
        let f1: Final = kalux_names_v1.aleo::reserve_for(ACME_KEY, std::ctx::addr());
        let f2: Final = kalux_names_v1.aleo::register(ACME, BUSINESS, 4u8);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_closed_after_batch_fails() -> Final {
        // test_claim_while_closed, then the party registers a name outside the batch:
        // reserving does not open registration.
        let f1: Final = kalux_names_v1.aleo::reserve_many(BATCH);
        let f2: Final = kalux_party_names.aleo::register(BEA, PERSON, 0u8);
        return final { f1.run(); f2.run(); };
    }

    @noupgrade
    constructor() {}
}
