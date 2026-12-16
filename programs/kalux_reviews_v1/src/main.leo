// kalux_reviews_v1: job offers between accounts, the private hand-off an accepted offer gives
// each side, and reviews from an account that accepted a job offer from the business.
//
// How a review comes to be (programs/README.md, kalux_reviews_v1; the hand-off is
// docs/architecture/HANDOFF.md, part 3):
//
//   offer         the business makes a job offer to one account (the acceptor): a private JobOffer
//                 to it and a private OfferCopy to the business. The offer carries a kind (1 a
//                 job, 2 customer work, 3 business to business), the hash of its terms (the words
//                 travel sealed in the two accounts' conversation), the partner app the business
//                 picked (0: none) and a spare `ext`, which must be 0. The offer id is a hash of
//                 everything the offer says but its deadline, computed here from a secret nonce,
//                 both accounts, `about`, the kind, the terms, the partner and `ext`, so nobody
//                 can guess it and a slip made for one offer fits no other.
//   extend        the business moves its offer's deadline later, any number of times, never
//                 earlier: it spends its OfferCopy and gives the acceptor a private slip
//                 (Extension) and itself a new copy. It has no on-chain code.
//   accept        the acceptor spends the JobOffer, names the onward account that takes the
//                 hand-off to the partner app, and gets a ReviewTicket; the business gets a
//                 JobAccepted and the onward account an Accepted, the two hand-off records. The
//                 ticket is minted in the acceptance itself, so from then on the business cannot
//                 hold it back or take it away. The job id, under which the review will be
//                 stored, is a hash computed here from the offer id and a salt the acceptor's app
//                 makes afresh each time, so an offer that repeats an earlier offer's nonce still
//                 gets a job id of its own; the hand-off value is a hash of the same two under
//                 another tag, with the partner id. The only public value is `valid_until`, a
//                 height the acceptor's app names, no later than the offer's deadline
//                 (`accept_by`), and checked against the height. The deadline is private.
//   accept_extended  the same with a slip: the deadline is the slip's, which must be later.
//   review        the acceptor spends the ticket and publishes stars, tags and words under the
//                 job id, once per job, within REVIEW_WINDOW blocks of the deadline (again by a
//                 public `valid_until` no later than that). The business account must be a
//                 business in kalux_names_v1 (`account_kind`).
//   revise        the author changes the review once.
//   withdraw      the author stops showing it: status 2, words, stars and tags cleared, and the
//                 business's reply hidden and cleared with it.
//   reply         the business answers, once per revision of the review.
//   remove        the admin's moderation tool: status 3, cleared as `withdraw` clears.
//   remove_reply  the admin removes a reply only.
//   set_offer_fee the admin's fee setting. `offer` runs only while it is 0 (no fee in v1), so any
//                 other value stops new offers until an upgrade adds a paid path. It does not stop
//                 `extend` or an acceptance of an offer already made.
//   add_partner   the admin lists a partner app's id, once ever (`partners`); 0 never.
//   retire_partner the admin retires a listed id, for good. `offer` does not read the list.
//
// What is public: each review (the business account, heights, revision, status, stars, tags,
// words), the business's reply, a per-business index of reviews (`business_count`,
// `business_at`), and the partner list (`partners`). What is not: the acceptor's account (never
// an input of on-chain code, never stored), the onward account, the offer's deadlines, its kind,
// terms and partner, and anything per offer, per acceptance or per account. `offer` and `extend`
// publish nothing but that they were called. `accept` and `accept_extended` publish only the
// height they are good until; which of the two was called says whether the offer had been
// extended. A reader cannot tell from the chain whether two reviews share an author.
//
// What it cannot do: tell a real customer from a second account the business controls. A review
// proves only that an account accepted a job offer that the business account itself signed for
// directly; that no work was done, or that the words are true, is beyond any program. The page
// says exactly that ("From an account that accepted a job offer from this business").
//
// Direct calls only. Every function a person signs starts by checking that its caller
// (`std::ctx::caller()`) is the signer (`std::ctx::signer()`): a program in the middle is refused, so
// a program the business signs for something else cannot make or extend offers or reply in its
// name, and a program the acceptor signs cannot spend their offer or ticket. The business is then
// the caller, which that line makes the signer. The acceptor is the owner of the record spent,
// which only its owner can spend.
//
// The admin is the program's owner, the account that deployed it, which the constructor's
// @admin annotation fixes. Its functions accept only a direct call from that account. The
// program imports no token program and moves no money.

