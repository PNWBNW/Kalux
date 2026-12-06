// Tests for kalux_jobs_v1: the admin check. The admin's functions (remove, set_open_cap,
// set_posting_fee) accept only a direct call from the program's owner. Here the signer is the
// development account `leo test` uses by default, which deploys the program and so is its owner,
// and every call still comes from a program (this test program, or kalux_party_jobs.aleo in the
// middle), so every call must be refused. That is the case of a transaction the admin signs for
// some other program which then calls into this one.
//
// The other side, a direct call from the owner that works, cannot be made from `leo test` (every
// call in a test comes from a test program). It was made on a local devnode; the commands and
// the output are in programs/README.md, "The admin". What the admin's functions do once the
// check passes is tested in ../admin_tests/.
import kalux_names_v1.aleo;
import kalux_jobs_v1.aleo;
import kalux_party_jobs.aleo;

const ACME: field = 146820244811142296272462689field;
const KEY: [field; 2] = [2field, 0field];
// The last block a post may land in: as late as a u32 goes, so no test here is refused for it.
const LATEST: u32 = 4294967295u32;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;

// An ML-KEM-768 encapsulation key's shape: algorithm 1, 1,184 bytes. The words are opaque to the program.
fn kem() -> kalux_jobs_v1.aleo::HiringKem {
    return kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [5field; 51] };
}

program test_kalux_jobs_v1_admin_check.aleo {
    // The control: the signer of these tests is the development account, the address the
    // constructor's @admin annotation names, so the program's owner, and the posting that
    // test_remove_by_program_fails tries to remove exists.
    @test
    fn test_signer_is_the_owner() -> Final {
        assert_eq(std::ctx::signer(), DEV);
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        return final { f1.run(); f2.run(); };
    }

    @test
    @should_fail
    fn test_remove_by_program_fails() -> Final {
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 }, KEY, kem(), 5u8, kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] }, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::remove(std::ctx::addr(), 1field);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test
    @should_fail
    fn test_open_cap_by_program_fails() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(5u64);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_fee_by_program_fails() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::set_posting_fee(0u64);
        return final { f1.run(); };
    }

    @test
    @should_fail
    fn test_fee_via_party_fails() -> Final {
        // A harmless-looking program in the middle, in a transaction the owner signs, setting a
        // fee that would stop every new posting.
        let f1: Final = kalux_party_jobs.aleo::set_posting_fee(1u64);
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
