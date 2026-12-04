# kalux_names_v1

Who owns which name, and what kind of account it is. Every account in Kalux registers one name
here: a business's name or a person's. Other programs (today `kalux_jobs_v1`) check a name by
reading `owner_of` and `info`. Not deployed.

The full interface, the encoding of a name, the public state and the admin's powers are in
[`../README.md`](../README.md#kalux_names_v1). In short:

- `register(name, kind, field_of_work)`: free, first come, first served; the caller becomes the
  owner. The name's rule (3 to 31 of `a-z 0-9 -`, no leading, trailing or double hyphen) is checked
  in the circuit.
- `release()`: the owner lets its name go. For 365 days only the same account may take it back.
- One name per account at a time, and an account's kind (business or person) is kept for good.
- No transfer function.
- The admin reserves and unreserves names (`reserve`, `unreserve`) and can register a reserved
  name to its own account (`claim_reserved`).
- `assert_business(name, account)` and `assert_person(name, account)` for programs that prefer a
  call to a read.

## Files

| Path | What |
|---|---|
| `src/main.leo` | The program |
| `program.json` | Leo 4.4.6 manifest; `kalux_party_names` is a test-only dependency |
| `tests/test_kalux_names_v1.leo` | 12 calls that must work, each checked afterwards through `assert_business` or `assert_person` |
| `tests/test_kalux_names_v1_input.leo` | 16 that must fail on their inputs: kinds, fields of work, malformed names |
| `tests/test_kalux_names_v1_state.leo` | 19 that must fail on what the chain holds: taken, second name, reserved, the hold, kinds kept, releases, the assert functions |
| `signer_tests/test_kalux_names_v1_signer.leo` | Run as a throwaway signer by `../run_tests.py`: a control that registers, and `reserve`, `unreserve` and `claim_reserved` refused |

51 tests in all: 13 must work, 38 must fail. Run them with `python3 -I programs/run_tests.py
kalux_names_v1` from the repository root, or `leo test` here for all but `signer_tests/`.

## Before deploying

The admin address is a placeholder (the development account's public address) on lines 25 and
205 of `src/main.leo`; see [Before deploying](../README.md#before-deploying). Reserve the names
to keep right after the deployment lands.
