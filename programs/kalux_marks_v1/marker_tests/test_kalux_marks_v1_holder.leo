// Tests for kalux_marks_v1: what the holder's `accept_mark` and `drop_mark` do, and the path of a
// name the admin keeps for a business (kalux_names_v1 `reserve_for`).
//
// Runs only in run_tests.py's marker pass, set up as test_kalux_marks_v1_marker.leo says: a call
// this test program makes to `mark` or `unmark` is the admin's (DEV, the signer); calls through
// kalux_party_marks and kalux_party_marks_two are those two markers'; and `accept_mark`'s caller
// check also lets this test program and the two parties through, standing in for holder accounts.
// The holder is whichever of them holds the name: `accept_mark` and `drop_mark` read it from
// kalux_names_v1's `name_of[caller]`. `accept_mark`'s inputs are what the holder read in the mark:
// its checks, its domain's length, its domain and its evidence commitment.
import kalux_names_v1.aleo;
import kalux_marks_v1.aleo;
import kalux_party_marks.aleo;
import kalux_party_marks_two.aleo;

const ACME: field = 146820244811142296272462689field;
const ACME_KEY: field = 356413739985471149949505508209818982480810304899275137548087515859798364736field;
const RIVAL: field = 8026308904419223922field;
const RIVAL_KEY: field = 155748720392144897384714475823178124972034088679780814881801352227313202747field;
const BEA: field = 6382946field;
const KALUX: field = 517366112619field;
const KALUX_KEY: field = 76993510506104957914822134448200441275707179168022897948396624213565469632field;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;
const NOBODY: address = aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc;
const DAY: u32 = 28800u32;
// "acme-bakery.com", 15 bytes, packed.
const DOMAIN: [field; 9] = [568219563017521155689319463241212769field, 0field, 0field, 0field, 0field, 0field, 0field, 0field, 0field];
// "acme-bakery.net", 15 bytes, packed: another domain of the same length.
const OTHER_DOMAIN: [field; 9] = [604363688441016089292506994016346977field, 0field, 0field, 0field, 0field, 0field, 0field, 0field, 0field];

