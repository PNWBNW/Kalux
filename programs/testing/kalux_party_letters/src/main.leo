// Test only, never deployed. A program in the middle for kalux_letters_v1's tests: it passes its
// inputs on to `hello`, so the tests can check that `hello` refuses a call that comes through a
// program, even with inputs the signer chose (programs/README.md, "Tests").
import kalux_letters_v1.aleo;

program kalux_party_letters.aleo {
    fn hello(to: address, lookup: [field; 2], length: u16, body: [field; 256]) -> (kalux_letters_v1.aleo::Hello, kalux_letters_v1.aleo::Hello) {
        return kalux_letters_v1.aleo::hello(to, lookup, length, body);
    }

    @noupgrade
    constructor() {}
}
