# kalux_opportunities_v1

The public board of business-to-business opportunities: work to subcontract, capacity to offer,
supplies wanted or offered, a partnership, a referral. A business account posts an opportunity
under its registered business name; it carries the facts (kind, direction, place, a value range
with its currency if shown), the field of work it is for (0 for any), a body (1,488 bytes
packed), and a hybrid response key that responses are sealed to: a P-256 public key in the
opportunity, and an ML-KEM encapsulation key in the `response_kems` mapping under the same key.
Responses never touch this program: a response is a signed hello (`kalux_letters_v1`'s `hello`)
to the poster, so the program has no `respond` function, holds no response and counts none.
No money moves here and no token program is imported. Not deployed.

The full interface, the public state and the admin's powers are in
[`../README.md`](../README.md#kalux_opportunities_v1). In short:

- `post`: the business name is in the clear, since an opportunity publishes it; the program
  computes its key in the circuit exactly as `kalux_names_v1` does, and the caller must own the
  name with that key and it must be a business name (read, not called). Up to 30 days; at most 10
  open opportunities per account by default; free in v1, and refused while the fee setting is not
  0. An opportunity's key is the poster's account and the id the app chose, so ids are per
  account. `post` also takes `valid_until`, the last block it may land in, as `kalux_jobs_v1`'s
  `post` does.
- The field of work is an input of `post` only, outside `Facts`: `update` has no field input, so
  an opportunity never moves to another field's index. Field 0 is "any field".
- `update`: the poster changes the facts, both halves of the response key and the body, and sets
  a new expiry, while the opportunity is open, not expired, and the poster still owns the name.
- Only an account posts: `post` and `update` hold
  `assert_eq(std::ctx::caller(), std::ctx::signer());`, as `hello` does, so a program in the
  middle is refused. Responses go to the poster's address as private records, and a program's
  address has no view key to read them with.
- The currency of a value follows the one code table `kalux_jobs_v1` shares: 0 none (required
  when no value is shown), 1 US dollars in cents, 2 USDCx in its smallest unit (held), 3 to 255
  held. `facts_ok` accepts 0 (with value type 0 only) and 1, and refuses 2 to 255.
- The ML-KEM half: a public `response_kem` (`alg: u8`, `length: u16`, `words: [field; 51]`),
  accepted as algorithm 1 with exactly 1,184 bytes (ML-KEM-768) or algorithm 2 with exactly 1,568
  (ML-KEM-1024). The words are not checked here; the app checks them on every read.
- `close`: the poster closes it, expired or not; it need not still own the name.
- Admin (the account that deployed the program, by direct call only): `remove` an opportunity,
  `set_open_cap` (1 to 1,000), `set_opportunity_fee` (`post` runs only while it is 0).
- The board is read newest first through `board_count` and `board_at`; one field's through
  `field_count` and `field_at`; a business's own through `business_count` and `business_at`.

Sizes (`leo build` and `leo synthesize`, Leo 4.4.6, 2026-12-06): the compiled program is 45.91 KB
(47,007 bytes of Aleo instructions).

| Function | Constraints | Variables |
|---|---|---|
| `post` | 238,294 | 278,999 |
| `update` | 82,231 | 102,488 |
| `close` | 12,798 | 17,816 |
| `remove` | 13,299 | 18,377 |
| `set_open_cap` | 11,447 | 16,918 |
| `set_opportunity_fee` | 11,318 | 16,884 |
| All | 369,387 | 451,482 |

No function has been executed on a devnode, so no fee is measured.

## Files

| Path | What |
|---|---|
| `src/main.leo` | The program; imports `kalux_names_v1` |
| `program.json` | Leo 4.4.6 manifest; `kalux_party_opportunities` is a test-only dependency |
| `tests/test_opportunities_deployed.leo` | The committed program, no line changed: a control (a name registered, nothing posted), then 12 that must fail: `post` and `update` from the test program and through `kalux_party_opportunities` (a program is not the signer), `close` of an unknown id, and each admin function from the test program and through the party, with the owner signing |
| `direct_tests/test_opportunities.leo` | 11 calls that must work, with the opportunity, the board, the field index, the business index and the open count read back: every kind, direction, place and value type; value shown and not shown; field 0, 7 and 255; `update` keeping the field; two accounts using the same id; `close` after the name was released; ten open by default |
| `direct_tests/test_opportunities_input.leo` | 2 controls and 25 that must fail on `post`'s inputs: id 0, a business field with bits above its 31 bytes, a name's key given as the business name, 0 as the name, kind, direction, place, the value and its currency (0 with a value shown, 1 with none, 2, 3 and 255), days, body length |
| `direct_tests/test_opportunities_update.leo` | 2 controls and 20 that must fail: the same input checks on `update` |
| `direct_tests/test_opportunities_key.leo` | The response key: 4 that must work (kept with the opportunity, replaced by `update`, one per poster, algorithm 2 at 1,568 bytes) and 26 that must fail (a P-256 half whose first byte is 0x00, 0x01, 0x04, 0x06 or 0x07, bits above 31 bytes, more than 2 bytes in the second field; an ML-KEM half with algorithm 0, 3 or 255, algorithm 1 at 1,568, algorithm 2 at 1,184, a length one short or one long of either, empty, the ciphertext's 1,088, far over; and `update` with the same) |
| `direct_tests/test_opportunities_state.leo` | 26 that must fail on what the chain holds: a person's name, an unregistered name, someone else's name, a released name, an id used twice, the eleventh open opportunity, another account's opportunity, a closed one (with a second open, so a check that counts on the open count is not enough), `close` twice, an unknown id, id 0 on `update`, `update` after the name was released, and `update` with a bad response key (either half) |
| `direct_tests/test_opportunities_bound.leo` | The last block a post may land in: 2 that must work and 3 that must fail (a `valid_until` of 0 or 3, directly, or of 2 through `kalux_party_opportunities`) |
| `direct_tests/test_opportunities_admin_check.leo` | The admin check with something posted: a control, and `remove`, `set_open_cap` and `set_opportunity_fee` refused when a program calls them, directly or through the party, with the owner signing |
| `direct_tests/test_opportunities_signer.leo` | Run as a throwaway signer: a control that posts, updates and closes, and each admin function refused |
| `admin_tests/test_opportunities_admin.leo` | Against a copy whose admin check reads the signer: 10 that must work and 13 that must fail (`remove` of an open, a closed and another account's opportunity, removed ones refusing `update` and `close`, the cap at 1 and at 1,000, 0 and 1,001 refused, the fee setting at 1 and back at 0, a reserved name and a name reserved for one account) |

168 tests in all: 34 must work, 134 must fail. `leo test` in this folder runs `tests/` only;
`direct_tests/` and `admin_tests/` run through [`../run_tests.py`](../run_tests.py).

Why three folders: in `leo test` every call comes from a test program, never from an account, so
as deployed every `post` and `update` made by a test is refused. `tests/` checks exactly that.
`direct_tests/` runs against a temporary copy in which the caller check also lets that folder's
test programs and `kalux_party_opportunities` call (they stand in for two signing accounts);
nothing else changes. The runner then calls the committed `post` and `update` with `leo run`, no
line changed: called directly they run and name the signer as the poster, and through
`kalux_party_opportunities` they are refused by the caller check.

A must-fail test only says that something failed. With every check of the program taken out of
a copy but the caller check and the admin check (tried 2026-12-06), 104 of the 122 must-fail
tests of `direct_tests/` and `admin_tests/` fail, because their calls go through. The other 18
are refused without a check of their own: a missing opportunity, an open count that cannot go
below 0, or the admin check that was left in ([`../README.md`](../README.md#tests)).

Not covered by a test, for want of a second height: an opportunity expiring (`update` refused
from `expires_at` on), and the height a status change records.

## Before deploying

Deploy after `kalux_names_v1`. The admin address is Joshua's
(`aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z`, given 2026-12-04), in the
`@admin(address = ...)` annotation on line 453 of `src/main.leo`, the only place it is written;
see [Before deploying](../README.md#before-deploying). It has not been deployed on a local
devnode: do that first, and run each admin function by direct call from the owner and once from
another account.
