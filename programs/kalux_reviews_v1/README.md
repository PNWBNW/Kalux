# kalux_reviews_v1

Reviews from an account that accepted a job offer from the business. Not deployed.

What it does and does not keep private is set out in
[`../README.md`](../README.md#kalux_reviews_v1). In short: a business makes a job offer to one
customer's account; accepting it gives the customer a one-use review ticket in the same
transaction, so from then on the business cannot hold the review back; the customer spends the
ticket on one public review of that job. The customer's account is never stored and never an
input of on-chain code, and `accept` publishes only the offer's deadline. **What it cannot do**:
tell a real customer from a second account the business controls, or know whether any work was
done. A review says only "from an account that accepted a job offer from this business".

No payment of any kind: the program imports no token program and moves no money.

- `offer(private to, private nonce, private accept_by, private about)`: the business, directly.
  Gives a `JobOffer` to `to` and an `OfferCopy` to the business. The job id is
  `Poseidon2::hash_to_field(JobSeed { tag, nonce, to, business })`, computed in the circuit; nobody
  else computes it, both sides read it from their records. Refused while the offer fee setting is
  not 0.
- `accept(offer)`: the customer, directly, by `accept_by`. Gives a `ReviewTicket` to the customer
  and a `JobAccepted` to the business.
- `review(ticket, stars, tags, text)`: the customer, once per job, by `accept_by` plus 365 days of
  blocks; the business account must be a business in `kalux_names_v1`. Stars 1 to 5, 8 tag bits,
  0 to 992 bytes of words. Gives an `Authored` record.
- `revise(authored, stars, tags, text)`: the author, once. `withdraw(authored)`: the author; clears
  the words, stars and tags, and hides and clears the reply.
- `reply(job, text)`: the business the review is about, once per revision, 1 to 992 bytes.
- Admin (by direct call only): `remove` a review, `remove_reply`, `set_offer_fee`.

Compiled size 9.91 KB; 397,280 constraints over its nine functions and 97,426 over its five record
translations (`leo synthesize`, Leo 4.4.6). `offer` 78,255 with Poseidon2 (82,633 with BHP256,
measured). No fee measured.

## Files

| Path | What |
|---|---|
| `src/main.leo` | The program; imports `kalux_names_v1` |
| `program.json` | Leo 4.4.6 manifest; `kalux_party_reviews` and `kalux_relay_reviews` are test-only dependencies |
| `tests/test_kalux_reviews_v1_check.leo` | As deployed: a control, and every function reachable without a record refused from the test program and through a program in the middle (11 must fail) |
| `signer_tests/test_kalux_reviews_v1_signer.leo` | As deployed, as a throwaway signer: a control, `offer` and `set_offer_fee` refused |
| `direct_tests/test_kalux_reviews_v1_direct.leo` | Called directly (the stand-in pass): 16 that must work, with the mappings read back |
| `direct_tests/test_kalux_reviews_v1_input.leo` | Called directly: a control and 17 that must fail on their inputs |
| `direct_tests/test_kalux_reviews_v1_state.leo` | Called directly: 19 that must fail on what the chain holds, on who calls, and through a program in the middle |
| `direct_tests/test_kalux_reviews_v1_signer.leo` | Called directly, as a throwaway signer: another customer, and 2 that must fail |
| `admin_tests/test_kalux_reviews_v1_admin.leo` | The admin's functions called directly: 6 that must work and 9 that must fail |
| `admin_tests/test_reviews_admin_other.leo` | The admin's functions signed by an account that is not the owner: a control and 3 that must fail |
