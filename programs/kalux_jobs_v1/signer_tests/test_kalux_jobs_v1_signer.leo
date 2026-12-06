// Tests for kalux_jobs_v1 signed by an account that is not the admin. programs/run_tests.py
// makes a throwaway account for each run and writes its private key in place of
// OTHER_SIGNER_PRIVATE_KEY in a temporary copy of this file; no key is kept in the repository.
// Run `leo test` in the program folder directly and this file is not part of it.
//
// The admin's functions refuse this signer's calls twice over: they come from a program, and
// the signer is not the program's owner (programs/README.md, "The admin").
import kalux_names_v1.aleo;
import kalux_jobs_v1.aleo;

const ACME: field = 146820244811142296272462689field;
const KEY: [field; 2] = [2field, 0field];
// The last block a post may land in: as late as a u32 goes, so no test here is refused for it.
const LATEST: u32 = 4294967295u32;
const DEV: address = aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px;

// An ML-KEM-768 encapsulation key's shape: algorithm 1, 1,184 bytes. The words are opaque to the program.
fn kem() -> kalux_jobs_v1.aleo::HiringKem {
    return kalux_jobs_v1.aleo::HiringKem { alg: 1u8, length: 1184u16, words: [5field; 51] };
}

program test_kalux_jobs_v1_signer.aleo {
    // The control: this signer is someone else, and posting and closing work for them as for anyone.
    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    fn test_other_signer_posts() -> Final {
        assert_neq(std::ctx::signer(), DEV);
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::close(1field);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_remove_not_admin_fails() -> Final {
        let facts: kalux_jobs_v1.aleo::Facts = kalux_jobs_v1.aleo::Facts { work_kind: 1u8, place: 1u8, pay_type: 0u8, currency: 0u8, pay_min: 0u64, pay_max: 0u64, field_of_work: 7u8 };
        let body: kalux_jobs_v1.aleo::Body = kalux_jobs_v1.aleo::Body { length: 9u16, words: [1field; 48] };
        let f1: Final = kalux_names_v1.aleo::register(ACME, 1u8, 7u8);
        let f2: Final = kalux_jobs_v1.aleo::post(1field, ACME, facts, KEY, kem(), 5u8, body, LATEST);
        let f3: Final = kalux_jobs_v1.aleo::remove(std::ctx::addr(), 1field);
        return final { f1.run(); f2.run(); f3.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_open_cap_not_admin_fails() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::set_open_cap(5u64);
        return final { f1.run(); };
    }

    @test(private_key = "OTHER_SIGNER_PRIVATE_KEY")
    @should_fail
    fn test_fee_not_admin_fails() -> Final {
        let f1: Final = kalux_jobs_v1.aleo::set_posting_fee(0u64);
        return final { f1.run(); };
    }

    @noupgrade
    constructor() {}
}
