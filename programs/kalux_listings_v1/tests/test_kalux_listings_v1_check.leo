// Tests for kalux_listings_v1: the admin check. The admin's functions (remove, set_open_cap,
// set_listing_fee) accept only a direct call from the program's owner. Here the signer is the
// development account `leo test` uses by default, which deploys the program and so is its owner,
// and every call still comes from a program (this test program, or kalux_party_listings.aleo in
// the middle), so every call must be refused.
//
// The other side, a direct call from the owner that works, cannot be made from `leo test`. What the
// admin's functions do once the check passes is tested in ../admin_tests/ (programs/README.md,
// "The admin").
import kalux_names_v1.aleo;
import kalux_listings_v1.aleo;
import kalux_party_listings.aleo;

const ACME: field = 146820244811142296272462689field;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;

program test_kalux_listings_v1_check.aleo {
    // The control: the signer is the program's owner, and the listing that
    // test_remove_by_program_fails tries to remove exists.
    @test
    fn test_signer_is_the_owner() -> Final {
        assert_eq(std::ctx::signer(), DEV);
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_remove_by_program_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_listings_v1.aleo::remove(std::ctx::addr(), 1field);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_open_cap_by_program_fails() -> Final {
        let f1: Final = kalux_listings_v1.aleo::set_open_cap(5u64);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_fee_by_program_fails() -> Final {
        let f1: Final = kalux_listings_v1.aleo::set_listing_fee(0u64);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_fee_via_party_fails() -> Final {
        // A program in the middle, in a transaction the owner signs, setting a fee that would stop
        // every new listing.
        let f1: Final = kalux_party_listings.aleo::set_listing_fee(1u64);
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
