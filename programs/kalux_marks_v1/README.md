# kalux_marks_v1

Business marks. A mark is a public statement by a marker, an account the admin adds, that at a
given block it checked some facts about the business account that holds, or has been given, a
name. It says what was checked, never more: not the business's work, prices, licences or staff.
The holder accepts a mark on chain before the app shows it. Not deployed.

- `add_marker(marker)`: the admin adds a marker account, once ever. The admin may add itself.
- `retire_marker(marker, void_from)`: the admin retires a marker from a height on (not above the
  current height). Its marks from that height stop showing, its ends from that height are
  ignored, and it can make no new mark or end. It can run again to move the height earlier, never
  later. A retired account cannot be added again.
- `mark(key, account, checks, domain_len, domain, evidence, days)`: a trusted marker marks a name
  key for an account that holds it as a business name, or for which `kalux_names_v1`
  `reserve_for` keeps it while nobody holds it. Check bits, a domain of 4 to 253 bytes (or none),
  a salted commitment to the marker's evidence, 1 to 400 days. Refused for the marker's own
  account, an account whose kind is already person, and over a standing mark another trusted
  marker made (the admin may replace it). A renewal is a new mark and needs a new accept. (An
  account a name is kept for has no kind until it registers; if it then registers another name as
  a person, the mark stays public beside it, and the app never shows it.)
- `unmark(key)`: a trusted marker ends a mark: its own, a retired marker's, or (the admin) any.
- `accept_mark(checks, domain_len, domain, evidence)`: the holder accepts the mark on the business
  name it holds now, while the mark is not ended or expired, once. The inputs are what the holder
  read in the mark; the mark in the mapping must hold exactly those, so a mark replaced after the
  holder read it is not accepted in its place.
- `drop_mark()`: the holder ends the mark on the name it holds now.

An end made by a marker the admin then retired from a height at or below that end does not count:
the app ignores it, and `unmark` and `drop_mark` take the mark as not ended, so a trusted marker
or the holder can end it. `accept_mark` does not; a mark ended before it was accepted needs a new
mark.

`mark`, `unmark` and `accept_mark` take only a call in which the caller is the signer, so no
program can mark or accept, and a name a program holds can never show a mark. The admin's
functions take only a direct call from the program's owner. `drop_mark` takes any caller, for the
name that caller holds. No name is ever an input of the holder's functions: the key is read from
`name_of[caller]`. An end records only who ended it: the holder (with `drop_mark` or, if the
holder is itself a marker, `unmark`) or a marker. No reason is public.

