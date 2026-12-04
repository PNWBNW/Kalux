// Tests for kalux_listings_v1: what the admin's functions do (remove, set_open_cap,
// set_listing_fee), and what the directory does once they have run.
//
// These run only through programs/run_tests.py, against a temporary copy of the program in which
// the admin check reads the signer instead of the caller: the one line
// `let admin_caller: address = std::ctx::caller();` in each admin function becomes
// `std::ctx::signer()`. The runner fails unless it changes exactly that line, once in each of the
// three admin functions. Here the signer, the development account, is the program's owner, so the
// check passes and the rest of each function runs as deployed.
//
// The real check (caller, not signer) is tested in ../tests/test_kalux_listings_v1_check.leo
// and ../signer_tests/. Setup otherwise as in ../tests/test_kalux_listings_v1.leo.
import kalux_names_v1.aleo;
import kalux_listings_v1.aleo;
import kalux_party_listings.aleo;

const ACME: field = 146820244811142296272462689field;
const RIVAL: field = 8026308904419223922field;

program test_kalux_listings_v1_admin.aleo {

    // ---- What must work ----

    @test
    fn test_withdraw_frees_a_place() -> Final {
        let f1: Final = kalux_listings_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_listings_v1.aleo::withdraw(1field);
        let f5: Final = kalux_listings_v1.aleo::publish(2field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_listings_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_listings_v1.aleo::settings.get(0u8), 1u64);
        };
    }

    @test
    fn test_remove_frees_a_place() -> Final {
        let f1: Final = kalux_listings_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_listings_v1.aleo::remove(std::ctx::addr(), 1field);
        let f5: Final = kalux_listings_v1.aleo::publish(2field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_listings_v1.aleo::listings.get(kalux_listings_v1.aleo::ListingKey { poster: std::ctx::addr(), id: 1field }).status, 3u8);
            assert_eq(kalux_listings_v1.aleo::listings.get(kalux_listings_v1.aleo::ListingKey { poster: std::ctx::addr(), id: 2field }).status, 1u8);
            assert_eq(kalux_listings_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
        };
    }

    @test
    fn test_remove_withdrawn() -> Final {
        // Removing a withdrawn listing hides it and leaves the count alone.
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_listings_v1.aleo::publish(2field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_listings_v1.aleo::withdraw(1field);
        let f5: Final = kalux_listings_v1.aleo::remove(std::ctx::addr(), 1field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_listings_v1.aleo::listings.get(kalux_listings_v1.aleo::ListingKey { poster: std::ctx::addr(), id: 1field }).status, 3u8);
            assert_eq(kalux_listings_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
        };
    }

    @test
    fn test_remove_someone_elses() -> Final {
        let f1: Final = kalux_party_listings.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_party_listings.aleo::publish(5field, RIVAL, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_listings_v1.aleo::remove(kalux_party_listings.aleo, 5field);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_listings_v1.aleo::listings.get(kalux_listings_v1.aleo::ListingKey { poster: kalux_party_listings.aleo, id: 5field }).status, 3u8);
            assert_eq(kalux_listings_v1.aleo::open_count.get(kalux_party_listings.aleo), 0u32);
        };
    }

    @test
    fn test_cap_raised() -> Final {
        let f1: Final = kalux_listings_v1.aleo::set_open_cap(100u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_listings_v1.aleo::publish(2field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f5: Final = kalux_listings_v1.aleo::publish(3field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f6: Final = kalux_listings_v1.aleo::publish(4field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f7: Final = kalux_listings_v1.aleo::publish(5field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f8: Final = kalux_listings_v1.aleo::publish(6field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); f7.run(); f8.run();
            assert_eq(kalux_listings_v1.aleo::open_count.get(std::ctx::addr()), 6u32);
            assert_eq(kalux_listings_v1.aleo::settings.get(0u8), 100u64);
        };
    }

    @test
    fn test_fee_back_to_zero() -> Final {
        let f1: Final = kalux_listings_v1.aleo::set_listing_fee(5u64);
        let f2: Final = kalux_listings_v1.aleo::set_listing_fee(0u64);
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_listings_v1.aleo::settings.get(1u8), 0u64);
        };
    }

    // ---- What must fail ----

    @test
    @should_fail
    fn test_cap_zero_fails() -> Final {
        let f1: Final = kalux_listings_v1.aleo::set_open_cap(0u64);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_cap_over_fails() -> Final {
        let f1: Final = kalux_listings_v1.aleo::set_open_cap(101u64);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_over_a_lowered_cap_fails() -> Final {
        let f1: Final = kalux_listings_v1.aleo::set_open_cap(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_listings_v1.aleo::publish(2field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_fee_stops_publishing_fails() -> Final {
        let f1: Final = kalux_listings_v1.aleo::set_listing_fee(1u64);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_remove_twice_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_listings_v1.aleo::remove(std::ctx::addr(), 1field);
        let f4: Final = kalux_listings_v1.aleo::remove(std::ctx::addr(), 1field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_remove_unknown_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::remove(std::ctx::addr(), 1field);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_update_removed_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_listings_v1.aleo::remove(std::ctx::addr(), 1field);
        let f4: Final = kalux_listings_v1.aleo::update(1field, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_withdraw_removed_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_listings_v1.aleo::remove(std::ctx::addr(), 1field);
        let f4: Final = kalux_listings_v1.aleo::withdraw(1field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @noupgrade
    constructor() {}
}
