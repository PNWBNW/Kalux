# kalux_requests_v1

Customers' requests for work, one field of work each, and businesses' sealed answers. Not deployed.

What it does and does not keep private is set out in
[`../README.md`](../README.md#kalux_requests_v1). In short: a request is listed under one field and
only a business name registered in that field can answer it (this sorts answers by field and
keeps nobody out: a business name in any field is free, and a business can move its name to
another field at once); the customer's account is never stored, since a request is keyed by the
hash of a secret only the customer's vault holds, and the app must send `post` and `close` with a
private fee, since a public fee names the payer; the business's app must seal its answer to a key
the request carries (being built: the program stores whatever bytes it is given). **A request's words are public**:
anyone who reads the chain can read them, and which business answered which request is public too.

- `post(private secret, field_of_work, answer_key, days, body)`: the id is computed from the secret
  in the circuit. Answer key 33 to 1,612 bytes (room for a P-256 key and an ML-KEM-1024
  encapsulation key), body 1 to 1,488, open 1 to 30 days. Free in v1, refused while the request
  fee setting is not 0.
- `close(private secret)`: only the holder of the secret can close; the signing account is not
  checked or stored.
- `answer(request, reply)`: an account holding a business name in the request's field, once per
  request, while it is open and before it expires. Reply 1 to 2,976 sealed bytes.
- Admin (by direct call only): `remove` a request, `set_request_fee`.

Compiled size 26.94 KB; `post` 233,428 constraints, `close` 165,091 (SHA3-256 of the secret),
`answer` 76,452. No fee measured.

## Files

| Path | What |
|---|---|
| `src/main.leo` | The program; imports `kalux_names_v1` |
| `program.json` | Leo 4.4.6 manifest; `kalux_party_requests` is a test-only dependency |
| `tests/test_kalux_requests_v1.leo` | 9 calls that must work: post, answer, close; the largest and smallest sizes; two answers from two businesses; two fields; closing from another account with the secret; answering or closing one of two; one account answering in two fields by moving its name (a known limit, recorded) |
| `tests/test_kalux_requests_v1_input.leo` | 13 that must fail on their inputs: a secret of 0 or with bits above 31 bytes (post and close), field 0, keys under 33 and over 1,612 bytes, 0 and 31 days, bodies and replies of 0 and over their limits |
| `tests/test_kalux_requests_v1_state.leo` | 12 that must fail on what the chain holds: the same secret twice, the wrong secret, closing twice or an unknown request, answering a closed or unknown request, answering twice, by a person, with no name, from another field, after a release, and a second account answering its own closed request |
| `tests/test_kalux_requests_v1_check.leo` | The admin check: a control, and `remove` and `set_request_fee` refused when a program calls them, directly or through `kalux_party_requests` |
| `admin_tests/test_kalux_requests_v1_admin.leo` | Against a copy whose admin check reads the signer: 4 that must work and 5 that must fail (removed requests, the fee setting) |
| `signer_tests/test_kalux_requests_v1_signer.leo` | As a throwaway signer: a control that posts, and both admin functions refused |

50 tests in all: 15 must work, 35 must fail. The two ids the tests use (secrets 1 and 2) are
asserted by `packages/chain`'s `requestId` tests too.

## Before deploying

Deploy after `kalux_names_v1`. The admin address is in the `@admin(address = ...)` annotation on
line 286 of `src/main.leo`; see [Before deploying](../README.md#before-deploying).
