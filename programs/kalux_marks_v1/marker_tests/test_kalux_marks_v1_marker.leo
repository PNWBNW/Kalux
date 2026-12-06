// Tests for kalux_marks_v1: what `mark` does, and what it refuses on chain. Ending a mark is in
// test_kalux_marks_v1_ends.leo, the holder's functions in test_kalux_marks_v1_holder.leo, `mark`'s
// inputs in test_kalux_marks_v1_input.leo (a test program holds at most 31 test functions).
//
// These run only through programs/run_tests.py's marker pass, against a temporary copy in which
// (programs/README.md, kalux_marks_v1, "How it is tested"):
//   - the admin check reads the signer for a call a test program of marker_tests/ makes itself
//     (in kalux_names_v1, for every call, as in the admin pass), so these tests can add and
//     retire markers and call `reserve_for`; an admin call sent through kalux_party_marks keeps
//     that program as its caller, and must be refused;
//   - `let marker_caller: address = std::ctx::caller();` reads the signer when the caller is one
//     of the test programs of marker_tests/, so a call this test program makes is the
//     development account's own, the admin's; a call made through kalux_party_marks or
//     kalux_party_marks_two is that program's, standing in for two marker accounts that are not
//     the admin;
//   - the caller checks of `mark`, `unmark` (`assert_eq(marker_caller, std::ctx::signer());`) and
//     `accept_mark` (`assert_eq(holder, std::ctx::signer());`) also let those stand-ins through.
// Everything else runs as deployed.
//
// Accounts: DEV, the signer, is the admin, and a marker once it adds itself; this test program
// holds acme-bakery (a business) and is the usual holder; kalux_party_marks (PARTY) and
// kalux_party_marks_two (TWO) are markers the admin adds, and hold rival-co and joes-plumbing.
// Each test is one transaction at one height (programs/README.md, "Tests").
//
// Names, as fields, and their keys as @kalux/chain's nameKey computes them.
import kalux_names_v1.aleo;
import kalux_marks_v1.aleo;
import kalux_party_marks.aleo;
import kalux_party_marks_two.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const RIVAL: field = 8026308904419223922field;
const RIVAL_KEY: field = 155748720392144897384714475823178124972034088679780814881801352227313202747field;
const JOES: field = 8194671492071705952158103203690field;
const JOES_KEY: field = 50271116626347687616839476132596795981958968048717057717207248122204960049field;
const BEA: field = 6382946field;
const BEA_KEY: field = 324185765183191368446148076538054147398865509453594045379850273163336482422field;
const KALUX: field = 517366112619field;
const KALUX_KEY: field = 76993510506104957914822134448200441275707179168022897948396624213565469632field;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;
const NOBODY: address = aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc;
const NEVER: u32 = 4294967295u32;
const DAY: u32 = 28800u32;
// "acme-bakery.com", 15 bytes, packed.
const DOMAIN: [field; 9] = [568219563017521155689319463241212769field, 0field, 0field, 0field, 0field, 0field, 0field, 0field, 0field];
const NO_DOMAIN: [field; 9] = [0field; 9];

