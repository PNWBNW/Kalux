// Tests for kalux_listings_v1, part 2 of 3: inputs that must fail. Each test registers a business
// name first, so the input under test is the only thing wrong. The setup is described in
// test_kalux_listings_v1.leo.
import kalux_names_v1.aleo;
import kalux_listings_v1.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
// acme-bakery with bit 250 set: the same 31 bytes, a different field.
const ACME_HIGH: field = 1809251394333065553493296640760748560207343510400780633361335892419915113313field;

program test_kalux_listings_v1_input.aleo {

    @test
    @should_fail
    fn test_zero_id_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(0field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_business_high_bits_fail() -> Final {
        // The same 31 bytes as a name the caller owns, with a bit set above them: refused.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME_HIGH, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_key_as_business_fails() -> Final {
        // publish takes the name, not its key: the key given as a name is hashed again and finds nothing.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME_KEY, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_zero_business_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, 0field, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_body_empty_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 0u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_body_too_long_fails() -> Final {
        // Malformed packed bytes: a length the 48 fields cannot hold.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 1489u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_body_most_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 65535u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_update_body_empty_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_listings_v1.aleo::update(1field, true, kalux_listings_v1.aleo::Body { length: 0u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_body_too_long_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_listings_v1.aleo::update(1field, true, kalux_listings_v1.aleo::Body { length: 1489u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @noupgrade
    constructor() {}
}
