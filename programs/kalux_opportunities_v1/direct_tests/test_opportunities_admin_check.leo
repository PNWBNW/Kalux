// Tests for kalux_opportunities_v1: the admin check. The admin's functions (remove,
// set_open_cap, set_opportunity_fee) accept only a direct call from the program's owner. Here
// the signer is the development account `leo test` uses by default, which deploys the program
// and so is its owner, and every call still comes from a program (this test program, or
// kalux_party_opportunities.aleo in the middle), so every call must be refused. That is the case
// of a transaction the admin signs for some other program which then calls into this one.
//
// This file is in direct_tests/ so that the opportunity `remove` is asked to remove exists: the
// admin functions' own lines are as committed in this pass (only `post` and `update` get the
// stand-in). The same refusals against the committed program, nothing changed, are in
// ../tests/test_opportunities_deployed.leo. The other side, a direct call from the owner that
// works, cannot be made from `leo test`; what the admin's functions do once the check passes is
// tested in ../admin_tests/.
// The setup, and why this folder runs only through programs/run_tests.py, is described in
// test_opportunities.leo.
import kalux_names_v1.aleo;
import kalux_opportunities_v1.aleo;
import kalux_party_opportunities.aleo;

const ACME: field = 146820244811142296272462689field;
const KEY: [field; 2] = [2field, 0field];
// The last block a post may land in: as late as a u32 goes, so no test here is refused for it.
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

program test_opportunities_admin_check.aleo {

    // The control: the signer of these tests is the development account, the address the
    // constructor's @admin annotation names in the copy, so the program's owner, and the
    // opportunity that test_remove_by_program_fails tries to remove exists.
    @test
    fn test_signer_is_the_owner() -> Final {
        assert_eq(std::ctx::signer(), DEV);
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        return final {
            f1.run(); f2.run();
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).status, 1u8);
        };
    }

    @test
    @should_fail
    fn test_remove_by_program_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::remove(std::ctx::addr(), 1field);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_remove_via_party_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_party_opportunities.aleo::remove(std::ctx::addr(), 1field);
        return final { f1.run(); f2.run(); f3.run(); };
    }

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
        // A harmless-looking program in the middle, in a transaction the owner signs, setting a
        // fee that would stop every new opportunity.
        let f1: Final = kalux_party_opportunities.aleo::set_opportunity_fee(1u64);
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
