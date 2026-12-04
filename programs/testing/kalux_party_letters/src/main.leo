// Test only, never deployed. A program in the middle for kalux_letters_v1's tests: it calls
// `hello` on whoever signs, so the tests can check that a hello's `from` is still the signer, not
// this program, when a program stands between the two (programs/README.md, "Tests").
import kalux_letters_v1.aleo;

program kalux_party_letters.aleo {
    fn hello(to: address, lookup: [field; 2], length: u16, body: [field; 256]) -> (kalux_letters_v1.aleo::Hello, kalux_letters_v1.aleo::Hello) {
        return kalux_letters_v1.aleo::hello(to, lookup, length, body);
    }

    @noupgrade
    constructor() {}
}
