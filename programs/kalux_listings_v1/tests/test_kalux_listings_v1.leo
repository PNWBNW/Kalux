// Tests for kalux_listings_v1, part 1 of 3: what must work, with what the directory holds read
// back from its mappings at the end of each test.
//
// How the tests are set up (programs/README.md, "Tests"):
//   - Every test starts from an empty ledger and runs as one transaction, so every call in a test
//     sees the same block height.
//   - The test program is the caller of every program it calls: the names it registers and the
//     listings it publishes belong to this test program's address (`std::ctx::addr()`).
//   - kalux_party_listings.aleo is a second account, with its own names and listings.
//   - The signer is the development account `leo test` uses by default, which also deploys the
//     program and so is its owner, the admin. The admin's functions accept only a direct call
//     from the owner, and here the test program is the caller, so they are refused (see
//     test_kalux_listings_v1_admin_check.leo). What they do is tested in ../admin_tests/.
//
// Names, as fields: acme-bakery 146820244811142296272462689 (a business in field of work 7 the
// test program registers), rival-co 8026308904419223922 (a business in field 3 the party
// registers). ACME_KEY is acme-bakery's key in kalux_names_v1, as @kalux/chain's nameKey computes
// it: `publish` computes the same key in its circuit.
import kalux_names_v1.aleo;
import kalux_listings_v1.aleo;
import kalux_party_listings.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const RIVAL: field = 8026308904419223922field;

