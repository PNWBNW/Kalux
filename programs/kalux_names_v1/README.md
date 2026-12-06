# kalux_names_v1

Who owns which name, and what kind of account it is. Every account in Kalux registers one name
here: a business's name or a person's. Only a name's key, a hash of it, is public, and the chain
holds no list of names; but a key can be matched to a name by hashing guesses (below). Other programs (today `kalux_jobs_v1`) check a name by reading `owner_of` and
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
  up by its key, and the chain holds no list of names. But the key is an unsalted hash, public
  beside its account: anyone can hash every name of up to 6 characters in under an hour on one
  CPU core, up to 7 in about a day, and longer names with more hardware or from a list of words
  and people's names. Treat a name as findable by anyone who might guess it.
- Registration is closed when the program is deployed: `register` refuses every name until the
  admin calls `open_registration()`, once, for good. So the admin reserves the app's list first,
  and nobody can register one of its names in between. `claim_reserved` works before opening.
- The admin (the account that deployed the program, by direct call only) opens registration once
  (`open_registration`), reserves keys nobody holds and no release hold covers, one at a time
  (`reserve`) or 16 at a time (`reserve_many`, 0 an empty slot, a key it cannot reserve skipped), reserves a key for one account so that only it may register the name, and only as a business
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
| `tests/test_kalux_names_v1_admin_check.leo` | The admin check: a control, and `open_registration`, `reserve`, `reserve_many`, `reserve_for`, `unreserve` and `claim_reserved` refused when a program calls them (the first four also through `kalux_party_names`), with the owner signing |
| `admin_tests/test_kalux_names_v1_admin.leo` | Run by `../run_tests.py` against a copy whose admin check reads the signer, each test opening registration before it registers: 7 that must work and 20 that must fail (reservations of every kind, a key inside a hold, all slots empty; `reserve_for` then a third account registering, and the admin itself; claims; the admin's one name) |
| `admin_tests/test_kalux_names_v1_admin_gate.leo` | Run the same way, with the registration gate as committed (closed): 5 that must work (open then register, reserve and claim while closed, a batch skipping a held key, a key inside a hold and a key reserved for one account) and 4 that must fail (registering before opening: the test program, another account, the account a name is reserved for, after a batch) |
| `admin_tests/test_kalux_names_v1_admin_kept.leo` | Run the same way as the admin file: a key kept with `reserve_for` registers only as a business. 6 that must work (the account registers it as a business, directly and through `kalux_party_names`; as a person once it is unreserved; another name as a person; a batch sent twice; a batch, then `reserve_for`, then opening, then the account registers it) and 3 that must fail (the account registering it as a person, directly and through `kalux_party_names`; another account registering a kept key that was first in a batch) |
| `signer_tests/test_kalux_names_v1_signer.leo` | Run as a throwaway signer by `../run_tests.py`: a control that registers, and the six admin functions refused |

111 tests in all: 35 must work, 76 must fail. Run them with `python3 -I programs/run_tests.py
kalux_names_v1` from the repository root. In every pass but the admin pass, the runner reads the
unset registration gate as open, in its temporary copy, so that the tests can register names; a
plain `leo test` here runs `tests/` against the program as committed, with registration closed,
so every test that registers a name fails there.

## Before deploying

The admin address is Joshua's (`aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z`,
given 2026-12-04), in the `@admin(address = ...)` annotation on line 375 of `src/main.leo`, the
only place in the program it is written (`../run_tests.py` fails unless the annotation names it);
see [Before deploying](../README.md#before-deploying). Deploy, reserve the names to keep, then
send `open_registration()`.
