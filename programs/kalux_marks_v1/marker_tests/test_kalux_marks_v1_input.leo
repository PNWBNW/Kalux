// Tests for kalux_marks_v1: `mark`'s inputs. Each must-fail test makes the calls of the control
// above it with one input changed, and that input's rule is the only one that refuses it, except
// test_key_zero_fails and test_account_nobody_fails (see each). Runs only in run_tests.py's marker pass (set up as
// test_kalux_marks_v1_marker.leo says): a call this test program makes to `mark` is the admin's,
// DEV, added as a marker; the holder is this test program, holding acme-bakery as a business.
import kalux_names_v1.aleo;
import kalux_marks_v1.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;
const NOBODY: address = aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc;
// "acme-bakery.com", 15 bytes, packed.
const DOMAIN: [field; 9] = [568219563017521155689319463241212769field, 0field, 0field, 0field, 0field, 0field, 0field, 0field, 0field];
const NO_DOMAIN: [field; 9] = [0field; 9];
const ME: address = test_kalux_marks_v1_input.aleo;

program test_kalux_marks_v1_input.aleo {
    @test
    fn test_control_domain() -> Final {
        // The control: a domain check, 15 bytes, 365 days.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 1u8, 15u16, DOMAIN, 7field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).checks, 1u8);
        };
    }

    @test
    @should_fail
    fn test_key_zero_fails() -> Final {
        // The name check on chain would refuse this call as well: nobody can hold key 0 or have it
        // kept for them (kalux_names_v1 `reserve_for` refuses it). The assert in `mark` stays, in
        // case the names program changes.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(0field, ME, 1u8, 15u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_account_nobody_fails() -> Final {
        // The name check on chain would refuse this call as well: the zero address holds no name
        // and none can be kept for it. The assert in `mark` stays, in case the names program
        // changes.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, NOBODY, 1u8, 15u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_evidence_zero_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 1u8, 15u16, DOMAIN, 0field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_days_zero_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 1u8, 15u16, DOMAIN, 7field, 0u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_days_401_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 1u8, 15u16, DOMAIN, 7field, 401u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_domain_bit_no_domain_fails() -> Final {
        // Bit 1 with domain_len 0.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 1u8, 0u16, NO_DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_dns_bit_no_domain_fails() -> Final {
        // Bit 2 with domain_len 0.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 2u8, 0u16, NO_DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_domain_len_3_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 1u8, 3u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_domain_len_254_fails() -> Final {
        // All nine fields in use, one byte over.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 1u8, 254u16, [5field; 9], 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_domain_past_length_fails() -> Final {
        // 15 bytes need one field; the second is not 0.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 1u8, 15u16, [568219563017521155689319463241212769field, 1field, 0field, 0field, 0field, 0field, 0field, 0field, 0field], 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_domain_last_field_fails() -> Final {
        // 15 bytes; the ninth field is not 0.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 1u8, 15u16, [568219563017521155689319463241212769field, 0field, 0field, 0field, 0field, 0field, 0field, 0field, 1field], 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    fn test_control_register_only() -> Final {
        // The control: bit 8 alone, no domain.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 8u8, 0u16, NO_DOMAIN, 7field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).checks, 8u8);
        };
    }

    @test
    @should_fail
    fn test_checks_zero_fails() -> Final {
        // As test_control_register_only, with no bit set.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 0u8, 0u16, NO_DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_official_alone_fails() -> Final {
        // As test_control_register_only, with bit 4 alone: bit 4 needs bit 1 or 2.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 4u8, 0u16, NO_DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_official_register_fails() -> Final {
        // As test_control_register_only, with bit 4 added to bit 8: still no domain bit.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 12u8, 0u16, NO_DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_register_with_length_fails() -> Final {
        // domain_len 5 with checks 8 (no domain bit).
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 8u8, 5u16, NO_DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_register_with_domain_fails() -> Final {
        // checks 8, domain_len 0, a domain field set.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, ME, 8u8, 0u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @noupgrade
    constructor() {}
}