program test_kalux_listings_v1.aleo {

    @test
    fn test_publish_update_withdraw() -> Final {
        let body: kalux_listings_v1.aleo::Body = kalux_listings_v1.aleo::Body { length: 100u16, words: [5field; 48] };
        let edited: kalux_listings_v1.aleo::Body = kalux_listings_v1.aleo::Body { length: 40u16, words: [6field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(11field, ACME, true, body);
        let f3: Final = kalux_listings_v1.aleo::update(11field, false, edited);
        let f4: Final = kalux_listings_v1.aleo::withdraw(11field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            let key: kalux_listings_v1.aleo::ListingKey = kalux_listings_v1.aleo::ListingKey { poster: std::ctx::addr(), id: 11field };
            let l: kalux_listings_v1.aleo::Listing = kalux_listings_v1.aleo::listings.get(key);
            let h: u32 = std::ctx::block_height();
            assert_eq(l.business, ACME);
            // The key publish computed is the one kalux_names_v1 stored the name under.
            assert_eq(l.business_key, ACME_KEY);
            assert_eq(l.poster, std::ctx::addr());
            // The field of work is the name's own, read from kalux_names_v1.
            assert_eq(l.field_of_work, 7u8);
            assert_eq(l.taking_clients, false);
            assert_eq(l.listed_at, h);
            assert_eq(l.updated_at, h);
            assert_eq(l.status, 2u8);
            assert_eq(kalux_listings_v1.aleo::bodies.get(key).length, 40u16);
            assert_eq(kalux_listings_v1.aleo::bodies.get(key).words[47u32], 6field);
            assert_eq(kalux_listings_v1.aleo::board_count.get(0u8), 1u32);
            assert_eq(kalux_listings_v1.aleo::board_at.get(0u32), key);
            assert_eq(kalux_listings_v1.aleo::field_count.get(7u8), 1u32);
            assert_eq(kalux_listings_v1.aleo::field_at.get(kalux_listings_v1.aleo::FieldSlot { field_of_work: 7u8, index: 0u32 }), key);
            assert_eq(kalux_listings_v1.aleo::open_count.get(std::ctx::addr()), 0u32);
        };
    }

    @test
    fn test_publish_reads_back() -> Final {
        let body: kalux_listings_v1.aleo::Body = kalux_listings_v1.aleo::Body { length: 1488u16, words: [7field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(12field, ACME, true, body);
        return final {
            f1.run(); f2.run();
            let key: kalux_listings_v1.aleo::ListingKey = kalux_listings_v1.aleo::ListingKey { poster: std::ctx::addr(), id: 12field };
            let l: kalux_listings_v1.aleo::Listing = kalux_listings_v1.aleo::listings.get(key);
            assert_eq(l.status, 1u8);
            assert_eq(l.taking_clients, true);
            assert_eq(kalux_listings_v1.aleo::bodies.get(key).length, 1488u16);
            assert_eq(kalux_listings_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_listings_v1.aleo::business_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_listings_v1.aleo::business_at.get(kalux_listings_v1.aleo::BusinessSlot { poster: std::ctx::addr(), index: 0u32 }), 12field);
        };
    }

    @test
    fn test_two_businesses_two_fields() -> Final {
        // The board indexes both; each field's index and each business's index holds only its own.
        let body: kalux_listings_v1.aleo::Body = kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_party_listings.aleo::register(RIVAL, 1u8, 3u8);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_listings.aleo::publish(21field, RIVAL, true, body);
        let f4: Final = kalux_listings_v1.aleo::publish(22field, ACME, true, body);
        let f5: Final = kalux_party_listings.aleo::publish(23field, RIVAL, false, body);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            let party: address = kalux_party_listings.aleo;
            assert_eq(kalux_listings_v1.aleo::board_count.get(0u8), 3u32);
            assert_eq(kalux_listings_v1.aleo::board_at.get(0u32), kalux_listings_v1.aleo::ListingKey { poster: party, id: 21field });
            assert_eq(kalux_listings_v1.aleo::board_at.get(1u32), kalux_listings_v1.aleo::ListingKey { poster: std::ctx::addr(), id: 22field });
            assert_eq(kalux_listings_v1.aleo::board_at.get(2u32), kalux_listings_v1.aleo::ListingKey { poster: party, id: 23field });
            assert_eq(kalux_listings_v1.aleo::field_count.get(3u8), 2u32);
            assert_eq(kalux_listings_v1.aleo::field_count.get(7u8), 1u32);
            assert_eq(kalux_listings_v1.aleo::field_at.get(kalux_listings_v1.aleo::FieldSlot { field_of_work: 3u8, index: 1u32 }), kalux_listings_v1.aleo::ListingKey { poster: party, id: 23field });
            assert_eq(kalux_listings_v1.aleo::field_at.get(kalux_listings_v1.aleo::FieldSlot { field_of_work: 7u8, index: 0u32 }), kalux_listings_v1.aleo::ListingKey { poster: std::ctx::addr(), id: 22field });
            assert_eq(kalux_listings_v1.aleo::business_count.get(party), 2u32);
            assert_eq(kalux_listings_v1.aleo::business_at.get(kalux_listings_v1.aleo::BusinessSlot { poster: party, index: 1u32 }), 23field);
            assert_eq(kalux_listings_v1.aleo::listings.get(kalux_listings_v1.aleo::ListingKey { poster: party, id: 21field }).field_of_work, 3u8);
            assert_eq(kalux_listings_v1.aleo::listings.get(kalux_listings_v1.aleo::ListingKey { poster: party, id: 23field }).taking_clients, false);
            assert_eq(kalux_listings_v1.aleo::open_count.get(party), 2u32);
        };
    }

    @test
    fn test_withdraw_after_release() -> Final {
        // A business that gave its name up can still withdraw what it published.
        let body: kalux_listings_v1.aleo::Body = kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(81field, ACME, true, body);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_listings_v1.aleo::withdraw(81field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_listings_v1.aleo::listings.get(kalux_listings_v1.aleo::ListingKey { poster: std::ctx::addr(), id: 81field }).status, 2u8);
        };
    }

    @test
    fn test_update_after_take_back() -> Final {
        // A business that releases its name and takes it back, in the same field, keeps its listings.
        let body: kalux_listings_v1.aleo::Body = kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(82field, ACME, true, body);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f5: Final = kalux_listings_v1.aleo::update(82field, false, body);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    fn test_hop_keeps_old() -> Final {
        // A known limit, recorded: a business that releases its name and takes it back in another
        // field of work, in one block, publishes in the new field while its old listing stays
        // listed under the old one. owner_of still names it, so a reader must also compare the
        // name's field in info with the listing's (programs/README.md, kalux_listings_v1).
        let body: kalux_listings_v1.aleo::Body = kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, body);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_names_v1.aleo::register(ACME, 1u8, 3u8);
        let f5: Final = kalux_listings_v1.aleo::publish(2field, ACME, true, body);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            let old: kalux_listings_v1.aleo::Listing = kalux_listings_v1.aleo::listings.get(kalux_listings_v1.aleo::ListingKey { poster: std::ctx::addr(), id: 1field });
            let new: kalux_listings_v1.aleo::Listing = kalux_listings_v1.aleo::listings.get(kalux_listings_v1.aleo::ListingKey { poster: std::ctx::addr(), id: 2field });
            assert_eq(old.status, 1u8);
            assert_eq(old.field_of_work, 7u8);
            assert_eq(new.field_of_work, 3u8);
            assert_eq(kalux_listings_v1.aleo::field_count.get(7u8), 1u32);
            assert_eq(kalux_listings_v1.aleo::field_count.get(3u8), 1u32);
            assert_eq(kalux_names_v1.aleo::owner_of.get(ACME_KEY), std::ctx::addr());
            assert_eq(kalux_names_v1.aleo::info.get(ACME_KEY).field_of_work, 3u8);
            assert_eq(kalux_listings_v1.aleo::open_count.get(std::ctx::addr()), 2u32);
        };
    }

    @test
    fn test_same_id_two_accounts() -> Final {
        // Ids are per account: the party and the test program both use id 1.
        let body: kalux_listings_v1.aleo::Body = kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_party_listings.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_listings.aleo::publish(1field, RIVAL, true, body);
        let f4: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, body);
        let f5: Final = kalux_listings_v1.aleo::withdraw(1field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_listings_v1.aleo::listings.get(kalux_listings_v1.aleo::ListingKey { poster: kalux_party_listings.aleo, id: 1field }).status, 1u8);
            assert_eq(kalux_listings_v1.aleo::listings.get(kalux_listings_v1.aleo::ListingKey { poster: std::ctx::addr(), id: 1field }).status, 2u8);
            assert_eq(kalux_listings_v1.aleo::open_count.get(kalux_party_listings.aleo), 1u32);
            assert_eq(kalux_listings_v1.aleo::open_count.get(std::ctx::addr()), 0u32);
        };
    }

    @test
    fn test_withdraw_one_of_two() -> Final {
        // The control for test_withdraw_2nd_of_two_fails: withdrawing one of two listed listings
        // leaves one counted.
        let body: kalux_listings_v1.aleo::Body = kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, body);
        let f3: Final = kalux_listings_v1.aleo::publish(2field, ACME, true, body);
        let f4: Final = kalux_listings_v1.aleo::withdraw(1field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_listings_v1.aleo::open_count.get(std::ctx::addr()), 1u32);
            assert_eq(kalux_listings_v1.aleo::listings.get(kalux_listings_v1.aleo::ListingKey { poster: std::ctx::addr(), id: 2field }).status, 1u8);
        };
    }

    @test
    fn test_up_to_the_cap() -> Final {
        // The control for test_over_the_cap_fails: five listed listings, the default cap, work, and
        // a withdrawn one does not count.
        let body: kalux_listings_v1.aleo::Body = kalux_listings_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f0: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f1: Final = kalux_listings_v1.aleo::publish(1field, ACME, true, body);
        let f2: Final = kalux_listings_v1.aleo::publish(2field, ACME, true, body);
        let f3: Final = kalux_listings_v1.aleo::publish(3field, ACME, true, body);
        let f4: Final = kalux_listings_v1.aleo::publish(4field, ACME, true, body);
        let f5: Final = kalux_listings_v1.aleo::publish(5field, ACME, true, body);
        let f6: Final = kalux_listings_v1.aleo::withdraw(3field);
        let f7: Final = kalux_listings_v1.aleo::publish(6field, ACME, true, body);
        return final {
            f0.run(); f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); f7.run();
            assert_eq(kalux_listings_v1.aleo::open_count.get(std::ctx::addr()), 5u32);
            assert_eq(kalux_listings_v1.aleo::business_count.get(std::ctx::addr()), 6u32);
        };
    }

    @noupgrade
    constructor() {}
}