program test_kalux_marks_v1_holder.aleo {

    // ---- accept_mark: what must work ----

    @test
    fn test_accept() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            let h: u32 = std::ctx::block_height();
            let m: kalux_marks_v1.aleo::Mark = kalux_marks_v1.aleo::marks.get(ACME_KEY);
            assert_eq(m.accepted_at, h);
            assert_eq(m.holder, std::ctx::addr());
            assert_eq(m.by, DEV);
            assert_eq(m.marked_at, h);
            assert_eq(m.expires_at, h + 365u32 * DAY);
            assert_eq(m.evidence, 7field);
            assert_eq(m.ended_by, NOBODY);
        };
    }

    @test
    fn test_accept_by_party() -> Final {
        // Another holder, marked by a marker that is not the admin.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks_two.aleo);
        let f2: Final = kalux_party_marks.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_party_marks_two.aleo::mark(RIVAL_KEY, kalux_party_marks.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_party_marks.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(RIVAL_KEY).accepted_at, std::ctx::block_height());
        };
    }

    @test
    fn test_reserved_path() -> Final {
        // A name the admin keeps for the account, marked while nobody holds it; the account then
        // registers it as a business and accepts. The mark is otherwise unchanged.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::reserve_for(KALUX_KEY, test_kalux_marks_v1_holder.aleo);
        let f3: Final = kalux_marks_v1.aleo::mark(KALUX_KEY, test_kalux_marks_v1_holder.aleo, 5u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_names_v1.aleo::register(KALUX, 1u8, 1u8);
        let f5: Final = kalux_marks_v1.aleo::accept_mark(5u8, 15u16, DOMAIN, 7field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            let h: u32 = std::ctx::block_height();
            let m: kalux_marks_v1.aleo::Mark = kalux_marks_v1.aleo::marks.get(KALUX_KEY);
            assert_eq(kalux_names_v1.aleo::owner_of.get(KALUX_KEY), std::ctx::addr());
            assert_eq(m.accepted_at, h);
            assert_eq(m.holder, std::ctx::addr());
            assert_eq(m.checks, 5u8);
            assert_eq(m.domain_len, 15u16);
            assert_eq(m.evidence, 7field);
            assert_eq(m.marked_at, h);
            assert_eq(m.ended_by, NOBODY);
        };
    }

    @test
    fn test_accept_reserved_by_party() -> Final {
        // The control for test_accept_handed_over_fails: the account the key was kept for and
        // marked for registers it and accepts.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::reserve_for(KALUX_KEY, kalux_party_marks.aleo);
        let f3: Final = kalux_marks_v1.aleo::mark(KALUX_KEY, kalux_party_marks.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_party_marks.aleo::register(KALUX, 1u8, 1u8);
        let f5: Final = kalux_party_marks.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            assert_eq(kalux_marks_v1.aleo::marks.get(KALUX_KEY).accepted_at, std::ctx::block_height());
        };
    }

    @test
    fn test_accept_the_replacement() -> Final {
        // The control for test_accept_replaced_fails: the marker replaced its mark before the
        // holder read it, and the holder accepts the mark that is there, naming what it holds.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 7u8, 15u16, OTHER_DOMAIN, 9field, 400u16);
        let f5: Final = kalux_marks_v1.aleo::accept_mark(7u8, 15u16, OTHER_DOMAIN, 9field);
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            let m: kalux_marks_v1.aleo::Mark = kalux_marks_v1.aleo::marks.get(ACME_KEY);
            assert_eq(m.accepted_at, std::ctx::block_height());
            assert_eq(m.checks, 7u8);
            assert_eq(m.domain[0u32], OTHER_DOMAIN[0u32]);
            assert_eq(m.evidence, 9field);
        };
    }

    // ---- drop_mark: what must work ----

    @test
    fn test_drop() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::drop_mark();
        return final {
            f1.run(); f2.run(); f3.run(); f4.run();
            let m: kalux_marks_v1.aleo::Mark = kalux_marks_v1.aleo::marks.get(ACME_KEY);
            assert_eq(m.ended_by, std::ctx::addr());
            assert_eq(m.ended_at, std::ctx::block_height());
            assert_eq(m.accepted_at, 0u32);
        };
    }

    @test
    fn test_drop_accepted() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_party_marks.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_marks_v1.aleo::mark(RIVAL_KEY, kalux_party_marks.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_party_marks.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        let f5: Final = kalux_party_marks.aleo::drop_mark();
        return final {
            f1.run(); f2.run(); f3.run(); f4.run(); f5.run();
            let m: kalux_marks_v1.aleo::Mark = kalux_marks_v1.aleo::marks.get(RIVAL_KEY);
            assert_eq(m.ended_by, kalux_party_marks.aleo);
            assert_eq(m.accepted_at, std::ctx::block_height());
        };
    }

    // ---- accept_mark: what must fail ----

    @test
    @should_fail
    fn test_accept_without_name_fails() -> Final {
        // The party holds the marked name; the test program holds none.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_party_marks.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_marks_v1.aleo::mark(RIVAL_KEY, kalux_party_marks.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_accept_person_fails() -> Final {
        // The test program holds a person's name; the party's business name is marked.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_party_marks.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_marks_v1.aleo::mark(RIVAL_KEY, kalux_party_marks.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_names_v1.aleo::register(BEA, 2u8, 0u8);
        let f5: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_accept_kept_person_fails() -> Final {
        // As test_reserved_path, the kept name registered as a person's: the mark was made while
        // nobody held it, and the account's kind was not yet fixed. kalux_names_v1's `register`
        // now refuses a kept name as a person's, so the registration fails first; the kind check
        // in `accept_mark` stays as a second refusal, in case that program changes.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::reserve_for(KALUX_KEY, test_kalux_marks_v1_holder.aleo);
        let f3: Final = kalux_marks_v1.aleo::mark(KALUX_KEY, test_kalux_marks_v1_holder.aleo, 5u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_names_v1.aleo::register(KALUX, 2u8, 0u8);
        let f5: Final = kalux_marks_v1.aleo::accept_mark(5u8, 15u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_accept_no_mark_fails() -> Final {
        // As test_accept, without the mark.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_accept_handed_over_fails() -> Final {
        // The key was kept for and marked for the party; the admin then hands it to the test
        // program, which registers it. The mark's holder is another account.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::reserve_for(KALUX_KEY, kalux_party_marks.aleo);
        let f3: Final = kalux_marks_v1.aleo::mark(KALUX_KEY, kalux_party_marks.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_names_v1.aleo::unreserve(KALUX_KEY);
        let f5: Final = kalux_names_v1.aleo::reserve_for(KALUX_KEY, test_kalux_marks_v1_holder.aleo);
        let f6: Final = kalux_names_v1.aleo::register(KALUX, 1u8, 1u8);
        let f7: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); f7.run(); };
    }

    // ---- accept_mark: the mark in the mapping is not the one the holder read ----

    @test
    @should_fail
    fn test_accept_replaced_fails() -> Final {
        // As test_accept_the_replacement, the holder naming the first mark, the one it read: the
        // marker put another domain, more checks and other evidence in its place before the accept.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 7u8, 15u16, OTHER_DOMAIN, 9field, 400u16);
        let f5: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_accept_other_checks_fails() -> Final {
        // As test_accept, naming checks the mark does not hold.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::accept_mark(3u8, 15u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_accept_other_length_fails() -> Final {
        // As test_accept, naming another length for the same fields.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::accept_mark(1u8, 14u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_accept_other_domain_fails() -> Final {
        // As test_accept, naming another domain of the same length.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, OTHER_DOMAIN, 7field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_accept_evidence_fails() -> Final {
        // As test_accept, naming another evidence commitment.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 8field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_accept_voided_end_fails() -> Final {
        // As test_drop_voided_end (test_kalux_marks_v1_ends.leo) up to the retirement, with the
        // mark not yet accepted: an end by a marker the admin then voided lets the holder drop the
        // mark, and does not let it accept the mark. A new mark is needed.
        let f1: Final = kalux_marks_v1.aleo::add_marker(kalux_party_marks.aleo);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_party_marks.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_party_marks.aleo::unmark(ACME_KEY);
        let f5: Final = kalux_marks_v1.aleo::retire_marker(kalux_party_marks.aleo, 1u32);
        let f6: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); };
    }

    // ---- accept_mark: once, and not after an end ----

    @test
    @should_fail
    fn test_accept_twice_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        let f5: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_accept_after_unmark_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::unmark(ACME_KEY);
        let f5: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_accept_after_drop_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::drop_mark();
        let f5: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_accept_after_release_fails() -> Final {
        // The holder released the name: it holds no name to accept for.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_names_v1.aleo::release();
        let f5: Final = kalux_marks_v1.aleo::accept_mark(1u8, 15u16, DOMAIN, 7field);
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    // ---- drop_mark: what must fail ----

    @test
    @should_fail
    fn test_drop_without_name_fails() -> Final {
        // As test_accept_without_name_fails, dropping.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_party_marks.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_marks_v1.aleo::mark(RIVAL_KEY, kalux_party_marks.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::drop_mark();
        return final { f1.run(); f2.run(); f3.run(); f4.run(); };
    }

    @test
    @should_fail
    fn test_drop_other_name_fails() -> Final {
        // The test program holds acme-bakery, which has no mark; the party's rival-co has one.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_party_marks.aleo::register(RIVAL, 1u8, 3u8);
        let f3: Final = kalux_marks_v1.aleo::mark(RIVAL_KEY, kalux_party_marks.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f5: Final = kalux_marks_v1.aleo::drop_mark();
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_drop_handed_over_fails() -> Final {
        // As test_accept_handed_over_fails, dropping: the mark's holder is another account.
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::reserve_for(KALUX_KEY, kalux_party_marks.aleo);
        let f3: Final = kalux_marks_v1.aleo::mark(KALUX_KEY, kalux_party_marks.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_names_v1.aleo::unreserve(KALUX_KEY);
        let f5: Final = kalux_names_v1.aleo::reserve_for(KALUX_KEY, test_kalux_marks_v1_holder.aleo);
        let f6: Final = kalux_names_v1.aleo::register(KALUX, 1u8, 1u8);
        let f7: Final = kalux_marks_v1.aleo::drop_mark();
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); f6.run(); f7.run(); };
    }

    @test
    @should_fail
    fn test_drop_twice_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::drop_mark();
        let f5: Final = kalux_marks_v1.aleo::drop_mark();
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @test
    @should_fail
    fn test_drop_after_unmark_fails() -> Final {
        let f1: Final = kalux_marks_v1.aleo::add_marker(DEV);
        let f2: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f3: Final = kalux_marks_v1.aleo::mark(ACME_KEY, test_kalux_marks_v1_holder.aleo, 1u8, 15u16, DOMAIN, 7field, 365u16);
        let f4: Final = kalux_marks_v1.aleo::unmark(ACME_KEY);
        let f5: Final = kalux_marks_v1.aleo::drop_mark();
        return final { f1.run(); f2.run(); f3.run(); f4.run(); f5.run(); };
    }

    @noupgrade
    constructor() {}
}
