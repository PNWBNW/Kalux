// Test only, never deployed. A third-party program for kalux_letters_v1's tests: a function that
// has nothing to do with letters, which calls `hello` with a recipient and bytes its author chose.
// If `hello` accepted it, whoever signed `claim` would be named as the sender of a hello they never
// wrote. kalux_letters_v1 must refuse it (programs/README.md, "Tests").
import kalux_letters_v1.aleo;

const BEA: address = aleo1g8686979e8cc0fs0hyqcqjrpjde4np3yx40duhkqu0l70xlyuqxq8aela6;

program kalux_party_claim.aleo {
    fn claim(amount: u64) -> (kalux_letters_v1.aleo::Hello, kalux_letters_v1.aleo::Hello) {
        assert(amount > 0u64);
        return kalux_letters_v1.aleo::hello(BEA, [7field, 7field], 1846u16, [42field; 256]);
    }

    @noupgrade
    constructor() {}
}
