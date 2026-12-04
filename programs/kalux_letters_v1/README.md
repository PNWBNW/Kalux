# kalux_letters_v1

The post box. A letter is a private record owned by its recipient, carrying bytes the app has
already sealed (`packages/crypto`). A hello is the one record that says who sent it: the first
message of a conversation, the answer to it, or an application to a job. The program has no
mapping and no on-chain code, so it keeps no public state at all. Not deployed.

The full interface, the capacities and what a transaction reveals are in
[`../README.md`](../README.md#kalux_letters_v1). In short:

| Function | Carries | Records | Measured fee (credits) |
|---|---|---|---|
| `send(to, lookup, length, body)` | up to 992 bytes | one for `to`, one copy for the signer | 0.006709 |
| `send_page(to, lookup, page, pages, length, body)` | up to 7,936 bytes, one page of at most 16 | one for `to` | 0.090236 |
| `send_many(to[8], lookup, length, body)` | up to 992 bytes | one for each of 8 recipients, one copy for the signer | 0.056905 |
| `hello(to, lookup, length, body)` | up to 7,936 bytes, and `from`, the signer | one `Hello` for `to`, one copy for the signer | Not measured |

Every input is private. A lookup id is 32 bytes in two fields (31, then 1); it and every
recipient must be non-zero.

The program cannot tell junk from a real letter: anyone can send anything to anyone. The app finds
the records it expects by their lookup id and ignores the rest.

**The hello.** `hello` writes `from` into both records it makes: the transaction's signer
(`std::ctx::signer()`), which no input chooses, and it refuses any caller but the signer: a program
in the middle is refused. Without that, any program could call `hello` from inside a function of
its own, with a recipient and bytes its author chose, and the record would name whoever signed
that transaction. So the app can tell who sent a hello: it takes one as from a name only when
`from` holds the name. The cost is that the recipient keeps a record, made by this program,
proving which account sent it, so a hello cannot be denied later. `send`, `send_page` and
`send_many` name no sender, as before. The bytes are not sealed with a conversation key (there is
none yet): the app puts its hybrid key half (P-256 and ML-KEM-768) in them, which is public in
kind (`app/src/messages/README.md`).

## Files

| Path | What |
|---|---|
| `src/main.leo` | The program |
| `program.json` | Leo 4.4.6 manifest |
| `tests/test_kalux_letters_v1.leo` | 7 calls that must work, the record fields read back, and 19 that must fail (zero recipient or lookup, lengths, page numbers) |
| `tests/test_kalux_letters_v1_hello.leo` | `hello` as deployed: 3 calls that must fail because a program makes them (this test program, `kalux_party_letters` in the middle, `kalux_party_claim`, a third-party program with bytes of its own), and a `send` from the same program that must work |
| `signer_tests/test_kalux_letters_v1_signer.leo` | Run as a throwaway signer by `../run_tests.py`: the sender's copy goes to the signer, and a hello through a program in the middle is refused |
| `hello_tests/test_letters_hello_direct.leo` | Run by `../run_tests.py` in a pass where this test program stands in for the signing account: 2 calls that must work (`from` is the signer; a one-byte hello) and 8 that must fail (zero recipient, directly and through the program in the middle, no lookup id, an empty hello, one byte over 7,936, far over, through `kalux_party_letters`, through `kalux_party_claim`) |
| `hello_tests/test_letters_hello_signer.leo` | The same pass, as a throwaway signer: a hello and its copy name that signer (must work); through either program, refused |

As deployed, 32 tests: 9 must work, 23 must fail. A hello called directly, 13: 3 must work, 10
must fail. And `run_tests.py` runs `hello` on the committed program with `leo run`: called by the
signer it gives two records naming the signer, and called by `kalux_party_claim` it is refused.

## Before deploying

The admin address is Joshua's (`aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z`,
given 2026-12-04), in the `@admin(address = ...)` annotation on line 140 of `src/main.leo`, the
only place it is written; see [Before deploying](../README.md#before-deploying). The program has
no admin function; the admin can only upgrade it, and an upgrade could change what the functions
do with future letters (never their inputs or outputs). It holds no names.
