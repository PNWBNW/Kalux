// Tests for kalux_listings_v1 signed by an account that is not the admin. programs/run_tests.py
// makes a throwaway account for each run and writes its private key in place of
// OTHER_SIGNER_PRIVATE_KEY in a temporary copy of this file; no key is kept in the repository.
// Run `leo test` in the program folder directly and this file is not part of it.
//
// The admin's functions refuse this signer's calls twice over: they come from a program, and the
// signer is not the program's owner (programs/README.md, "The admin").
import kalux_names_v1.aleo;
import kalux_listings_v1.aleo;

const ACME: field = 146820244811142296272462689field;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;

program test_kalux_listings_v1_signer.aleo {
    // The control: this signer is someone else, and publishing and withdrawing work for them as for anyone.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    fn test_other_signer_publishes() -> Final {
        assert_neq(std::ctx::signer(), DEV);
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_listings_v1.aleo::withdraw(1field);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_remove_not_admin_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_listings_v1.aleo::remove(std::ctx::addr(), 1field);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_open_cap_not_admin_fails() -> Final {
        let f1: Final = kalux_listings_v1.aleo::set_open_cap(5u64);
        return final { f1.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_fee_not_admin_fails() -> Final {
        let f1: Final = kalux_listings_v1.aleo::set_listing_fee(0u64);
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
