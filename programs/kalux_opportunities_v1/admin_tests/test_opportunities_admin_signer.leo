// Tests for kalux_opportunities_v1: the admin's functions refuse a signer who is not the
// program's owner. programs/run_tests.py makes a throwaway account for each run and writes its
// private key in place of OTHER_SIGNER_PRIVATE_KEY in a temporary copy of this file; no key is
// kept in the repository.
//
// This file runs in the admin pass (test_opportunities_admin.leo says what differs in its copy):
// there the admin check reads the signer, so who signs is what decides. Each must-fail test has
// a control just above it that makes the same calls signed by the development account, the
// program's owner in the copy, and works. The only difference between the two is the signer. In
// ../direct_tests/ the same calls would be refused whoever signs, because there the check reads
// the caller, which is a test program.
import kalux_names_v1.aleo;
import kalux_opportunities_v1.aleo;

const ACME: field = 146820244811142296272462689field;
const KEY: [field; 2] = [2field, 0field];
// The last block a call may land in: as late as a u32 goes, so no test here is refused for it.
const LATEST: u32 = 4294967295u32;
// The development account `leo test` signs with by default: the program's owner in the copy.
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

program test_opportunities_admin_signer.aleo {

    // The other signer is someone else, and posts and closes in this pass as anyone does, so the
    // refusals below are not a post that failed.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    fn test_other_signer_posts_here() -> Final {
        assert_neq(std::ctx::signer(), DEV);
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::close(1field, LATEST);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // ---- remove ----

    @test
    fn test_remove_as_owner_works() -> Final {
        assert_eq(std::ctx::signer(), DEV);
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::remove(std::ctx::addr(), 1field);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_opportunities_v1.aleo::opportunities.get(kalux_opportunities_v1.aleo::OpportunityKey { poster: std::ctx::addr(), id: 1field }).status, 3u8);
        };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_remove_not_admin_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_opportunities_v1.aleo::post(1field, ACME, 7u8, plain(), KEY, kem(), 5u8, words(), LATEST);
        let f3: Final = kalux_opportunities_v1.aleo::remove(std::ctx::addr(), 1field);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // ---- set_open_cap ----

    @test
    fn test_open_cap_as_owner_works() -> Final {
        assert_eq(std::ctx::signer(), DEV);
        let f1: Final = kalux_opportunities_v1.aleo::set_open_cap(5u64);
        return final {
            f1.run();
            assert_eq(kalux_opportunities_v1.aleo::settings.get(0u8), 5u64);
        };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_open_cap_not_admin_fails() -> Final {
        let f1: Final = kalux_opportunities_v1.aleo::set_open_cap(5u64);
        return final { f1.run(); };
    }

    // ---- set_opportunity_fee ----

    @test
    fn test_fee_as_owner_works() -> Final {
        assert_eq(std::ctx::signer(), DEV);
        let f1: Final = kalux_opportunities_v1.aleo::set_opportunity_fee(0u64);
        return final {
            f1.run();
            assert_eq(kalux_opportunities_v1.aleo::settings.get(1u8), 0u64);
        };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_fee_not_admin_fails() -> Final {
        let f1: Final = kalux_opportunities_v1.aleo::set_opportunity_fee(0u64);
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
