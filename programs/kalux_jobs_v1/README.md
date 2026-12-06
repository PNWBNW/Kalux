# kalux_jobs_v1

The public job board. A business account posts a job under its registered business name; the
posting carries the facts of the job, a body (title, place, description; 1,488 bytes packed), and
a hybrid hiring key that applications are sealed to: a P-256 public key in the posting, and an
ML-KEM encapsulation key (ML-KEM-768 or ML-KEM-1024) in the `hiring_kems` mapping under the same
key as the posting.
Applications never touch this program: they are signed hellos (`kalux_letters_v1`'s `hello`).
Not deployed.

The full interface, the public state and the admin's powers are in
[`../README.md`](../README.md#kalux_jobs_v1). In short:

- `post`: the business name is in the clear, since a posting publishes it; the program computes
  its key in the circuit exactly as `kalux_names_v1` does, and the caller must own the name with
  that key (read, not called), so when a posting is posted or updated, its poster owns the name.
  After a release the posting still shows the name until it is closed or expires, and the app
  marks it not held. The posting keeps the name and the key; up to 30
  days; at most 25 open postings per account by default; free in v1, and refused while the
  posting fee setting is not 0. A posting's key is the poster's account and the id the app
  chose, so ids are per account and no one can take another account's id first.
  `post` also takes `valid_until`, the last block it may land in, and is refused in a later
  block, so a post that is not on chain once the chain is past that block never landed.
- `update`: the poster changes the facts, key and body and sets a new expiry, while the posting is
  open, not expired, and the poster still owns the name.
- The currency: the facts carry `currency: u8`, a code from the app's one table
  (`packages/core`, `currency.ts`). `post` and `update` accept 0 only when pay is not shown
  (`pay_type` 0) and 1 (US dollars in cents) only when pay is shown; 2 (USDCx) and 3 to 255 are
  refused until an upgrade of the check accepts them.
- The ML-KEM half: `post` and `update` take a public `hiring_kem` (`alg: u8`, `length: u16`,
  `words: [field; 51]`) and accept algorithm 1 (ML-KEM-768) at exactly 1,184 bytes or algorithm 2
  (ML-KEM-1024) at exactly 1,568; the app seals to ML-KEM-768 only for now. 51 fields hold 1,581
  bytes. The words are not checked here; the app checks an ML-KEM-768 key on every read (FIPS
  203's modulus check included) and reads an ML-KEM-1024 key's length only.
- `close`: the poster closes it, expired or not.
- Admin (the account that deployed the program, by direct call only): `remove` a posting,
  `set_open_cap` (1 to 1,000), `set_posting_fee`.
- The board is read newest first through `board_count` and `board_at`; a business's own postings
  through `business_count` and `business_at`.

| Function | Fee (credits) |
|---|---|
| `post` | 0.018770, paid on a local devnode before names became keys; it now hashes the name, so it will differ |
| `update` | 0.014979, Leo's figure before names became keys, not executed |
| `close` | 0.003749, paid on a local devnode before names became keys |
| `remove` | 0.003908, paid on a local devnode before names became keys |

## Files

| Path | What |
|---|---|
| `src/main.leo` | The program; imports `kalux_names_v1` |
| `program.json` | Leo 4.4.6 manifest; `kalux_party_jobs` is a test-only dependency |
| `tests/test_kalux_jobs_v1.leo` | 8 calls that must work, with the posting, indexes and counts read back; two accounts using the same id |
| `tests/test_kalux_jobs_v1_input.leo` | 30 that must fail on their inputs: ids, a business field with bits above its 31 bytes, a name's key given as the business name, facts, pay, days, body length, key shape |
| `tests/test_kalux_jobs_v1_bound.leo` | The last block a post may land in: 3 that must fail (a post landing after its `valid_until` of 0 or 3, directly, or of 2 through `kalux_party_jobs`) and 2 that must work (heights in `leo test` are above 3, and the same post bounded at the largest `u32` lands) |
| `tests/test_kalux_jobs_v1_state.leo` | 13 that must fail on what the chain holds: a person's or someone else's name, a released name, an id used twice by one account, someone else's posting, closed postings (with a second posting open, so a check that counts on the open count falling below 0 is not enough) |
| `tests/test_kalux_jobs_v1_admin_check.leo` | The admin check: a control, and `remove`, `set_open_cap` and `set_posting_fee` refused when a program calls them, directly or through `kalux_party_jobs`, with the owner signing |
| `admin_tests/test_kalux_jobs_v1_admin.leo` | Run by `../run_tests.py` against a copy whose admin check reads the signer: 9 that must work and 11 that must fail (removed postings, the cap, the fee setting) |
| `signer_tests/test_kalux_jobs_v1_signer.leo` | Run as a throwaway signer by `../run_tests.py`: a control that posts and closes, and `remove`, `set_open_cap` and `set_posting_fee` refused |
| `tests/test_kalux_jobs_v1_kem.leo` | The ML-KEM half: 5 calls that must work (kept with the posting, replaced by `update`, one per poster, an ML-KEM-1024 key kept with the posting, `update` from ML-KEM-768 to ML-KEM-1024 and back) and 19 that must fail (algorithms 0, 3 and 255 at 1,184 bytes, and 0 and 3 at 1,568; algorithm 1 one short, one long, empty, at ML-KEM-1024's length, at the ciphertext's, far over; algorithm 2 at ML-KEM-768's length, one short, one long, at the struct's full room; and `update` with algorithm 2 at 1,184, algorithm 3 at 1,568, a wrong length or an empty key) |
| `tests/test_kalux_jobs_v1_currency.leo` | The currency: 5 calls that must work (pay in US dollars, pay not shown, `update` setting and clearing the currency, the currency kept on `close`) and 10 that must fail (pay not shown with currency 1 or 2; pay shown with currency 0, 2, 3 or 255; and `update` with pay not shown and currency 1, or pay shown and currency 0, 2 or 255) |

124 tests in all: 31 must work, 93 must fail.

## Before deploying

Deploy after `kalux_names_v1`. The admin address is Joshua's
(`aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z`, given 2026-12-04), in the
`@admin(address = ...)` annotation on line 416 of `src/main.leo`, the only place it is written;
see [Before deploying](../README.md#before-deploying).
