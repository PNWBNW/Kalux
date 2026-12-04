// Tests for kalux_names_v1, part 1 of 3: what must work.
//
// How the tests are set up (programs/README.md, "Tests"):
//   - Every test starts from an empty ledger and runs as one transaction, so every call in a test
//     sees the same block height.
//   - The test program is the caller of every program it calls, so a name it registers is owned
//     by this test program's address (`std::ctx::addr()`).
//   - kalux_party_names.aleo is a second account: a name it registers is owned by its address.
//   - The signer is the development account `leo test` uses by default, which also deploys the
//     program and so is its owner, the admin. The admin's functions accept only a direct call
//     from the owner, and here the test program is the caller, so they are refused (see
//     test_kalux_names_v1_admin_check.leo). What they do is tested in ../admin_tests/.
//   - Registration is closed when the program is deployed, and only the admin can open it. So
//     programs/run_tests.py runs these tests against a copy in which `register` reads the unset
//     gate as open; the gate itself is tested in ../admin_tests/test_kalux_names_v1_admin_gate.leo.
//     A plain `leo test` runs the program as committed, and every test that registers fails.
//
// Names, as fields (the name's bytes read as a little-endian integer):
//   ana 6385249, bea 6382946, acme-bakery 146820244811142296272462689, kalux 517366112619,
//   a1b 6435169, 0-9 3747120, and a 31-character name of x.
// Their keys (the X_KEY constants) were computed in TypeScript by @kalux/chain's nameKey
// (packages/chain/src/programs/name_key.test.ts holds the same values). `register` takes the name
// and the mappings and assert functions take the key, so every test that registers a name and
// then asserts it by its key also checks that the program and the app compute the same key.
import kalux_names_v1.aleo;
import kalux_party_names.aleo;

const ANA: field = 6385249field;
const BEA: field = 6382946field;
const ACME: field = 146820244811142296272462689field;
const A1B: field = 6435169field;
const ZERO_NINE: field = 3747120field;
const LONGEST: field = 212853105215654770999211369501264536494981589458898095660767617661605017720field;
const ANA_KEY: field = 149035079236213401058343755907464304628712979498220515738714704828461568890field;
const BEA_KEY: field = 324185765183191368446148076538054147398865509453594045379850273163336482422field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const A1B_KEY: field = 24608241352846042569387224523539050582799498602674444415126060687341407943field;
const ZERO_NINE_KEY: field = 214040788919572574623567414612557625146748442727777708700536402411968592183field;
const LONGEST_KEY: field = 164896855619473139397950627859073771139928038759040443666983102106929910521field;
const BUSINESS: u8 = 1u8;
const PERSON: u8 = 2u8;

program test_kalux_names_v1.aleo {
    @test
    fn test_register_person() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::assert_person(ANA_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    fn test_register_business() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, BUSINESS, 7u8);
        let f2: Final = kalux_names_v1.aleo::assert_business(ACME_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    fn test_business_field_of_work_255() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, BUSINESS, 255u8);
        let f2: Final = kalux_names_v1.aleo::assert_business(ACME_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    fn test_valid_shapes() -> Final {
        // Digits, a hyphen inside, and the longest name, each by a different account.
        let f1: Final = kalux_names_v1.aleo::register(LONGEST, PERSON, 0u8);
        let f2: Final = kalux_party_names.aleo::register(ZERO_NINE, PERSON, 0u8);
        let f3: Final = kalux_names_v1.aleo::assert_person(LONGEST_KEY, std::ctx::addr());
        let f4: Final = kalux_names_v1.aleo::assert_person(ZERO_NINE_KEY, kalux_party_names.aleo);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    fn test_digit_inside() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(A1B, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::assert_person(A1B_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    fn test_two_accounts() -> Final {
        let f1: Final = kalux_party_names.aleo::register(BEA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::register(ANA, BUSINESS, 3u8);
        let f3: Final = kalux_names_v1.aleo::assert_person(BEA_KEY, kalux_party_names.aleo);
        let f4: Final = kalux_names_v1.aleo::assert_business(ANA_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    fn test_release_then_new_name() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::release();
        let f3: Final = kalux_names_v1.aleo::register(BEA, PERSON, 0u8);
        let f4: Final = kalux_names_v1.aleo::assert_person(BEA_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    fn test_release_and_take_back() -> Final {
        // Inside the hold, the account that released a name may take it back.
        let f1: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::release();
        let f3: Final = kalux_names_v1.aleo::register(ANA, PERSON, 0u8);
        let f4: Final = kalux_names_v1.aleo::assert_person(ANA_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    fn test_party_takes_back() -> Final {
        let f1: Final = kalux_party_names.aleo::register(ANA, BUSINESS, 9u8);
        let f2: Final = kalux_party_names.aleo::release();
        let f3: Final = kalux_party_names.aleo::register(ANA, BUSINESS, 9u8);
        let f4: Final = kalux_names_v1.aleo::assert_business(ANA_KEY, kalux_party_names.aleo);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @noupgrade
    constructor() {}
}
