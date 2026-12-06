// Tests for kalux_opportunities_v1 as deployed: the committed program, no line changed.
//
// `post` and `update` take only a direct call from the signing account
// (`assert_eq(std::ctx::caller(), std::ctx::signer());`), and in `leo test` every call comes from
// a test program, never from an account. So as deployed every post and update made here must be
// refused, from this test program and through kalux_party_opportunities.aleo in the middle.
// What `post`, `update` and `close` do is tested in ../direct_tests/, against a copy in which the
// test programs stand in for the signing account, and `leo run` shows the committed program
// taking a direct call (programs/run_tests.py, pass 5; programs/README.md, "Tests").
//
// The admin's functions (remove, set_open_cap, set_opportunity_fee) accept only a direct call
// from the program's owner: here the owner signs and a program calls, so each must be refused.
//
// A must-fail test only says that something failed. Each one here makes the calls of a test
// that works in ../direct_tests/ or ../admin_tests/, where the one line is changed.
import kalux_names_v1.aleo;
import kalux_opportunities_v1.aleo;
import kalux_party_opportunities.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const RIVAL: field = 8026308904419223922field;
const KEY: [field; 2] = [2field, 0field];
// The last block a call may land in: as late as a u32 goes, so no test here is refused for it.
const LATEST: u32 = 4294967295u32;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;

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

program test_opportunities_deployed.aleo {

    // ---- What works as deployed ----

    // The control for everything below: the signer is the development account (the owner in the
    // copy the tests run against), the test program registers its business name, and nothing has
    // been posted.
    @test
    fn test_registered_none_posted() -> Final {
        assert_eq(std::ctx::signer(), DEV);
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        return final {
            f1.run();
            assert_eq(kalux_names_v1.aleo::owner_of.get(ACME_KEY), std::ctx::addr());
            assert(!kalux_opportunities_v1.aleo::opportunities.contains(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }));
            assert(!kalux_opportunities_v1.aleo::board_count.contains(0u8));
            assert(!kalux_opportunities_v1.aleo::open_count.contains(std::ctx::addr()));
        };
    }

    // ---- `post` and `update` take only a direct call from the signer ----

    @test
    @should_fail
    fn test_post_by_program_fails() -> Final {
        // The calls of test_control_posts (../direct_tests/test_opportunities_input.leo), which work
        // when the test program stands in for the signer. Here it does not: the caller is this
        // program, the signer is the development account.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_post_via_party_fails() -> Final {
        // A program in the middle that owns the business name it posts under: refused, so no program
        // can be a poster.
        let f1: Final = kalux_party_opportunities.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_opportunities.aleo::post(1field, RIVAL, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_post_ours_via_party_fails() -> Final {
        // A program in the middle posting under the name of the program that calls it.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_opportunities.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_update_by_program_fails() -> Final {
        // Refused in the circuit, before the chain is asked whether there is anything to update
        // (`leo run` shows which check refuses: programs/README.md, "Tests").
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::update(1field, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_update_via_party_fails() -> Final {
        let f1: Final = kalux_party_opportunities.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_opportunities.aleo::update(1field, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final { f1.run(); f2.run(); };
    }

    // ---- `close`: nothing to close ----

    @test
    @should_fail
    fn test_close_unknown_fails() -> Final {
        // close takes any caller, and no program can have posted, so a program finds nothing.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::close(1field, LATEST);
        return final { f1.run(); f2.run(); };
    }

    // ---- The admin's functions take only a direct call from the owner ----

    @test
    @should_fail
    fn test_open_cap_by_program_fails() -> Final {
        let f1: Final = kalux_opportunities_v1.aleo::set_open_cap(5u64);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_open_cap_via_party_fails() -> Final {
        let f1: Final = kalux_party_opportunities.aleo::set_open_cap(5u64);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_fee_by_program_fails() -> Final {
        let f1: Final = kalux_opportunities_v1.aleo::set_opportunity_fee(0u64);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_fee_via_party_fails() -> Final {
        let f1: Final = kalux_party_opportunities.aleo::set_opportunity_fee(1u64);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_remove_by_program_fails() -> Final {
        // As deployed nothing can be posted from a test, so there is nothing to remove either; the
        // same call with an opportunity there is in ../direct_tests/test_opportunities_admin_check.leo.
        let f1: Final = kalux_opportunities_v1.aleo::remove(std::ctx::addr(), 1field);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_remove_via_party_fails() -> Final {
        let f1: Final = kalux_party_opportunities.aleo::remove(std::ctx::addr(), 1field);
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
