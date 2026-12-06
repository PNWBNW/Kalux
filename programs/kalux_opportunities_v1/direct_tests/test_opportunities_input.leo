// Tests for kalux_opportunities_v1: `post` inputs that must fail. Each test registers a business
// name first and makes the call of test_control_posts (or test_control_value_shown) with one
// thing changed, so the input under test is the only thing wrong.
// The setup, and why this folder runs only through programs/run_tests.py, is described in
// test_opportunities.leo.
import kalux_names_v1.aleo;
import kalux_opportunities_v1.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
// acme-bakery with bit 250 set: the same 31 bytes, a different field.
const ACME_HIGH: field = 1809251394333065553493296640760748560207343510400780633361335892419915113313field;
const KEY: [field; 2] = [2field, 0field];
// The last block a call may land in: as late as a u32 goes, so no test here is refused for it.
const LATEST: u32 = 4294967295u32;

// An ML-KEM-768 encapsulation key's shape: algorithm 1, 1,184 bytes. The words are opaque to the program.
fn kem() -> kalux_opportunities_v1.aleo::ResponseKem {
    return kalux_opportunities_v1.aleo::ResponseKem { alg: 1u8, length: 1184u16, words: [5field; 51] };
}

// Subcontracting, offered, on site, no value shown.
fn plain() -> kalux_opportunities_v1.aleo::Facts {
    return kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 1u8, value_type: 0u8, currency: 0u8, value_min: 0u64, value_max: 0u64 };
}

fn words() -> kalux_opportunities_v1.aleo::Body {
    return kalux_opportunities_v1.aleo::Body { length: 9u16, words: [1field; 48] };
}

program test_opportunities_input.aleo {

    @test
    fn test_control_posts() -> Final {
        // The control: the call every test below makes, with nothing wrong, works.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run();
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).status, 1u8);
        };
    }

    @test
    fn test_control_value_shown() -> Final {
        // The control for the value tests: a value shown in US dollars (currency 1), 5 to 9 cents.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 1u8, value_type: 1u8, currency: 1u8, value_min: 5u64, value_max: 9u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run();
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).currency, 1u8);
        };
    }

    @test
    @should_fail
    fn test_zero_id_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(0field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_business_high_bits_fail() -> Final {
        // The same 31 bytes as a name the caller owns, with a bit set above them: refused, so an
        // opportunity's business is always exactly the field that was registered.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME_HIGH, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_key_as_business_fails() -> Final {
        // post takes the name, not its key: the key given as a name is hashed again and finds
        // nothing.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME_KEY, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_zero_business_fails() -> Final {
        // No name is the field 0, so its key finds nothing where the name is read. It shows the
        // outcome only: the program has no check of its own for a zero business.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, 0field, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kind_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 0u8, direction: 1u8, place: 1u8, value_type: 0u8, currency: 0u8, value_min: 0u64, value_max: 0u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_kind_six_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 6u8, direction: 1u8, place: 1u8, value_type: 0u8, currency: 0u8, value_min: 0u64, value_max: 0u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_direction_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 0u8, place: 1u8, value_type: 0u8, currency: 0u8, value_min: 0u64, value_max: 0u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_direction_three_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 3u8, place: 1u8, value_type: 0u8, currency: 0u8, value_min: 0u64, value_max: 0u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_place_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 0u8, value_type: 0u8, currency: 0u8, value_min: 0u64, value_max: 0u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_place_four_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 4u8, value_type: 0u8, currency: 0u8, value_min: 0u64, value_max: 0u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_hidden_value_min_fails() -> Final {
        // No value shown (type 0), yet a lowest amount.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 1u8, value_type: 0u8, currency: 0u8, value_min: 1u64, value_max: 0u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_hidden_value_max_fails() -> Final {
        // No value shown (type 0), yet a highest amount.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 1u8, value_type: 0u8, currency: 0u8, value_min: 0u64, value_max: 1u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_hidden_currency_fails() -> Final {
        // No value shown (type 0), yet a currency: currency must be 0 when the type is 0.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 1u8, value_type: 0u8, currency: 1u8, value_min: 0u64, value_max: 0u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_shown_no_currency_fails() -> Final {
        // A value shown with currency 0.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 1u8, value_type: 1u8, currency: 0u8, value_min: 5u64, value_max: 9u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_currency_two_fails() -> Final {
        // Currency 2 (USDCx) is held: not accepted until an upgrade widens the check.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 1u8, value_type: 1u8, currency: 2u8, value_min: 5u64, value_max: 9u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_currency_three_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 1u8, value_type: 1u8, currency: 3u8, value_min: 5u64, value_max: 9u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_currency_max_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 1u8, value_type: 1u8, currency: 255u8, value_min: 5u64, value_max: 9u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_hidden_currency_two_fails() -> Final {
        // No value shown, with a held currency.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 1u8, value_type: 0u8, currency: 2u8, value_min: 0u64, value_max: 0u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_value_type_six_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 1u8, value_type: 6u8, currency: 1u8, value_min: 5u64, value_max: 9u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_value_backwards_fails() -> Final {
        // The highest amount below the lowest.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 1u8, value_type: 1u8, currency: 1u8, value_min: 9u64, value_max: 5u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_shown_value_zero_fails() -> Final {
        // A value shown whose highest amount is 0.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, kalux_opportunities_v1.aleo::Facts { kind: 1u8, direction: 1u8, place: 1u8, value_type: 1u8, currency: 1u8, value_min: 0u64, value_max: 0u64 }, KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_days_zero_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 0u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_days_beyond_limit_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 31u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_body_empty_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, kalux_opportunities_v1.aleo::Body { length: 0u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_body_too_long_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, kalux_opportunities_v1.aleo::Body { length: 1489u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @noupgrade
    constructor() {}
}
