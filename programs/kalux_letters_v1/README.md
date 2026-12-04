# kalux_letters_v1

The post box. A letter is a private record owned by its recipient, carrying bytes the app has
already sealed (`packages/crypto`). The program has no mapping and no on-chain code, so it keeps
no public state at all. Not deployed.

The full interface, the capacities and what a transaction reveals are in
[`../README.md`](../README.md#kalux_letters_v1). In short:

| Function | Carries | Records | Measured fee (credits) |
|---|---|---|---|
| `send(to, lookup, length, body)` | up to 992 bytes | one for `to`, one copy for the signer | 0.006709 |
| `send_page(to, lookup, page, pages, length, body)` | up to 7,936 bytes, one page of at most 16 | one for `to` | 0.090236 |
| `send_many(to[8], lookup, length, body)` | up to 992 bytes | one for each of 8 recipients, one copy for the signer | 0.056905 |

Every input is private. A lookup id is 32 bytes in two fields (31, then 1); it and every
recipient must be non-zero.

The program cannot tell junk from a real letter: anyone can send anything to anyone. The app finds
the records it expects by their lookup id and ignores the rest.

## Files

| Path | What |
|---|---|
| `src/main.leo` | The program |
| `program.json` | Leo 4.4.6 manifest |
| `tests/test_kalux_letters_v1.leo` | 7 calls that must work, the record fields read back, and 19 that must fail (zero recipient or lookup, lengths, page numbers) |
| `signer_tests/test_kalux_letters_v1_signer.leo` | Run as a throwaway signer by `../run_tests.py`: the sender's copy goes to the signer |

27 tests in all: 8 must work, 19 must fail.

## Before deploying

The admin address is Joshua's (`aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z`,
given 2026-12-04), in the `@admin(address = ...)` annotation on line 103 of `src/main.leo`, the
only place it is written; see [Before deploying](../README.md#before-deploying). The program has
no admin function; the admin can only upgrade it, and an upgrade could change what the functions
do with future letters (never their inputs or outputs). It holds no names.