program test_kalux_marks_v1_marker.aleo {

    // ---- mark: what must work ----

    @test
    fn test_mark_held() -> Final {
        // The admin, added as a marker, marks the test program's business name; every field reads
        // back.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run();
            let h: u32 = std::ctx::block_height();
            let m: kalux_marks_v1.aleo::Mark = kalux_marks_v1.aleo::marks.get(ACME_KEY);
            assert_eq(m.holder, std::ctx::addr());
            assert_eq(m.by, DEV);
            assert_eq(m.checks, 1u8);
            assert_eq(m.domain_len, 15u16);
            assert_eq(m.domain[0u32], DOMAIN[0u32]);
            assert_eq(m.domain[8u32], 0field);
            assert_eq(m.evidence, 7field);
            assert_eq(m.marked_at, h);
            assert_eq(m.expires_at, h + 365u32 * DAY);
            assert_eq(m.accepted_at, 0u32);
            assert_eq(m.ended_at, 0u32);
            assert_eq(m.ended_by, NOBODY);
        };
    }

    @test
    fn test_mark_by_other_marker() -> Final {
        // A marker that is not the admin.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 3u8, 15u16, DOMAIN, 7field, 1u16);
        return final {
            f1.run(); f2.run(); f3.run();
            let m: kalux_marks_v1.aleo::Mark = kalux_marks_v1.aleo::marks.get(ACME_KEY);
            assert_eq(m.by, kalux_party_marks.aleo);
            assert_eq(m.holder, std::ctx::addr());
            assert_eq(m.checks, 3u8);
            assert_eq(m.expires_at, std::ctx::block_height() + DAY);
        };
    }

    @test
    fn test_mark_400_days() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 5u8, 15u16, DOMAIN, 7field, 400u16);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).expires_at, std::ctx::block_height() + 400u32 * DAY);
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).checks, 5u8);
        };
    }

    @test
    fn test_mark_register_only() -> Final {
        // Bit 8 alone, with no domain.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 8u8, 0u16, NO_DOMAIN, 7field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).checks, 8u8);
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).domain_len, 0u16);
        };
    }

    @test
    fn test_mark_unnamed_bit() -> Final {
        // Bit 16, which the program does not name, is stored: a new kind of check needs no upgrade.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 16u8, 0u16, NO_DOMAIN, 7field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).checks, 16u8);
        };
    }

    @test
    fn test_mark_all_bits_long_domain() -> Final {
        // All eight bits, and a domain of 253 bytes: all nine fields in use.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 255u8, 253u16, [5field; 9], 7field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).domain_len, 253u16);
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).domain[8u32], 5field);
        };
    }

    @test
    fn test_mark_shortest_domain() -> Final {
        // "a.co", 4 bytes.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 2u8, 4u16, [1868770913field, 0field, 0field, 0field, 0field, 0field, 0field, 0field, 0field], 7field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).domain_len, 4u16);
        };
    }

    @test
    fn test_mark_32_bytes_two_fields() -> Final {
        // 32 bytes take two fields; the third and later are 0.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 32u16, [9field, 9field, 0field, 0field, 0field, 0field, 0field, 0field, 0field], 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    fn test_mark_party_holder() -> Final {
        // A holder other than the test program: the admin marks the party's name.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_party_marks.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_marks_v1.aleo::mark(RIVAL_KEY, kalux_party_marks.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(RIVAL_KEY).holder, kalux_party_marks.aleo);
        };
    }

    @test
    fn test_renewal_needs_accept_again() -> Final {
        // The same marker marks the same key again: a new mark, accepted_at back to 0.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        let f5: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 2u8, 15u16, DOMAIN, 8field, 30u16);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            let m: kalux_marks_v1.aleo::Mark = kalux_marks_v1.aleo::marks.get(ACME_KEY);
            assert_eq(m.accepted_at, 0u32);
            assert_eq(m.evidence, 8field);
            assert_eq(m.checks, 2u8);
            assert_eq(m.expires_at, std::ctx::block_height() + 30u32 * DAY);
        };
    }

    @test
    fn test_renewal_by_other_marker() -> Final {
        // A non-admin marker renews its own standing mark.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 8field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).evidence, 8field);
        };
    }

    @test
    fn test_mark_over_ended() -> Final {
        // Another marker marks a key whose mark has ended.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks_two.aleo);
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f5: Final = kalux_party_marks.aleo::unmark(ACME_KEY);
        let f6: Final = kalux_party_marks_two.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 8field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run();
            let m: kalux_marks_v1.aleo::Mark = kalux_marks_v1.aleo::marks.get(ACME_KEY);
            assert_eq(m.by, kalux_party_marks_two.aleo);
            assert_eq(m.ended_by, NOBODY);
            assert_eq(m.ended_at, 0u32);
        };
    }

    @test
    fn test_mark_over_dropped() -> Final {
        // Another marker marks a key whose holder dropped its mark.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks_two.aleo);
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f5: Final = kalux_marks_v1.aleo::drop_mark();
        let f6: Final = kalux_party_marks_two.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 8field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).by, kalux_party_marks_two.aleo);
        };
    }

    @test
    fn test_mark_over_retired_markers() -> Final {
        // Another marker marks a key whose standing mark was made by a marker since retired.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks_two.aleo);
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f5: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, 1u32);
        let f6: Final = kalux_party_marks_two.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 8field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).by, kalux_party_marks_two.aleo);
        };
    }

    @test
    fn test_admin_marks_over_standing() -> Final {
        // The admin, added as a marker, may replace another trusted marker's standing mark.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f5: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 8field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(ACME_KEY).by, DEV);
        };
    }

    // ---- mark: who may not ----

    @test
    @should_fail
    fn test_mark_not_a_marker_fails() -> Final {
        // As test_mark_by_other_marker, with the party never added.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 3u8, 15u16, DOMAIN, 7field, 1u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_mark_admin_not_added_fails() -> Final {
        // The admin is not a marker until it adds itself.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_mark_retired_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, 1u32);
        let f3: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f4: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 3u8, 15u16, DOMAIN, 7field, 1u16);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_mark_own_account_fails() -> Final {
        // As test_mark_party_holder, marked by the party itself.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_party_marks.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_marks.aleo::mark(RIVAL_KEY, kalux_party_marks.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    // ---- mark: which key and account ----

    @test
    @should_fail
    fn test_mark_unheld_fails() -> Final {
        // Nobody holds kalux and it is reserved for nobody.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_marks_v1.aleo::mark(KALUX_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_mark_held_by_other_fails() -> Final {
        // As test_mark_party_holder, naming the test program as the account.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_party_marks.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_marks_v1.aleo::mark(RIVAL_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_mark_person_name_fails() -> Final {
        // As test_mark_held, the name registered as a person's. Two checks in `mark` refuse it: the
        // name's kind (`info[key].kind`) and the account's kind (`account_kind`), which a held
        // name's holder always shares. Both stay, in case the names program changes.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(BEA, 2u8, 0u8);
        let f3: Final = kalux_marks_v1.aleo::mark(BEA_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_mark_released_fails() -> Final {
        // A name its holder released is held by nobody, and not reserved for anyone.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_names_v1.aleo::release();
        let f4: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_marker.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    fn test_mark_reserved_for_account() -> Final {
        // The control for the reservation tests below: kept for the account, held by nobody.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::reserve_for(KALUX_KEY, test_kalux_marks_v1_marker.aleo);
        let f3: Final = kalux_marks_v1.aleo::mark(KALUX_KEY, test_kalux_marks_v1_marker.aleo, 5u8, 15u16, DOMAIN, 7field, 365u16);
        return final {
            f1.run(); f2.run(); f3.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(KALUX_KEY).holder, std::ctx::addr());
            assert(!kalux_names_v1.aleo::owner_of.contains(KALUX_KEY));
        };
    }

    @test
    @should_fail
    fn test_mark_reserved_plain_fails() -> Final {
        // Reserved for nobody (plain `reserve`).
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::reserve(KALUX_KEY);
        let f3: Final = kalux_marks_v1.aleo::mark(KALUX_KEY, test_kalux_marks_v1_marker.aleo, 5u8, 15u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_mark_kept_for_other_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::reserve_for(KALUX_KEY, kalux_party_marks.aleo);
        let f3: Final = kalux_marks_v1.aleo::mark(KALUX_KEY, test_kalux_marks_v1_marker.aleo, 5u8, 15u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_mark_kept_for_person_fails() -> Final {
        // The account's kind is person (it holds bea); a key kept for it cannot be marked.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(BEA, 2u8, 0u8);
        let f3: Final = kalux_names_v1.aleo::reserve_for(KALUX_KEY, test_kalux_marks_v1_marker.aleo);
        let f4: Final = kalux_marks_v1.aleo::mark(KALUX_KEY, test_kalux_marks_v1_marker.aleo, 5u8, 15u16, DOMAIN, 7field, 365u16);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }


    @noupgrade
    constructor() {}
}
