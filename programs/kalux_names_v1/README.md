# kalux_names_v1

Who owns which name, and what kind of account it is. Every account in Kalux registers one name
here: a business's name or a person's. Only a name's key, a hash of it, is public; nobody can
list the names. Other programs (today `kalux_jobs_v1`) check a name by reading `owner_of` and
`info` by its key. Not deployed.

The full interface, the encoding of a name and its key, the public state and the admin's powers
are in [`../README.md`](../README.md#kalux_names_v1). In short:

- `register(private name, kind, field_of_work)`: free, first come, first served; the caller
  becomes the owner. The name's rule (3 to 31 of `a-z 0-9 -`, no leading, trailing or double
  hyphen) is checked in the circuit, and the key (the first 31 bytes of SHA3-256 over
  `KALUX::NAME_KEY::v1` and the name) is computed there. Every mapping is keyed by the key.
- `release()`: the owner lets its name go. For 365 days only the same account may take it back.
- One name per account at a time, and an account's kind (business or person) is kept for good.
- No transfer function.
- Names are not a public directory (decision 12, 2026-12-04): someone who knows a name can look it
  up by its key; nobody can list them. A short or common name can still be found by hashing
  guesses.
- The admin (the account that deployed the program, by direct call only) reserves keys nobody
  holds and no release hold covers, one at a time (`reserve`) or 16 at a time (`reserve_many`,
  0 an empty slot), reserves a key for one account so that only it may register the name
  (`reserve_for`, decision 13), unreserves either kind, and can register one reserved name to its
  own account (`claim_reserved`).
- `assert_business(key, account)` and `assert_person(key, account)` for programs that prefer a
  call to a read.

## Files

| Path | What |
|---|---|
| `src/main.leo` | The program |
| `program.json` | Leo 4.4.6 manifest; `kalux_party_names` is a test-only dependency |
| `tests/test_kalux_names_v1.leo` | 9 calls that must work, each checked afterwards by key through `assert_business` or `assert_person` |
| `tests/test_kalux_names_v1_input.leo` | 18 that must fail on their inputs: kinds, fields of work, malformed names (including the bytes just outside the alphabet: `.`, `/`, `{`, 127) |
| `tests/test_kalux_names_v1_keys.leo` | The keys: 6 names registered and found by the key computed in TypeScript, and 2 that must fail (the name's own field is not its key; another name's key finds nothing). Why no test registers a name under a key that is not its hash: the key is not an input |
| `tests/test_kalux_names_v1_state.leo` | 13 that must fail on what the chain holds: taken, second name, the hold, kinds kept, releases, the assert functions |
| `tests/test_kalux_names_v1_admin_check.leo` | The admin check: a control, and `reserve`, `reserve_many`, `reserve_for`, `unreserve` and `claim_reserved` refused when a program calls them (the first three also through `kalux_party_names`), with the owner signing |
| `admin_tests/test_kalux_names_v1_admin.leo` | Run by `../run_tests.py` against a copy whose admin check reads the signer: 7 that must work and 23 that must fail (reservations of every kind, a batch touching a held key, a key inside a hold, a key reserved for one account, all slots empty; `reserve_for` then a third account registering, and the admin itself; claims; the admin's one name) |
| `signer_tests/test_kalux_names_v1_signer.leo` | Run as a throwaway signer by `../run_tests.py`: a control that registers, and the five admin functions refused |

93 tests in all: 24 must work, 69 must fail. Run them with `python3 -I programs/run_tests.py
kalux_names_v1` from the repository root, or `leo test` here for `tests/` only.

## Before deploying

The admin address is Joshua's (`aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z`,
given 2026-12-04), in the `@admin(address = ...)` annotation on line 340 of `src/main.leo`, the
only place it is written; see [Before deploying](../README.md#before-deploying). Reserve the
names to keep right after the deployment lands.
