# kalux_listings_v1

The directory of business listings. A business account publishes a listing under its registered
business name: whether it is taking clients, and a body (headline, area, description; 1,488 bytes
packed). Listings are public on purpose. Not deployed.

The full interface, the public state and the admin's powers are in
[`../README.md`](../README.md#kalux_listings_v1). In short:

- `publish`: the business name is in the clear, since a listing publishes it; the program computes
  its key in the circuit as `kalux_names_v1` does, and the caller must own a business name with
  that key. The field of work is copied from the name's entry, never an input. A business that
  moves its name to another field leaves its old listings under the old field until it withdraws
  them; readers hide them by comparing the name's field with the listing's. At most 5 listed
  listings per account by default; free in v1, refused while the listing fee setting is not 0.
- `update`: the poster changes the body and the taking-clients switch while the listing is listed,
  the poster still owns the name, and the name's field of work is still the listing's.
- `withdraw`: the poster withdraws it for good; it need not still own the name.
- Admin (the account that deployed the program, by direct call only): `remove` a listing,
  `set_open_cap` (1 to 100), `set_listing_fee`.
- The directory is read newest first through `board_count` and `board_at`, one field's listings
  through `field_count` and `field_at`, a business's through `business_count` and `business_at`.

Compiled size 27.84 KB; `publish` is 199,417 constraints (the name's SHA3-256). No fee measured.

## Files

| Path | What |
|---|---|
| `src/main.leo` | The program; imports `kalux_names_v1` |
| `program.json` | Leo 4.4.6 manifest; `kalux_party_listings` is a test-only dependency |
| `tests/test_kalux_listings_v1.leo` | 9 calls that must work, with listings, indexes and counts read back: publish, update, withdraw; two businesses in two fields; withdraw after the name is released; update after taking the name back; a name moved to another field leaving its old listing listed there (a known limit, recorded); one id used by two accounts; up to the cap |
| `tests/test_kalux_listings_v1_input.leo` | 9 that must fail on their inputs: id 0, a business field with bits above its 31 bytes, a name's key or 0 as the business, bodies of 0, 1,489 and 65,535 bytes on `publish`, and of 0 and 1,489 on `update` |
| `tests/test_kalux_listings_v1_state.leo` | 15 that must fail on what the chain holds: a person's name, a name nobody holds, someone else's, a released one, an id used twice, someone else's listing, a withdrawn or unknown listing, withdrawing twice (with a second listing listed), update after release or after the name's field changed, over the cap |
| `tests/test_kalux_listings_v1_check.leo` | The admin check: a control, and `remove`, `set_open_cap` and `set_listing_fee` refused when a program calls them, directly or through `kalux_party_listings`, with the owner signing |
| `admin_tests/test_kalux_listings_v1_admin.leo` | Run by `../run_tests.py` against a copy whose admin check reads the signer: 6 that must work and 8 that must fail (removed listings, the cap, the fee setting) |
| `signer_tests/test_kalux_listings_v1_signer.leo` | Run as a throwaway signer by `../run_tests.py`: a control that publishes, and the three admin functions refused |

56 tests in all: 17 must work, 39 must fail.

## Before deploying

Deploy after `kalux_names_v1`. The admin address is Joshua's, in the `@admin(address = ...)`
annotation on line 292 of `src/main.leo`, the only place it is written; see
[Before deploying](../README.md#before-deploying).
