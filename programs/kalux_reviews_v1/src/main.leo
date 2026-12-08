// kalux_reviews_v1: reviews from an account that accepted a job offer from the business.
//
// How a review comes to be (programs/README.md, kalux_reviews_v1):
//
//   offer         the business makes a job offer to one customer's account: a private JobOffer
//                 to the customer and a private OfferCopy to the business. The offer id is a hash
//                 computed here from a secret nonce, the customer and the business, so nobody
//                 can guess it and no two offers to different accounts share it.
//   accept        the customer spends the JobOffer and gets a ReviewTicket; the business gets a
//                 JobAccepted. The ticket is minted in the acceptance itself, so from then on the
//                 business cannot hold it back or take it away. The job id, under which the
//                 review will be stored, is a hash computed here from the offer id and a salt
//                 the customer's app makes afresh each time, so an offer that repeats an earlier
//                 offer's nonce still gets a job id of its own. The only public value is
//                 `valid_until`, a height the customer's app names, no later than the offer's
//                 deadline (`accept_by`), and checked against the height. The deadline is private.
//   review        the customer spends the ticket and publishes stars, tags and words under the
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
//                 other value stops new offers until an upgrade adds a paid path.
//
// What is public: each review (the business account, heights, revision, status, stars, tags,
// words), the business's reply, and a per-business index of reviews (`business_count`,
// `business_at`). What is not: the customer's account (never an input of on-chain code, never
// stored), the offer's deadline, and anything per offer, per acceptance or per customer. `accept`
// publishes only the height it is good until. A reader cannot tell from the chain whether two
// reviews share a customer.
//
// What it cannot do: tell a real customer from a second account the business controls. A review
// proves only that an account accepted a job offer that the business account itself signed for
// directly; that no work was done, or that the words are true, is beyond any program. The page
// says exactly that ("From an account that accepted a job offer from this business").
//
// Direct calls only. Every function a person signs starts by checking that its caller
// (`std::ctx::caller()`) is the signer (`std::ctx::signer()`): a program in the middle is refused, so
// a program the business signs for something else cannot make offers or replies in its name, and
// a program the customer signs cannot spend their ticket. The business is then the caller, which
// that line makes the signer. The customer is the owner of the record spent, which only its
// owner can spend.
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

// A review can be written up to 365 days of blocks after the offer's deadline (28,800 a day, which
// is 24 hours only at one block every 3 seconds; while blocks come faster, as on testnet at about
// 2.2 seconds on 2026-12-08, the window is shorter: about 265 24-hour days).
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

// What an offer id is the hash of. `business` is the account that made the offer, `to` the
// customer, `nonce` 31 random bytes the business's app keeps in its vault.
struct OfferSeed {
    tag: field,
    nonce: field,
    to: address,
    business: address,
}

// What a job id is the hash of: the offer accepted and a salt the customer's app makes at random
// for that acceptance. The business chooses the offer id (through its nonce) and the customer the
// salt, so an offer that repeats an earlier offer's nonce still gives a job id of its own.
struct JobSeed {
    tag: field,
    offer_id: field,
    salt: field,
}

// A review as the public mapping holds it. No customer account: nothing here names the author.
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
fn offer_id(nonce: field, to: address, business: address) -> field {
    assert_neq(nonce, 0field);
    let bits: [bool; 253] = Serialize::to_bits_raw(nonce);
    for k: u32 in 248u32..253u32 {
        assert(!bits[k]);
    }
    return Poseidon2::hash_to_field(OfferSeed { tag: OFFER_ID_TAG, nonce: nonce, to: to, business: business });
}

// A job id: the hash of the offer id and the customer's salt, computed in `accept`'s circuit.
fn job_id(offer_id: field, salt: field) -> field {
    return Poseidon2::hash_to_field(JobSeed { tag: JOB_ID_TAG, offer_id: offer_id, salt: salt });
}

fn stars_ok(stars: u8) -> bool {
    return stars >= 1u8 && stars <= 5u8;
}

program kalux_reviews_v1.aleo {
    // To the customer, from `offer`.
    record JobOffer {
        owner: address,      // the customer
        business: address,   // the account that made the offer; no input chooses it
        offer_id: field,     // the offer id, computed in the circuit
        accept_by: u32,      // the last height the offer can be accepted at
        about: [field; 2],   // 32 bytes the two apps use to tie the job to their conversation
    }

    // To the business, from `offer`: its other devices see the offer.
    record OfferCopy {
        owner: address,
        to: address,
        offer_id: field,
        accept_by: u32,
        about: [field; 2],
    }

    // To the customer, from `accept`: the one-use right to review this job.
    record ReviewTicket {
        owner: address,
        business: address,
        offer_id: field,     // the offer accepted, so the ticket can be tied to it
        job: field,          // the job id, computed in the circuit: where the review will be stored
        accept_by: u32,
    }

    // To the business, from `accept`: how it learns its offer was accepted, and under which job
    // id a review of it would be stored.
    record JobAccepted {
        owner: address,
        offer_id: field,
        job: field,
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

    // The business offers a job to `to`. Every input is private. The business is the caller,
    // which must be the signer; `to` must be another account.
    fn offer(
        private to: address,
        private nonce: field,
        private accept_by: u32,
        private about: [field; 2],
    ) -> (JobOffer, OfferCopy, Final) {
        assert_eq(std::ctx::caller(), std::ctx::signer());
        let business: address = std::ctx::caller();
        assert_neq(to, NOBODY);
        assert_neq(to, business);
        assert(accept_by <= MAX_ACCEPT_BY);
        let id: field = offer_id(nonce, to, business);
        return (
            JobOffer { owner: to, business: business, offer_id: id, accept_by: accept_by, about: about },
            OfferCopy { owner: business, to: to, offer_id: id, accept_by: accept_by, about: about },
            final { assert_eq(settings.get_or_use(OFFER_FEE, 0u64), 0u64); },
        );
    }

    // The customer accepts an offer made to them, by height `accept_by` at the latest, and gets
    // the ticket. `salt` is random, made by the customer's app for this acceptance: with it the
    // job id is the customer's as much as the business's. `valid_until` is the last height this
    // acceptance may land at, named by the customer's app and no later than `accept_by`; it is
    // all that goes to the on-chain code: no deadline, no id, no account.
    fn accept(offer: JobOffer, private salt: field, public valid_until: u32) -> (ReviewTicket, JobAccepted, Final) {
        assert_eq(std::ctx::caller(), std::ctx::signer());
        assert(valid_until <= offer.accept_by);
        let job: field = job_id(offer.offer_id, salt);
        return (
            ReviewTicket { owner: offer.owner, business: offer.business, offer_id: offer.offer_id, job: job, accept_by: offer.accept_by },
            JobAccepted { owner: offer.business, offer_id: offer.offer_id, job: job },
            final { assert(std::ctx::block_height() <= valid_until); },
        );
    }

    // The customer publishes the review of the job, once, by `accept_by + REVIEW_WINDOW`. Words
    // may be empty (stars alone). The job's business account must be a business. `valid_until`
    // is the last height this review may land at, named by the customer's app and no later than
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
