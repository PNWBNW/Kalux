// kalux_cards_v1: the card each account gets, shown on its profile.
//
// One public entry per name key (kalux_names_v1): the account that holds the card, the block
// height it was issued at (where the account's time on this app counts from), and whether the
// owner shows it. The picture is never stored; the app draws it from the name and the height.
// Nothing here counts anything an account does (docs/plan/PLAN.md, decision 7).
//
//   issue      the caller's card, for the name it holds now, shown or hidden as it chooses
//   set_shown  the owner's switch: show or hide the card
//
// Neither function takes a name or a key. Each reads the caller's own name from kalux_names_v1
// (`name_of[caller]`, set while the caller holds a name, removed when it releases it) in its
// on-chain code, so a card can only ever be issued or switched by the account that holds the
// name, and no person's name is ever an input. Reading a mapping is not a call, so each function
// is a single program call.
//
// A card is bound to its name's key, not to an account, and there is no transfer. If a name
// changes hands (released, then registered by another account after the hold), the old card
// still names the old holder; the new holder can issue a new card, which replaces it. If the same
// account releases and takes back its name, its card stays as it was, with its first height.
// The app shows a card only while `owner_of[key]` (kalux_names_v1) is the card's holder.
//
// Hiding a card tells every honest app not to draw it. It cannot erase that the card was issued:
// the issue is a public transaction and the chain keeps its history.
//
// The program has no admin function and moves no money. The constructor is @admin, so the admin
// can upgrade it during the beta.

import kalux_names_v1.aleo;

// The one entry a card has.
export struct Card {
    holder: address,  // the account that issued it, which held the name then
    issued_at: u32,   // block height
    shown: bool,      // the holder's choice
}

program kalux_cards_v1.aleo {
    // name key => the card.
    mapping cards: field => Card;

    // Issues the caller's card for the name it holds. Refused when the caller holds no name, or
    // already holds the card for it. A card left by an earlier holder of the name is replaced.
    fn issue(public shown: bool) -> Final {
        let holder: address = std::ctx::caller();
        return final {
            let key: field = kalux_names_v1.aleo::name_of.get(holder);
            if cards.contains(key) {
                assert_neq(cards.get(key).holder, holder);
            }
            cards.set(key, Card { holder: holder, issued_at: std::ctx::block_height(), shown: shown });
        };
    }

    // Shows or hides the caller's card. Refused when the caller holds no name, the card for it is
    // not the caller's, or the card is already as asked (so a stale app cannot pay for nothing).
    fn set_shown(public shown: bool) -> Final {
        let holder: address = std::ctx::caller();
        return final {
            let key: field = kalux_names_v1.aleo::name_of.get(holder);
            let card: Card = cards.get(key);
            assert_eq(card.holder, holder);
            assert_neq(card.shown, shown);
            cards.set(key, Card { holder: holder, issued_at: card.issued_at, shown: shown });
        };
    }

    @admin(address = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z")
    constructor() {}
}
