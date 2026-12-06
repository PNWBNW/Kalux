// Tests for kalux_names_v1: a name kept for one account with `reserve_for` is a business's name.
// `register` lets only that account take the key, and only as a business; registered as a
// person's name, it is refused. Also pinned here: the launch sequence of reservations (a batch
// sent twice, then a key of the batch kept for one account).
//
// These run in the admin pass only (programs/run_tests.py), as test_kalux_names_v1_admin.leo
// does: the admin check reads the signer, the development account, which owns the program, and
// registration is closed until each test opens it. Setup as described there: the test program is
// one account, kalux_party_names.aleo another.
//
// Names, as fields: ana 6385249, acme-bakery 146820244811142296272462689, kalux 517366112619.
// The X_KEY constants are the keys @kalux/chain's nameKey computes
// (packages/chain/src/programs/name_key.test.ts).
import kalux_names_v1.aleo;
import kalux_party_names.aleo;

const ANA: field = 6385249field;
const ACME: field = 146820244811142296272462689field;
const ANA_KEY: field = 149035079236213401058343755907464304628712979498220515738714704828461568890field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const KALUX_KEY: field = 76993510506104957914822134448200441275707179168022897948396624213565469632field;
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

program test_kalux_names_v1_admin_kept.aleo {

    // ---- What must work ----

    @test
    fn test_kept_registers_as_business() -> Final {
        // Kept for the test program's account, which registers it as a business.
        let f0: Final = kalux_names_v1.aleo::open_registration();
        let f1: Final = kalux_names_v1.aleo::reserve_for(ANA_KEY, std::ctx::addr());
        let f2: Final = kalux_names_v1.aleo::register(ANA, BUSINESS, 3u8);
        let f3: Final = kalux_names_v1.aleo::assert_business(ANA_KEY, std::ctx::addr());
        return final {
            f0.run(); f1.run(); f2.run(); f3.run();
            assert_eq(kalux_names_v1.aleo::account_kind.get(std::ctx::addr()), BUSINESS);
            assert_eq(kalux_names_v1.aleo::info.get(ANA_KEY).kind, BUSINESS);
        };
    }

    @test
    fn test_kept_party_as_business() -> Final {
        let f0: Final = kalux_names_v1.aleo::open_registration();
        let f1: Final = kalux_names_v1.aleo::reserve_for(ANA_KEY, kalux_party_names.aleo);
        let f2: Final = kalux_party_names.aleo::register(ANA, BUSINESS, 3u8);
        let f3: Final = kalux_names_v1.aleo::assert_business(ANA_KEY, kalux_party_names.aleo);
        return final { f0.run(); f1.run(); f2.run(); f3.run(); };
    }

    @test
    fn test_unreserved_as_person() -> Final {
        // The control for test_kept_as_person_fails: once the admin unreserves the key, the same
        // registration as a person works.
        let f0: Final = kalux_names_v1.aleo::open_registration();
        let f1: Final = kalux_names_v1.aleo::reserve_for(ANA_KEY, std::ctx::addr());
        let f2: Final = kalux_names_v1.aleo::unreserve(ANA_KEY);
        let f3: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f4: Final = kalux_names_v1.aleo::assert_person(ANA_KEY, std::ctx::addr());
        return final { f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    fn test_kept_other_name_as_person() -> Final {
        // The limit the assert leaves: it holds for the kept key only. The account it was kept
        // for can still register another name as a person first (its kind is then fixed, and
        // the kept name stays unregistered).
        let f0: Final = kalux_names_v1.aleo::open_registration();
        let f1: Final = kalux_names_v1.aleo::reserve_for(ACME_KEY, std::ctx::addr());
        let f2: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        return final {
            f0.run(); f1.run(); f2.run();
            assert_eq(kalux_names_v1.aleo::account_kind.get(std::ctx::addr()), PERSON);
            assert(!kalux_names_v1.aleo::owner_of.contains(ACME_KEY));
            assert_eq(kalux_names_v1.aleo::reserved_for.get(ACME_KEY), std::ctx::addr());
        };
    }

    @test
    fn test_batch_sent_twice() -> Final {
        // A batch sent again (a resent call) works and leaves each key reserved.
        let f1: Final = kalux_names_v1.aleo::reserve_many(BATCH);
        let f2: Final = kalux_names_v1.aleo::reserve_many(BATCH);
        return final {
            f1.run(); f2.run();
            assert(kalux_names_v1.aleo::reserved.get(ANA_KEY));
            assert(kalux_names_v1.aleo::reserved.get(KALUX_KEY));
            assert(kalux_names_v1.aleo::reserved.get(ACME_KEY));
        };
    }

    @test
    fn test_batch_then_kept_registers() -> Final {
        // The launch sequence: the batch, then one of its keys kept for the party, then opening;
        // the party registers it as a business.
        let f1: Final = kalux_names_v1.aleo::reserve_many(BATCH);
        let f2: Final = kalux_names_v1.aleo::reserve_for(ACME_KEY, kalux_party_names.aleo);
        let f3: Final = kalux_names_v1.aleo::open_registration();
        let f4: Final = kalux_party_names.aleo::register(ACME, BUSINESS, 4u8);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_names_v1.aleo::owner_of.get(ACME_KEY), kalux_party_names.aleo);
            assert(!kalux_names_v1.aleo::reserved.contains(ACME_KEY));
            assert(kalux_names_v1.aleo::reserved.get(ANA_KEY));
        };
    }

    // ---- What must fail ----

    @test
    @should_fail
    fn test_kept_as_person_fails() -> Final {
        // Kept for the test program's account, which registers it as a person's name.
        let f0: Final = kalux_names_v1.aleo::open_registration();
        let f1: Final = kalux_names_v1.aleo::reserve_for(ANA_KEY, std::ctx::addr());
        let f2: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        return final { f0.run(); f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kept_party_as_person_fails() -> Final {
        let f0: Final = kalux_names_v1.aleo::open_registration();
        let f1: Final = kalux_names_v1.aleo::reserve_for(ANA_KEY, kalux_party_names.aleo);
        let f2: Final = kalux_party_names.aleo::register(ANA, PERSON, 0u8);
        return final { f0.run(); f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_batch_kept_other_fails() -> Final {
        // The launch sequence again; the test program, not the party, registers the kept key.
        let f1: Final = kalux_names_v1.aleo::reserve_many(BATCH);
        let f2: Final = kalux_names_v1.aleo::reserve_for(ACME_KEY, kalux_party_names.aleo);
        let f3: Final = kalux_names_v1.aleo::open_registration();
        let f4: Final = kalux_names_v1.aleo::register(ACME, BUSINESS, 4u8);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @noupgrade
    constructor() {}
}