import kalux_names_v1.aleo;

// The zero address. Nobody holds its key, so an offer to it could never be accepted.
const NOBODY: address = aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc;

// kalux_names_v1's kind for a business.
const KIND_BUSINESS: u8 = 1u8;

// A review's status, and a reply's.
const SHOWN: u8 = 1u8;
const WITHDRAWN: u8 = 2u8;   // a review withdrawn by its author; a reply hidden with its review
const REMOVED: u8 = 3u8;     // removed by the admin

// A review can be written up to 365 days of 28,800 blocks after the offer's deadline: 24-hour days
// only at one block every 3 s; at testnet's 2.18 s (2026-12-08) the window runs about 265 days.
const REVIEW_WINDOW: u32 = 10_512_000u32;  // 365 x 28,800
// The latest deadline an offer may carry, so that `accept_by + REVIEW_WINDOW` cannot overflow.
const MAX_ACCEPT_BY: u32 = 4_284_455_295u32;  // 4,294,967,295 - REVIEW_WINDOW

// The words of a review or a reply: packed bytes, one letter's size.
const TEXT_BYTES: u16 = 992u16;  // 32 fields of 31 bytes

// How many times a review can be revised.
const MAX_REVISIONS: u8 = 1u8;

// "KALUX::OFFER_ID::v1" read as a little-endian number: the domain tag of an offer id.
const OFFER_ID_TAG: field = 1103035578295017767413945574980733105175544139field;
// "KALUX::JOB_ID::v1" read as a little-endian number: the domain tag of a job id.
const JOB_ID_TAG: field = 16830987217636379432285970194025044263243field;

// Keys of `settings`.
const OFFER_FEE: u8 = 0u8;  // must be 0 for `offer` to run

// "KALUX::HANDOFF::v1" read as a little-endian number: the domain tag of a hand-off value.
const HANDOFF_TAG: field = 4308732727755235320037776036807495142621515field;

// The kinds of offer.
const OFFER_JOB: u8 = 1u8;            // a business to a worker
const OFFER_CUSTOMER_WORK: u8 = 2u8;  // a business to a customer
const OFFER_BUSINESS: u8 = 3u8;       // a business to another business

// A partner's status in `partners`.
const PARTNER_ACTIVE: u8 = 1u8;
const PARTNER_RETIRED: u8 = 2u8;

// What an offer id is the hash of: everything the offer says but its deadline, which `extend`
// moves. So two JobOffer records with one offer id are one offer, sent twice, and a slip made for
// one offer fits no other.
struct OfferSeed {
    tag: field,         // OFFER_ID_TAG
    nonce: field,       // 31 random bytes from the business's app, never 0
    to: address,        // the acceptor
    business: address,  // the caller of `offer`
    about: [field; 2],
    kind: u8,
    terms: field,
    partner: u16,
    ext: field,
}

// What a job id is the hash of: the offer accepted and a salt the acceptor's app makes at random
// for that acceptance. The business chooses the offer id (through its nonce) and the acceptor the
// salt, so an offer that repeats an earlier offer's nonce still gives a job id of its own.
struct JobSeed {
    tag: field,
    offer_id: field,
    salt: field,
}

// What a hand-off value is the hash of: the job id's two inputs under another tag, with the
// partner id. A review makes the job id public; matching it to a hand-off value would take the
// offer id and the acceptor's salt, which are never public.
struct HandoffSeed {
    tag: field,       // HANDOFF_TAG
    offer_id: field,  // the offer accepted
    salt: field,      // the acceptor's salt, the same one the job id takes
    partner: u16,     // the partner id in the offer
}

// A review as the public mapping holds it. No acceptor's account: nothing here names the author.
export struct Review {
    business: address,  // the business account the job was with
    reviewed_at: u32,
    updated_at: u32,
    revision: u8,       // 0, or 1 once revised
    status: u8,         // 1 shown, 2 withdrawn by its author, 3 removed by the admin
    stars: u8,          // 1 to 5; 0 once withdrawn or removed
    tags: u8,           // eight yes-or-no tags, the app's vocabulary; 0 once withdrawn or removed
}

// Packed words and their true length in bytes.
export struct Text {
    length: u16,
    words: [field; 32],
}

