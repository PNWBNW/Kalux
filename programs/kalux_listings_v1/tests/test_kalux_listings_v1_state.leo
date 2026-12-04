// Tests for kalux_listings_v1, part 3 of 3: calls that must fail because of who calls or what the
// chain holds (a person's name, someone else's name or listing, a withdrawn listing, the cap).
// Removed listings and the fee setting need the admin's functions and are in ../admin_tests/. The
// setup is described in test_kalux_listings_v1.leo; kalux_party_listings.aleo is the second
// account.
import kalux_names_v1.aleo;
import kalux_listings_v1.aleo;
import kalux_party_listings.aleo;

const ACME: field = 146820244811142296272462689field;
const RIVAL: field = 8026308904419223922field;
const BEA: field = 6382946field;

program test_kalux_listings_v1_state.aleo {

    @test
    @should_fail
    fn test_person_listing_fails() -> Final {
        // A person cannot publish a listing, even under the name it holds.
        let f1: Final = kalux_names_v1.aleo::register(BEA, 2u8, 0u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, BEA, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_unregistered_name_fails() -> Final {
        let f1: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_others_name_fails() -> Final {
        let f1: Final = kalux_party_listings.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_listings_v1.aleo::publish(1field, RIVAL, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_released_name_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_names_v1.aleo::release();
        let f3: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_duplicate_id_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_update_others_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_listings.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_listings.aleo::publish(1field, RIVAL, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_listings_v1.aleo::update(1field, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_withdraw_others_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_listings.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_listings.aleo::publish(1field, RIVAL, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_listings_v1.aleo::withdraw(1field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_update_withdrawn_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_listings_v1.aleo::withdraw(1field);
        let f4: Final = kalux_listings_v1.aleo::update(1field, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_withdraw_twice_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_listings_v1.aleo::withdraw(1field);
        let f4: Final = kalux_listings_v1.aleo::withdraw(1field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_withdraw_unknown_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::withdraw(1field);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_update_unknown_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::update(1field, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_update_after_release_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_listings_v1.aleo::update(1field, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_update_field_changed_fails() -> Final {
        // The business released its name and took it back in another field of work: the listing
        // is in field 7, so it cannot be updated (test_update_after_take_back is the control).
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_names_v1.aleo::register(ACME, 1u8, 8u8);
        let f5: Final = kalux_listings_v1.aleo::update(1field, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_withdraw_2nd_of_two_fails() -> Final {
        // With a second listing still listed, a second withdraw must fail on its status, not only
        // because the count would fall below 0 (test_withdraw_one_of_two is the control).
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_listings_v1.aleo::publish(2field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_listings_v1.aleo::withdraw(1field);
        let f5: Final = kalux_listings_v1.aleo::withdraw(1field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_over_the_cap_fails() -> Final {
        // A sixth listed listing over the default cap of 5 (test_up_to_the_cap is the control).
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f3: Final = kalux_listings_v1.aleo::publish(2field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f4: Final = kalux_listings_v1.aleo::publish(3field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f5: Final = kalux_listings_v1.aleo::publish(4field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f6: Final = kalux_listings_v1.aleo::publish(5field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        let f7: Final = kalux_listings_v1.aleo::publish(6field, ACME, true, kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] });
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); f7.run(); };
    }

    @noupgrade
    constructor() {}
}
