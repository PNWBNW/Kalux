# kalux_credentials_v1

A business's word about work a person did for it, or a licence or skill it stands behind: a
credential. One public entry per credential, under the issuing account and an opaque id: the key
of the business name the issuer held when it issued, a status (1 active, 2 replaced, 3 withdrawn)
and two block heights. The words, the person and their account are never inputs and never stored;
the app commits to the words off chain and makes the id from the issuer's address, the person's
holder commitment and the words' root. Not deployed.

- `issue(id)`: the signer, holding a business name (`name_of`, then `info` in `kalux_names_v1`),
  stores the entry, active. Refused when a program calls, the id is 0, the signer holds no name
  or a person's name, or it already used the id in any status.
- `revoke(id, why)`: the account that issued it marks it replaced (`why` 2) or withdrawn (`why`
  3), once. Refused when a program calls, `why` is anything else, there is no such entry under
  the signer, or it is no longer active. The signer need not still hold the name.

Both functions refuse any caller but the signer, so no program can issue or revoke on an
account's behalf. No admin function, no fee and no fee setting, no money, no records, no
counters; the constructor is `@admin`, so the admin can upgrade it during the beta. See
[`../README.md`](../README.md#kalux_credentials_v1).

Compiled size 1.64 KB (1,679 bytes); `issue` 12,807 constraints (17,732 variables), `revoke`
12,274 (17,272), by `leo synthesize`. On a local devnode (the review of 2026-12-06, the
development account as admin in a copy) its deployment paid 3.474085 credits, and Leo's summary
gives `issue` 0.002717 and `revoke` 0.002540.

## Files

| Path | What |
|---|---|
| `src/main.leo` | The program; imports `kalux_names_v1` |
| `program.json` | Leo 4.4.6 manifest; `kalux_party_credentials` and `kalux_party_issuer` are test-only dependencies |
| `tests/test_kalux_credentials_v1.leo` | As deployed: 2 that must work (the names the other tests use register) and 8 that must fail (`issue` and `revoke` from the test program holding a business name; through `kalux_party_credentials` with and without a name; through `kalux_party_issuer`) |
| `direct_tests/test_credentials_direct.leo` | Run by `../run_tests.py` in a pass where this test program and `kalux_party_issuer` stand in for two signing accounts. 8 that must work (issue, read back; two ids; two issuers, the same id; replaced; replaced and withdrawn on two ids; one issuer's revoke leaves the other's; release then revoke; a release leaves the entry) and 23 that must fail (id 0; no name; a person's name; after release; an id used while active, replaced or withdrawn; `why` 0, 1, 4 and 255; an unknown id; id 0; revoking twice, two ways; another account revoking, with and without a name; an id the other account never issued; the reverse; `kalux_party_credentials` in the middle for `issue` and `revoke`, with and without a name of its own) |

41 tests: 10 must work, 31 must fail. `run_tests.py` also runs `leo run` on the committed
program: `issue` and `revoke` called by the signer pass their circuit, and through
`kalux_party_credentials` they are refused by the caller check.

`leo test` cannot tell `issued_at` from `changed_at` after a revoke: every call in a test sees
one height, so a `revoke` that overwrote `issued_at`, or one that left `changed_at` alone, passes
every pass. The devnode run checks both: `issue(5field)` in block 30, then `revoke(5field, 2u8)`
8 blocks later, left `issued_at` 30 and `changed_at` 38
([`../README.md`](../README.md#checked-on-a-local-devnode)).

## Before deploying

Deploy after `kalux_names_v1`. The admin address is in the `@admin(address = ...)` annotation on
line 100 of `src/main.leo`; see [Before deploying](../README.md#before-deploying).
