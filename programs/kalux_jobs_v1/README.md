# kalux_jobs_v1

The public job board. A business account posts a job under its registered business name; the
posting carries the facts of the job, a body (title, place, description; 1,488 bytes packed), and
a P-256 hiring key that applications are sealed to. Applications never touch this program: they
are letters (`kalux_letters_v1`). Not deployed.

The full interface, the public state and the admin's powers are in
[`../README.md`](../README.md#kalux_jobs_v1). In short:

- `post`: the caller must own the business name in `kalux_names_v1` (read, not called); up to 30
  days; at most 25 open postings per account by default; free in v1, and refused while the
  posting fee setting is not 0.
- `update`: the poster changes the facts, key and body and sets a new expiry, while the posting is
  open, not expired, and the poster still owns the name.
- `close`: the poster closes it, expired or not.
- Admin: `remove` a posting, `set_open_cap` (1 to 1,000), `set_posting_fee`.
- The board is read newest first through `board_count` and `board_at`; a business's own postings
  through `business_count` and `business_at`.

| Function | Fee (credits) |
|---|---|
| `post` (full body) | 0.018035, paid on a local devnode |
| `update` | 0.014526, paid on a local devnode |
| `close` | 0.003529, paid on a local devnode |
| `remove` | 0.003541, Leo's figure, not executed |

## Files

| Path | What |
|---|---|
| `src/main.leo` | The program; imports `kalux_names_v1` |
| `program.json` | Leo 4.4.6 manifest; `kalux_party_jobs` is a test-only dependency |
| `tests/test_kalux_jobs_v1.leo` | 14 calls that must work, with the posting, indexes, counts and settings read back |
| `tests/test_kalux_jobs_v1_input.leo` | 28 that must fail on their inputs: ids, facts, pay, days, body length, key shape, cap |
| `tests/test_kalux_jobs_v1_state.leo` | 20 that must fail on what the chain holds: a person's or someone else's name, a released name, a used id, someone else's posting, closed or removed postings, the cap, the fee setting |
| `signer_tests/test_kalux_jobs_v1_signer.leo` | Run as a throwaway signer by `../run_tests.py`: a control that posts and closes, and `remove`, `set_open_cap` and `set_posting_fee` refused |

66 tests in all: 15 must work, 51 must fail.

## Before deploying

Deploy after `kalux_names_v1`. The admin address is a placeholder on lines 31 and 305 of
`src/main.leo`; see [Before deploying](../README.md#before-deploying).
