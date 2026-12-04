// Tests for kalux_names_v1: a name's key. The program computes it in the circuit of `register`;
// the app computes it in the browser (@kalux/chain, nameKey in packages/chain/src/programs/
// name_key.ts). The vectors below were computed in TypeScript, and the same values are asserted in
// packages/chain/src/programs/name_key.test.ts, so the two can never drift apart silently.
//
//   key = the first 31 bytes of SHA3-256( "KALUX::NAME_KEY::v1" || the name's 31 bytes ),
//         read as a little-endian unsigned integer
//
// Each passing test registers one name and then asserts it by its key: `assert_person` reads
// `owner_of[key]` and `info[key]`, so it passes only when `register` stored the name under exactly
// that key.
//
// There is no test that registers a name under a key that is not its hash, because there is no
// way to write one: `register` takes the name, not a key, and computes the key itself in the same
// proof that checks the name. The must-fail tests below show the nearest thing: after registering
// a name, the name's raw field and another name's key both find nothing.
import kalux_names_v1.aleo;
import kalux_party_names.aleo;

// "abc": the shortest kind of name (3 characters).
const ABC: field = 6513249field;
const ABC_KEY: field = 347245478966234107304975183624799480131000846743421429385827536751456574004field;
// "a-1": a hyphen and a digit.
const A_1: field = 3222881field;
const A_1_KEY: field = 154679206762325039943682369285127873495408926610618294606152705234107483371field;
// "0-9": digits only, and a hyphen.
const ZERO_NINE: field = 3747120field;
const ZERO_NINE_KEY: field = 214040788919572574623567414612557625146748442727777708700536402411968592183field;
// "7-eleven-store-24": hyphens and digits, 17 characters.
const SEVEN: field = 17761380190626554071824249623570817559863field;
const SEVEN_KEY: field = 248093083525549397699280019096430763078575746072095722131979399021281710670field;
// 31 x's: the longest name.
const LONGEST: field = 212853105215654770999211369501264536494981589458898095660767617661605017720field;
const LONGEST_KEY: field = 164896855619473139397950627859073771139928038759040443666983102106929910521field;
// "kalux"
const KALUX: field = 517366112619field;
const KALUX_KEY: field = 76993510506104957914822134448200441275707179168022897948396624213565469632field;
// "bea"
const BEA_KEY: field = 324185765183191368446148076538054147398865509453594045379850273163336482422field;
const BUSINESS: u8 = 1u8;
const PERSON: u8 = 2u8;

program test_kalux_names_v1_keys.aleo {
    @test
    fn test_key_abc() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ABC, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::assert_person(ABC_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    fn test_key_hyphen_digit() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(A_1, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::assert_person(A_1_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    fn test_key_digits() -> Final {
        let f1: Final = kalux_party_names.aleo::register(ZERO_NINE, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::assert_person(ZERO_NINE_KEY, kalux_party_names.aleo);
        return final { f1.run(); f2.run(); };
    }

    @test
    fn test_key_hyphens_and_digits() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(SEVEN, BUSINESS, 12u8);
        let f2: Final = kalux_names_v1.aleo::assert_business(SEVEN_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    fn test_key_31_characters() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(LONGEST, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::assert_person(LONGEST_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    fn test_key_kalux() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(KALUX, BUSINESS, 1u8);
        let f2: Final = kalux_names_v1.aleo::assert_business(KALUX_KEY, std::ctx::addr());
        return final {
            f1.run(); f2.run();
            // name_of holds the key, never the name.
            assert_eq(kalux_names_v1.aleo::name_of.get(std::ctx::addr()), KALUX_KEY);
            assert(!kalux_names_v1.aleo::owner_of.contains(KALUX));
        };
    }

    @test
    @should_fail
    fn test_raw_name_not_key_fails() -> Final {
        // The name's own field is not a key: nothing is stored under it.
        let f1: Final = kalux_names_v1.aleo::register(KALUX, BUSINESS, 1u8);
        let f2: Final = kalux_names_v1.aleo::assert_business(KALUX, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_other_key_fails() -> Final {
        // Registering abc stores it under abc's key only, not under bea's.
        let f1: Final = kalux_names_v1.aleo::register(ABC, PERSON, 0u8);
        let f2: Final = kalux_names_v1.aleo::assert_person(BEA_KEY, std::ctx::addr());
        return final { f1.run(); f2.run(); };
    }

    @noupgrade
    constructor() {}
}
