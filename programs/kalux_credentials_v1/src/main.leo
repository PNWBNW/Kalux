// kalux_credentials_v1: a business's word about work a person did for it (a credential).
//
// What lives here is one public entry per credential: under the issuing account and the
// credential's id, the key of the business name the issuer held when it issued, a status and two
// block heights. Nothing else. The words of a credential, the person it is about and their
// account are never inputs and never stored: the app commits to the words off chain under a
// salted root, and the id is a hash, made in the browser, of the issuer's address, the person's
// holder commitment (a hash of their account and of the hash of a secret only they hold) and
// that root. To this program the id is an opaque number. A reader who is shown some of the
// words recomputes the id and reads the entry here (programs/README.md, kalux_credentials_v1).
//
//   issue    the signer, holding a business name, vouches: one entry, active
//   revoke   the account that issued it marks it replaced (2) or withdrawn (3), once
//
// Both functions refuse any caller but the signer, so an entry always sits under an account that
// signed its own transaction, never under a program in the middle. `issue` reads the signer's
// name from kalux_names_v1 (`name_of`, then `info`) in its on-chain code and requires a business
// name; reading a mapping is not a call, so each function is a single program call. `revoke`
// does not require the issuer to still hold the name: a business that released its name can
// still withdraw what it said, and a later holder of the name, a different account, never can.
//
// Public with each issue: the issuing account (the caller), its name's key, the id and the
// height. Anyone can list what an account issued and when; nobody can tell from here whom a
// credential is about or what it says. No admin function, no fee and no fee setting, no money,
// no records, no counters. The constructor is @admin, so the admin can upgrade it during the beta.

import kalux_names_v1.aleo;

// kalux_names_v1's kind for a business.
const KIND_BUSINESS: u8 = 1u8;

// A credential's status.
const ACTIVE: u8 = 1u8;
const REPLACED: u8 = 2u8;   // a corrected or updated credential follows (an end date, say)
const WITHDRAWN: u8 = 3u8;  // the issuer no longer stands behind it

// A credential's place: the account that issued it and its id. Keyed by the issuer, so no
// account can take an id first under another account.
export struct CredentialKey {
    issuer: address,
    id: field,
}

// A credential's one public entry.
export struct Credential {
    issuer_key: field,  // the key of the business name the issuer held at issue (kalux_names_v1)
    status: u8,         // 1 active, 2 replaced, 3 withdrawn
    issued_at: u32,     // block height of the issue
    changed_at: u32,    // block height of the last status change (the issue's, until revoked)
}

program kalux_credentials_v1.aleo {
    // (issuer, id) => the credential's entry.
    mapping credentials: CredentialKey => Credential;

    // Issues a credential with this id under the signer's account. Refused when the id is 0, a
    // program calls (the caller is not the signer), the signer holds no name or a name that is
    // not a business's, or the signer already used this id, whatever its status.
    fn issue(public id: field) -> Final {
        let issuer: address = std::ctx::caller();
        assert_eq(issuer, std::ctx::signer());
        assert_neq(id, 0field);
        let at: CredentialKey = CredentialKey { issuer: issuer, id: id };
        return final {
            // The signer's own name: name_of holds it while the signer owns it.
            let key: field = kalux_names_v1.aleo::name_of.get(issuer);
            let name: kalux_names_v1.aleo::NameInfo = kalux_names_v1.aleo::info.get(key);
            assert_eq(name.kind, KIND_BUSINESS);
            assert(!credentials.contains(at));
            let height: u32 = std::ctx::block_height();
            credentials.set(at, Credential {
                issuer_key: key,
                status: ACTIVE,
                issued_at: height,
                changed_at: height,
            });
        };
    }

    // Marks one of the signer's own active credentials replaced (`why` 2) or withdrawn (`why` 3),
    // for good. Refused when a program calls, `why` is anything else, the signer issued no
    // credential with this id, or it is no longer active. The signer need not still hold a name.
    fn revoke(public id: field, public why: u8) -> Final {
        let issuer: address = std::ctx::caller();
        assert_eq(issuer, std::ctx::signer());
        assert(why == REPLACED || why == WITHDRAWN);
        let at: CredentialKey = CredentialKey { issuer: issuer, id: id };
        return final {
            let current: Credential = credentials.get(at);
            assert_eq(current.status, ACTIVE);
            credentials.set(at, Credential {
                issuer_key: current.issuer_key,
                status: why,
                issued_at: current.issued_at,
                changed_at: std::ctx::block_height(),
            });
        };
    }

    @admin(address = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z")
    constructor() {}
}