Every mark is public on purpose, so anyone can list every marked business's account, name key and
domain. No fee, no fee setting, no money: the program imports no token program. The constructor is
`@admin`, so the admin can upgrade it during the beta. See
[`../README.md`](../README.md#kalux_marks_v1).

Compiled size 8.47 KB (8,671 bytes); 88,320 constraints in all: `mark` 22,315, `accept_mark`
19,388, `retire_marker` 12,294, `add_marker` 11,785, `unmark` 11,772, `drop_mark` 10,766. No fee
measured.

## Files

| Path | What |
|---|---|
| `src/main.leo` | The program; imports `kalux_names_v1` |
| `program.json` | Leo 4.4.6 manifest; `kalux_party_marks` and `kalux_party_marks_two` are test-only dependencies |
| `tests/test_kalux_marks_v1_check.leo` | As deployed: a control, then `add_marker`, `retire_marker`, `mark`, `unmark` and `accept_mark` refused when a program calls them, directly or through `kalux_party_marks`; `drop_mark` with no name and with no mark |
| `signer_tests/test_kalux_marks_v1_signer.leo` | As deployed, as a throwaway signer: a control that registers, and both admin functions refused |
| `admin_tests/test_kalux_marks_v1_admin.leo` | Against a copy whose admin check reads the signer: 4 that must work (add, the admin adds itself, retire, retire again earlier) and 8 that must fail (the zero address, adding twice, adding a retired marker, retiring one never added, above the height, `void_from` not below the stored one three ways) |
| `marker_tests/test_kalux_marks_v1_marker.leo` | The marker pass: 16 marks that must work (every field read back, 1 and 400 days, bit 8 alone, bit 16, every bit with a 253-byte domain, a 4-byte domain, two fields, another holder, renewals, over an ended, dropped or retired marker's mark, the admin over a standing one, a key kept for the account) and 11 that must fail (not a marker, the admin before it adds itself, retired, its own account, a key held by nobody and kept for nobody, held by another, a person's name, released, kept for nobody, for another account, for an account whose kind is person) |
| `marker_tests/test_kalux_marks_v1_ends.leo` | 8 that must work (ending its own, an accepted one, a retired marker's by another, the admin's of another's; a trusted marker and the holder ending a mark whose end does not count, the holder also when the admin's own marker account made that end; a control in which a holder that is a marker drops) and 13 that must fail (not a marker two ways, one of them turning on the marker check alone; retired; a mark over another trusted marker's standing mark and over the admin's; ending another's; no mark; twice; after a drop; a marker and the holder ending again after the holder's own end, the holder being a voided marker; `retire_marker` and `add_marker` through `kalux_party_marks` with a marker in place) |
| `marker_tests/test_kalux_marks_v1_holder.leo` | 7 that must work (accept, accept by another holder, the reserved path from `reserve_for` to accept for the test program and for another holder, accepting a replacement by naming it, drop, drop after accept) and 20 that must fail (accept with no name, by a person's name, a kept name registered as a person's, no mark, a mark whose holder is another account; naming the mark that was replaced, other checks, another length, another domain, another evidence commitment; after an end that does not count; twice, after an end, a drop or a release; drop with no name, for another name, for another holder's mark, twice, after an end) |
| `marker_tests/test_kalux_marks_v1_input.leo` | `mark`'s inputs: 2 controls and 16 that must fail (key 0, account zero, evidence 0, days 0 and 401, a domain bit with no domain, lengths 3 and 254, a field past the length set; with no domain, checks 0, bit 4 alone and with bit 8, a length or a domain with no domain bit) |
| `marker_tests/test_kalux_marks_v1_msigner.leo` | The marker pass as a throwaway signer, never a marker: a control, `mark` and `unmark` refused, and it cannot add itself |
| `expiry_tests/test_kalux_marks_v1_expiry.leo` | The expiry pass, a copy whose day is 0 blocks, so a mark expires at the height it is made: 4 that must work (the control, another trusted marker marking over the expired mark, its marker and its holder ending it) and 1 that must fail (`accept_mark` at `expires_at`) |

131 tests: 44 must work, 87 must fail (as deployed 17, admin pass 12, marker pass 97, expiry pass
5), and the run-directly pass (`run_tests.py`): `leo run` on the committed program, with nothing
changed, shows `mark`, `unmark` and `accept_mark` pass their circuits when the signer calls
directly and are refused by the caller check (`assert.eq self.caller self.signer`) through
`kalux_party_marks`, while `drop_mark` passes through it.

Not covered by a Leo test, for want of a second height: a mark whose name changed hands after the
365-day hold, and the height at which an end stops counting (every test retires the marker from
height 1, far below the end, so neither an end at exactly `void_from`, which does not count, nor
one below it, which counts, is tried; [Before deploying](../README.md#before-deploying), step 9,
has both for the local devnode). Three asserts in `mark` have a second
refusal behind them while `kalux_names_v1` is as it is (key 0, the zero address, the held name's
kind): take one out and the name check or the account's kind still refuses the call, so no test
turns on them alone. The same holds for the kind check in `accept_mark`, now that
`kalux_names_v1`'s `register` refuses a kept name as a person's (#42). They stay, in case that
program changes. The app's display rules (`markStanding`) are app code.

## Before deploying

Deploy after `kalux_names_v1`. The admin address is in the `@admin(address = ...)` annotation on
line 307 of `src/main.leo`; see [Before deploying](../README.md#before-deploying). Once deployed,
the admin adds the marker accounts (`add_marker`); the admin account itself marks only if it adds
itself.