// The business's reply to a review.
export struct Reply {
    revision: u8,       // the review's revision it answers
    replied_at: u32,
    status: u8,         // 1 shown, 2 hidden with its review, 3 removed by the admin
    length: u16,
    words: [field; 32],
}

// A key of the per-business index.
export struct Slot {
    business: address,
    index: u32,
}

// An offer id: the hash of the seed, computed in `offer`'s circuit. Fails when the nonce is 0 or
// has anything set above its 31 bytes.
fn offer_id(nonce: field, to: address, business: address, about: [field; 2], kind: u8, terms: field, partner: u16, ext: field) -> field {
    assert_neq(nonce, 0field);
    let bits: [bool; 253] = Serialize::to_bits_raw(nonce);
    for k: u32 in 248u32..253u32 {
        assert(!bits[k]);
    }
    return Poseidon2::hash_to_field(OfferSeed {
        tag: OFFER_ID_TAG, nonce: nonce, to: to, business: business,
        about: about, kind: kind, terms: terms, partner: partner, ext: ext,
    });
}

// A job id: the hash of the offer id and the acceptor's salt, computed in an acceptance's circuit.
fn job_id(offer_id: field, salt: field) -> field {
    return Poseidon2::hash_to_field(JobSeed { tag: JOB_ID_TAG, offer_id: offer_id, salt: salt });
}

// A hand-off value: the hash of the offer id, the acceptor's salt and the partner id, computed in
// an acceptance's circuit.
fn handoff_of(offer_id: field, salt: field, partner: u16) -> field {
    return Poseidon2::hash_to_field(HandoffSeed { tag: HANDOFF_TAG, offer_id: offer_id, salt: salt, partner: partner });
}

fn stars_ok(stars: u8) -> bool {
    return stars >= 1u8 && stars <= 5u8;
}

