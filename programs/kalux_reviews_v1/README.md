# kalux_reviews_v1

Reviews from an account that accepted a job offer from the business, and the job offers that come
before them, with the private hand-off an accepted offer gives each side
(`docs/architecture/HANDOFF.md`, part 3). Not deployed.

What it does and does not keep private is set out in
[`../README.md`](../README.md#kalux_reviews_v1). In short: a business makes a job offer to one
account; accepting it gives the acceptor a one-use review ticket in the same transaction, so from
then on the business cannot hold the review back, and gives each side a private hand-off record a
partner app would make its agreement from (the partner side is being built; no partner app takes a
hand-off yet). The acceptor spends the ticket on one public review of that job. The acceptor's
account is never stored and never an input of on-chain code. The offer's deadlines stay private
too: `accept` and `accept_extended` publish only the height they are good until; which of the two
was called says whether the offer had been extended. `review` publishes its `valid_until` with
the review. **What it cannot do**: tell a real customer from a second account the business
controls, or know whether any work was done. A review says only "from an account that accepted a
job offer from this business".

No payment of any kind: the program imports no token program and moves no money.

- `offer(private to, private nonce, private accept_by, private about, private kind, private terms,
  private partner, private ext)`: the business, directly. Gives a `JobOffer` to `to` and an
  `OfferCopy` to the business. Kind 1 (a business to a worker), 2 (to a customer) or 3 (to another
  business); `terms` the hash of the terms (not 0); `partner` the partner app's id, 0 for none,
  not checked against the list; `ext` 0. The offer id is a hash of everything the offer says but
  its deadline, `Poseidon2::hash_to_field(OfferSeed { tag, nonce, to, business, about, kind, terms,
  partner, ext })`, computed in the circuit; nobody else computes it, both sides read it from their
  records. Refused while the offer fee setting is not 0.
- `extend(copy, private accept_by)`: the business, directly, any number of times; no on-chain
  code. Spends its `OfferCopy`, gives the acceptor a slip (`Extension`) with the later deadline and
  the business a new copy. Moves a deadline only later, never earlier.
- `accept(offer, private salt, private onward, public valid_until)`: the acceptor, directly, by
  `valid_until`, which cannot be past `accept_by`. Gives a `ReviewTicket` to the acceptor, a
  `JobAccepted` to the business and an `Accepted` to `onward` (the account the acceptor names for
  the hand-off: its own by default, never the zero address or the business). The job id is
  `Poseidon2::hash_to_field(JobSeed { tag, offer_id, salt })`, the hand-off value
  `Poseidon2::hash_to_field(HandoffSeed { tag, offer_id, salt, partner })`. The salt is random,
  made by the acceptor's app for each acceptance.
- `accept_extended(offer, slip, private salt, private onward, public valid_until)`: the same, with
  a slip for this offer from this business, later than the offer's deadline; `valid_until` cannot
  be past the slip's.
- `review(ticket, stars, tags, text, public valid_until)`: the acceptor, once per job, by
  `valid_until`, which cannot be past the ticket's `accept_by` plus 365 days of blocks; the
  business account must be a business in `kalux_names_v1`. Stars 1 to 5, 8 tag bits, 0 to 992
  bytes of words. Gives an `Authored` record.
- `revise(authored, stars, tags, text)`: the author, once. `withdraw(authored)`: the author; clears
  the words, stars and tags, and hides and clears the reply.
- `reply(job, text)`: the business the review is about, once per revision, 1 to 992 bytes.
- Admin (by direct call only): `remove` a review, `remove_reply`, `set_offer_fee`, `add_partner`
  (once per id, ever) and `retire_partner` (for good), which keep the public list `partners`.

Compiled size 15,343 bytes; 948,268 constraints over its thirteen functions and seven record
translations (`programs/measure.py`, Leo 4.4.6, 2026-12-16): `offer` 103,427, `extend` 96,614,
`accept` 143,642, `accept_extended` 164,501. Per function and record: `../README.md`, Deployment
sizes. No fee measured.

## Files

| Path | What |
|---|---|
| `src/main.leo` | The program; imports `kalux_names_v1` |
| `program.json` | Leo 4.4.6 manifest; `kalux_party_reviews` and `kalux_relay_reviews` are test-only dependencies |
| `tests/test_kalux_reviews_v1_check.leo` | As deployed: a control, and every function reachable without a record refused from the test program and through a program in the middle (15 must fail). Only `offer`, `set_offer_fee` and `add_partner` are refused there by their caller check alone; `retire_partner`'s two there only show the call does not go through (an id that was never added); its header says where the others' are proven |
| `signer_tests/test_kalux_reviews_v1_signer.leo` | As deployed, as a throwaway signer: a control, `offer` and `set_offer_fee` refused |
| `direct_tests/test_kalux_reviews_v1_direct.leo` | Called directly (the stand-in pass): 21 that must work, with the mappings read back |
| `direct_tests/test_kalux_reviews_v1_input.leo` | Called directly: a control and 21 that must fail on their inputs, the bounds of `valid_until` among them |
| `direct_tests/test_kalux_reviews_v1_state.leo` | Called directly: 2 controls and 24 that must fail on what the chain holds, on who calls, and through a program in the middle (the admin's `remove` and `remove_reply` too, while the owner signs) |
| `direct_tests/test_kalux_reviews_v1_signer.leo` | Called directly, as a throwaway signer: another customer, and 2 that must fail |
| `direct_tests/test_reviews_handoff.leo` | Called directly: the hand-off's cases that need no slip, 11 that must work and 8 that must fail, each beside its twin (the three records, onward, kind, terms, `ext`, partner 0 and an unlisted one, an offer sent twice, two copies with their own deadlines) |
| `extension_tests/test_reviews_extend.leo` | The extension pass (`../run_tests.py`): `extend`, 4 that must work and 5 that must fail |
| `extension_tests/test_reviews_slips.leo` | The extension pass: `accept_extended` and slips, 12 that must work and 15 that must fail |
| `admin_tests/test_kalux_reviews_v1_admin.leo` | The admin's functions called directly (the admin check reads the signer for this folder's test programs only, the caller otherwise): 6 that must work and 10 that must fail |
| `admin_tests/test_reviews_admin_other.leo` | The admin's functions signed by an account that is not the owner: a control and 5 that must fail |
| `admin_tests/test_reviews_partners.leo` | The partner list: 4 that must work and 7 that must fail, `add_partner` and `retire_partner` through `kalux_party_reviews` while the owner signs among them (the id active, so only the admin check refuses) |
| `admin_retire_tests/test_reviews_retire_other.leo` | The retire pass (`../run_tests.py`, `RETIRE_LINES`): the admin pass's copy with `add_partner`'s admin check removed, so a signer who is not the owner adds an id and `retire_partner`'s admin check alone refuses its retiring it, beside the owner's twin: 2 that must work and 1 that must fail |

The refusals that need a record of another account (someone else's slip, offer or copy, a slip
from another business) and the vectors of `docs/architecture/HANDOFF.md`, part 3, are `leo run`
cases with hand-written records, in `../run_tests.py` (`RUN_CASES`).
