// Tests for kalux_marks_v1 as deployed: who may call.
//
// `add_marker` and `retire_marker` accept only a direct call from the program's owner; `mark`,
// `unmark` and `accept_mark` only a call in which the caller is the signer, an account signing
// for itself. In `leo test` every call comes from a program (this test program, or
// kalux_party_marks.aleo in the middle), and the signer, the development account, is the owner,
// so every one of those calls must be refused, as a program calling them on a real network would
// be, even in a transaction the admin or a marker signs.
//
// As deployed, nothing in a test can add a marker (that is the point), so no mark can exist here:
// the calls below that need a trusted marker or a mark would fail on-chain for that reason too.
// What makes each fail first is the caller check in its circuit, which runs before any on-chain
// code. The admin's check is on chain: `add_marker` here is refused by it alone, and
// `retire_marker` by it and, were it gone, by there being no marker to retire; the test that turns
// on `retire_marker`'s admin check alone, with a marker in place, is in ../marker_tests/
// (test_retire_via_party_fails). What the functions do once a call is let through is tested in
// ../admin_tests/ and ../marker_tests/ (programs/README.md, kalux_marks_v1, "How it is tested").
//
// `drop_mark` takes a call from any caller, program or account, for the name that caller holds;
// its refusals with no name and no mark are tested here.
//
// Names, as fields: acme-bakery 146820244811142296272462689, rival-co 8026308904419223922. Their
// keys are the ones @kalux/chain's nameKey computes.
import kalux_names_v1.aleo;
import kalux_marks_v1.aleo;
import kalux_party_marks.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const RIVAL: field = 8026308904419223922field;
const RIVAL_KEY: field = 155748720392144897384714475823178124972034088679780814881801352227313202747field;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;
// "acme-bakery.com", 15 bytes, packed.
const DOMAIN: [field; 9] = [568219563017521155689319463241212769field, 0field, 0field, 0field, 0field, 0field, 0field, 0field, 0field];

program test_kalux_marks_v1_check.aleo {

    // ---- The control ----

    @test
    fn test_signer_is_the_owner() -> Final {
        // The signer is the development account, the owner in the test copy; names register, so a
        // refusal below is not a broken setup.
        assert_eq(std::ctx::signer(), DEV);
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_marks.aleo::register(RIVAL, 1u8, 3u8);
        return final {
            f1.run(); f2.run();
            assert_eq(kalux_names_v1.aleo::name_of.get(std::ctx::addr()), ACME_KEY);
            assert_eq(kalux_names_v1.aleo::name_of.get(kalux_party_marks.aleo), RIVAL_KEY);
        };
    }

    // ---- The admin's functions, called by a program ----

    @test
    @should_fail
    fn test_add_by_program_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_add_via_party_fails() -> Final {
        let f1: Final = kalux_party_marks.aleo::add_marker(DEV);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_retire_by_program_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::retire_marker(DEV, 1u32);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_retire_via_party_fails() -> Final {
        let f1: Final = kalux_party_marks.aleo::retire_marker(DEV, 1u32);
        return final { f1.run(); };
    }

    // ---- A marker's functions, called by a program ----

    @test
    @should_fail
    fn test_mark_by_program_fails() -> Final {
        let f1: Final = kalux_party_marks.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_marks_v1.aleo::mark(RIVAL_KEY, kalux_party_marks.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_mark_via_party_fails() -> Final {
        // The signer is the owner, the account that would be a marker; the party is in the middle.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_marks.aleo::mark(ACME_KEY, std::ctx::addr(), 1u8, 15u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_unmark_by_program_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::unmark(ACME_KEY);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_unmark_via_party_fails() -> Final {
        let f1: Final = kalux_party_marks.aleo::unmark(ACME_KEY);
        return final { f1.run(); };
    }

    // ---- The holder's accept, called by a program ----

    @test
    @should_fail
    fn test_accept_by_program_fails() -> Final {
        // The test program holds a business name; a program can never accept a mark.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_accept_via_party_fails() -> Final {
        let f1: Final = kalux_party_marks.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_marks.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); };
    }

    // ---- drop_mark with nothing to drop ----

    @test
    @should_fail
    fn test_drop_without_name_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::drop_mark();
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_drop_without_mark_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_marks_v1.aleo::drop_mark();
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_drop_via_party_fails() -> Final {
        let f1: Final = kalux_party_marks.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_marks.aleo::drop_mark();
        return final { f1.run(); f2.run(); };
    }

    @noupgrade
    constructor() {}
}
