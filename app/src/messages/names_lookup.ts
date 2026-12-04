// The names program as messages need it: who holds a name, and what kind of account it is. Both
// read through chain's bindings, so the program's id and mapping names stay in chain.

import { type ChainContext, readNameInfo, readOwnerOf } from "@kalux/chain";
import type { NameLookup } from "./incoming";

export function chainLookup(context: ChainContext): NameLookup {
  return async (name) => {
    const owner = await readOwnerOf(context, name);
    if (!owner.ok) return "unreadable";
    if (owner.value === null) return null;
    const info = await readNameInfo(context, name);
    if (!info.ok) return "unreadable";
    if (info.value === null) return null;
    return { address: owner.value, kind: info.value.kind };
  };
}
