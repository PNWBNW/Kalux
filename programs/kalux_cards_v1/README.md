# kalux_cards_v1

The card each account gets, shown on its profile: one public entry per name key with the account
that issued it, the height it was issued at and whether it is shown. The picture is never stored;
the app draws it from the name and the height. Nothing counts anything an account does. Not
deployed.

- `issue(shown)`: the caller's card, for the name it holds now (`name_of[caller]` in
  `kalux_names_v1`). Refused with no name, or when the caller already holds the card for it. A card
  left by an earlier holder of the name is replaced.
- `set_shown(shown)`: the holder shows or hides its card. Refused with no name, no card, someone
  else's card, or a card already as asked.

Neither function takes a name, so no person's name appears in a transaction. Hiding asks honest
apps not to draw the card; it does not erase that it was issued. No admin function, no fee, no
money; the constructor is `@admin`, so the admin can upgrade it during the beta. See
[`../README.md`](../README.md#kalux_cards_v1).

Compiled size 1.30 KB; 11,250 constraints per function. No fee measured.

## Files

| Path | What |
|---|---|
| `src/main.leo` | The program; imports `kalux_names_v1` |
| `program.json` | Leo 4.4.6 manifest; `kalux_party_cards` is a test-only dependency |
| `tests/test_kalux_cards_v1.leo` | 6 that must work (issue shown, issue hidden then show, a person's card, two accounts, a name taken back keeps its card and height, show and hide again) and 10 that must fail (no name, issuing twice, after a release, issuing again after taking the name back, switching with no card or no name, showing a shown card, hiding a hidden one, after a release, someone else's card) |

16 tests: 6 must work, 10 must fail. Not covered, for want of a second height: a card replaced by
a new holder after the name's 365-day hold.

## Before deploying

Deploy after `kalux_names_v1`. The admin address is in the `@admin(address = ...)` annotation on
line 68 of `src/main.leo`; see [Before deploying](../README.md#before-deploying).