program kalux_reviews_v1.aleo {
    // To the acceptor, from `offer`. Spent by `accept` or `accept_extended`.
    record JobOffer {
        owner: address,      // the acceptor
        business: address,   // the account that made the offer; no input chooses it
        offer_id: field,     // the offer id, computed in the circuit
        accept_by: u32,      // the last height the offer can be accepted at without a slip
        about: [field; 2],   // 32 bytes the two apps use to tie the job to their conversation
        kind: u8,            // 1, 2 or 3
        terms: field,        // the hash of the terms; never 0
        partner: u16,        // the partner id the business picked; 0: no hand-off
        ext: field,          // spare; 0
    }

    // To the business, from `offer` and from `extend`: its other devices see the offer, and it
    // extends the offer with it. Spent by `extend`.
    record OfferCopy {
        owner: address,      // the business
        to: address,         // the acceptor
        offer_id: field,
        accept_by: u32,      // the offer's latest deadline: the original, or the last extension's
        about: [field; 2],
        kind: u8,
        terms: field,
        partner: u16,
        ext: field,
    }

    // To the acceptor, from `extend`: a slip. The offer now closes at `accept_by`. Spent by
    // `accept_extended`.
    record Extension {
        owner: address,      // the acceptor: the `to` of the OfferCopy spent
        business: address,   // the owner of the OfferCopy spent
        offer_id: field,     // the offer this slip extends
        accept_by: u32,
    }

    // To the acceptor, from an acceptance: the one-use right to review this job.
    record ReviewTicket {
        owner: address,
        business: address,
        offer_id: field,     // the offer accepted, so the ticket can be tied to it
        job: field,          // the job id, computed in the circuit: where the review will be stored
        accept_by: u32,      // the deadline the acceptance used: the offer's, or the slip's
    }

    // To the business, from an acceptance: how it learns its offer was accepted, under which job
    // id a review of it would be stored, and its side of the hand-off. Never spent.
    record JobAccepted {
        owner: address,      // the business
        offer_id: field,
        job: field,
        onward: address,     // the account the acceptor named; it holds the Accepted record
        kind: u8,
        terms: field,
        partner: u16,
        handoff: field,      // the hand-off value, computed in the circuit
        accept_by: u32,      // the deadline the acceptance used: the offer's, or the slip's
        ext: field,
    }

    // To the onward account, from an acceptance: the hand-off. No job id, no member naming the
    // acceptor. Its own record, so that writing a review does not use up the hand-off. Never spent.
    record Accepted {
        owner: address,      // the onward account
        business: address,   // the business that made the offer
        offer_id: field,
        kind: u8,
        terms: field,
        partner: u16,
        handoff: field,      // the same value as in JobAccepted
        accept_by: u32,      // the same value as in JobAccepted
        ext: field,
    }

    // To the author, from `review` and `revise`: the right to revise or withdraw.
    record Authored {
        owner: address,
        job: field,
        revision: u8,
    }

    // job id => its review (one per job).
    mapping reviews: field => Review;
    // job id => the review's words.
    mapping texts: field => Text;
    // job id => the business's reply.
    mapping replies: field => Reply;
    // business account => how many reviews were ever written about it.
    mapping business_count: address => u32;
    // (business account, i) => the job id of its i-th review, counting from 0.
    mapping business_at: Slot => field;
    // OFFER_FEE, set by the admin. Unset means 0.
    mapping settings: u8 => u64;
    // partner id => 1 active, 2 retired. Unset: never added. One entry per partner app, written
    // only by the admin; nothing per offer, per acceptance or per account.
    mapping partners: u16 => u8;

    // The business offers a job to `to`. Every input is private. The business is the caller,
    // which must be the signer; `to` must be another account. `partner` is not checked: the list
    // is the apps' to read (docs/architecture/HANDOFF.md, part 9).
    fn offer(
        private to: address,
        private nonce: field,
        private accept_by: u32,
        private about: [field; 2],
        private kind: u8,
        private terms: field,
        private partner: u16,
        private ext: field,
    ) -> (JobOffer, OfferCopy, Final) {
        assert_eq(std::ctx::caller(), std::ctx::signer());
        let business: address = std::ctx::caller();
        assert_neq(to, NOBODY);
        assert_neq(to, business);
        assert(accept_by <= MAX_ACCEPT_BY);
        assert(kind >= OFFER_JOB && kind <= OFFER_BUSINESS);
        assert_neq(terms, 0field);
        assert_eq(ext, 0field);
        let id: field = offer_id(nonce, to, business, about, kind, terms, partner, ext);
        return (
            JobOffer {
                owner: to, business: business, offer_id: id, accept_by: accept_by, about: about,
                kind: kind, terms: terms, partner: partner, ext: ext,
            },
            OfferCopy {
                owner: business, to: to, offer_id: id, accept_by: accept_by, about: about,
                kind: kind, terms: terms, partner: partner, ext: ext,
            },
            final { assert_eq(settings.get_or_use(OFFER_FEE, 0u64), 0u64); },
        );
    }

    // The business moves its offer's deadline later: a slip to the acceptor and a new copy to
    // itself, the same but for `accept_by`. No on-chain code: nothing is public but the call. It
    // reads no height, so it also revives an offer whose deadline has passed; the acceptor still
    // chooses.
    fn extend(copy: OfferCopy, private accept_by: u32) -> (Extension, OfferCopy) {
        assert_eq(std::ctx::caller(), std::ctx::signer());
        assert(accept_by > copy.accept_by);
        assert(accept_by <= MAX_ACCEPT_BY);
        return (
            Extension { owner: copy.to, business: copy.owner, offer_id: copy.offer_id, accept_by: accept_by },
            OfferCopy {
                owner: copy.owner, to: copy.to, offer_id: copy.offer_id, accept_by: accept_by, about: copy.about,
                kind: copy.kind, terms: copy.terms, partner: copy.partner, ext: copy.ext,
            },
        );
    }

    // The acceptor accepts an offer made to it, by height `accept_by` at the latest, and gets the
    // ticket; the business gets JobAccepted and `onward` gets Accepted. `salt` is random, made by
    // the acceptor's app for this acceptance: with it the job id is the acceptor's as much as the
    // business's. `onward` is the account the acceptor names for the partner app: its own by
    // default, never the zero address or the business. `valid_until` is the last height this
    // acceptance may land at, named by the acceptor's app and no later than `accept_by`; it is
    // all that goes to the on-chain code: no deadline, no id, no account. All three records are
    // made whatever the partner id, 0 included.
    fn accept(offer: JobOffer, private salt: field, private onward: address, public valid_until: u32)
        -> (ReviewTicket, JobAccepted, Accepted, Final) {
        assert_eq(std::ctx::caller(), std::ctx::signer());
        assert_neq(onward, NOBODY);
        assert_neq(onward, offer.business);
        assert(valid_until <= offer.accept_by);
        let job: field = job_id(offer.offer_id, salt);
        let handoff: field = handoff_of(offer.offer_id, salt, offer.partner);
        return (
            ReviewTicket { owner: offer.owner, business: offer.business, offer_id: offer.offer_id, job: job, accept_by: offer.accept_by },
            JobAccepted {
                owner: offer.business, offer_id: offer.offer_id, job: job, onward: onward,
                kind: offer.kind, terms: offer.terms, partner: offer.partner, handoff: handoff,
                accept_by: offer.accept_by, ext: offer.ext,
            },
            Accepted {
                owner: onward, business: offer.business, offer_id: offer.offer_id,
                kind: offer.kind, terms: offer.terms, partner: offer.partner, handoff: handoff,
                accept_by: offer.accept_by, ext: offer.ext,
            },
            final { assert(std::ctx::block_height() <= valid_until); },
        );
    }

    // The same, with a slip from `extend`: the slip must be for this offer, from its business,
    // and later than the offer's own deadline, and the three records carry the slip's deadline.
    fn accept_extended(offer: JobOffer, slip: Extension, private salt: field, private onward: address,
                       public valid_until: u32) -> (ReviewTicket, JobAccepted, Accepted, Final) {
        assert_eq(std::ctx::caller(), std::ctx::signer());
        assert_eq(slip.offer_id, offer.offer_id);
        assert_eq(slip.business, offer.business);
        assert(slip.accept_by > offer.accept_by);
        assert_neq(onward, NOBODY);
        assert_neq(onward, offer.business);
        assert(valid_until <= slip.accept_by);
        let job: field = job_id(offer.offer_id, salt);
        let handoff: field = handoff_of(offer.offer_id, salt, offer.partner);
        return (
            ReviewTicket { owner: offer.owner, business: offer.business, offer_id: offer.offer_id, job: job, accept_by: slip.accept_by },
            JobAccepted {
                owner: offer.business, offer_id: offer.offer_id, job: job, onward: onward,
                kind: offer.kind, terms: offer.terms, partner: offer.partner, handoff: handoff,
                accept_by: slip.accept_by, ext: offer.ext,
            },
            Accepted {
                owner: onward, business: offer.business, offer_id: offer.offer_id,
                kind: offer.kind, terms: offer.terms, partner: offer.partner, handoff: handoff,
                accept_by: slip.accept_by, ext: offer.ext,
            },
            final { assert(std::ctx::block_height() <= valid_until); },
        );
    }

    // The acceptor publishes the review of the job, once, by `accept_by + REVIEW_WINDOW`. Words
    // may be empty (stars alone). The job's business account must be a business. `valid_until`
    // is the last height this review may land at, named by the acceptor's app and no later than
    // the end of the window, so the deadline itself is never public.
    fn review(ticket: ReviewTicket, public stars: u8, public tags: u8, public text: Text, public valid_until: u32) -> (Authored, Final) {
        assert_eq(std::ctx::caller(), std::ctx::signer());
        assert(stars_ok(stars));
        assert(text.length <= TEXT_BYTES);
        assert(valid_until <= ticket.accept_by + REVIEW_WINDOW);
        let job: field = ticket.job;
        let business: address = ticket.business;
        return (
            Authored { owner: ticket.owner, job: job, revision: 0u8 },
            final {
                let height: u32 = std::ctx::block_height();
                assert(height <= valid_until);
                assert(!reviews.contains(job));
                assert_eq(kalux_names_v1.aleo::account_kind.get(business), KIND_BUSINESS);
                reviews.set(job, Review {
                    business: business,
                    reviewed_at: height,
                    updated_at: height,
                    revision: 0u8,
                    status: SHOWN,
                    stars: stars,
                    tags: tags,
                });
                texts.set(job, text);
                let n: u32 = business_count.get_or_use(business, 0u32);
                business_at.set(Slot { business: business, index: n }, job);
                business_count.set(business, n + 1u32);
            },
        );
    }

    // The author changes a shown review, once.
    fn revise(authored: Authored, public stars: u8, public tags: u8, public text: Text) -> (Authored, Final) {
        assert_eq(std::ctx::caller(), std::ctx::signer());
        assert(stars_ok(stars));
        assert(text.length <= TEXT_BYTES);
        assert(authored.revision < MAX_REVISIONS);
        let job: field = authored.job;
        let revision: u8 = authored.revision + 1u8;
        return (
            Authored { owner: authored.owner, job: job, revision: revision },
            final {
                let current: Review = reviews.get(job);
                assert_eq(current.status, SHOWN);
                assert(current.revision < MAX_REVISIONS);
                reviews.set(job, Review {
                    business: current.business,
                    reviewed_at: current.reviewed_at,
                    updated_at: std::ctx::block_height(),
                    revision: current.revision + 1u8,
                    status: SHOWN,
                    stars: stars,
                    tags: tags,
                });
                texts.set(job, text);
            },
        );
    }

    // The author stops showing the review. Its words, stars and tags are cleared from the
    // mappings (the chain's history keeps them), and the reply goes with it.
    fn withdraw(authored: Authored) -> Final {
        assert_eq(std::ctx::caller(), std::ctx::signer());
        let job: field = authored.job;
        return final {
            let current: Review = reviews.get(job);
            assert_eq(current.status, SHOWN);
            clear(job, current, WITHDRAWN, std::ctx::block_height());
        };
    }

    // The business answers a shown review of a job it did, once per revision of the review.
    fn reply(public job: field, public text: Text) -> Final {
        assert_eq(std::ctx::caller(), std::ctx::signer());
        let business: address = std::ctx::caller();
        assert(text.length >= 1u16 && text.length <= TEXT_BYTES);
        return final {
            let current: Review = reviews.get(job);
            assert_eq(current.status, SHOWN);
            assert_eq(current.business, business);
            let had: bool = replies.contains(job);
            let earlier: Reply = replies.get_or_use(job, empty_reply());
            assert(!had || earlier.revision != current.revision);
            replies.set(job, Reply {
                revision: current.revision,
                replied_at: std::ctx::block_height(),
                status: SHOWN,
                length: text.length,
                words: text.words,
            });
        };
    }

    // Admin: removes a review, shown or withdrawn, and hides its reply. Cleared as `withdraw` clears.
    fn remove(public job: field) -> Final {
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            let current: Review = reviews.get(job);
            assert_neq(current.status, REMOVED);
            clear(job, current, REMOVED, std::ctx::block_height());
        };
    }

    // Admin: removes a reply only. The review stays as it is.
    fn remove_reply(public job: field) -> Final {
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            let current: Reply = replies.get(job);
            assert_neq(current.status, REMOVED);
            replies.set(job, Reply {
                revision: current.revision,
                replied_at: current.replied_at,
                status: REMOVED,
                length: 0u16,
                words: [0field; 32],
            });
        };
    }

    // Admin: the offer fee. `offer` runs only while it is 0, so any other value stops new offers
    // until an upgrade adds a paid path.
    fn set_offer_fee(public fee: u64) -> Final {
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            settings.set(OFFER_FEE, fee);
        };
    }

    // Admin: lists a partner app's id, once ever. 0 is never a partner: it means no hand-off.
    fn add_partner(public id: u16) -> Final {
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            assert_neq(id, 0u16);
            assert(!partners.contains(id));
            partners.set(id, PARTNER_ACTIVE);
        };
    }

    // Admin: retires an active partner, for good. A partner that comes back gets a new id.
    fn retire_partner(public id: u16) -> Final {
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            assert_eq(partners.get(id), PARTNER_ACTIVE);
            partners.set(id, PARTNER_RETIRED);
        };
    }

    // Sets a review's status (withdrawn or removed), clears its words, stars and tags, and hides
    // and clears its reply, if it has one. A reply the admin removed keeps that status.
    final fn clear(job: field, current: Review, status: u8, height: u32) {
        reviews.set(job, Review {
            business: current.business,
            reviewed_at: current.reviewed_at,
            updated_at: height,
            revision: current.revision,
            status: status,
            stars: 0u8,
            tags: 0u8,
        });
        texts.set(job, Text { length: 0u16, words: [0field; 32] });
        if replies.contains(job) {
            let r: Reply = replies.get(job);
            replies.set(job, Reply {
                revision: r.revision,
                replied_at: r.replied_at,
                status: r.status == REMOVED ? REMOVED : WITHDRAWN,
                length: 0u16,
                words: [0field; 32],
            });
        }
    }

    final fn empty_reply() -> Reply {
        return Reply { revision: 0u8, replied_at: 0u32, status: 0u8, length: 0u16, words: [0field; 32] };
    }

    @admin(address = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z")
    constructor() {}
}
