// Asking Shield to sign a message with the connected account, for the later wallet-unlock slot of
// the vault (not built here).
//
// The pinned adapter's signMessage takes bytes and gives back the bytes Shield returns, untouched.
// What those bytes hold is Shield's business: other apps read them as the text of an Aleo
// signature (`sign1...`), which this package has not checked against a real Shield. An Aleo
// signature is made with fresh randomness, so two signatures of the same message differ; a key
// derived from the signature would differ each time. The vault slot must be designed for that.
//
// Shield asks the person before it signs. Nothing here stores or logs the message or the signature.

import type { Network } from "@kalux/chain";
import { type ShieldPort, addressOf, onNetwork } from "./port";
import { shortMessage, walletRefusal } from "./wallet_errors";

export type SignResult =
  | { readonly ok: true; readonly value: { readonly signature: Uint8Array; readonly address: string } }
  | { readonly ok: false; readonly reason: "empty_message" | "not_connected" | "wrong_network" }
  | { readonly ok: false; readonly reason: "declined" | "failed"; readonly message: string };

/** Signs `message` with the connected account in Shield. Never rejects. */
export async function signMessage(port: ShieldPort, network: Network, message: Uint8Array): Promise<SignResult> {
  if (!(message instanceof Uint8Array) || message.length === 0) return { ok: false, reason: "empty_message" };
  const address = addressOf(port);
  if (address === null) return { ok: false, reason: "not_connected" };
  if (!onNetwork(port, network)) return { ok: false, reason: "wrong_network" };
  try {
    const signature = await port.signMessage(message.slice());
    if (!(signature instanceof Uint8Array) || signature.length === 0) return { ok: false, reason: "failed", message: "Shield gave no signature" };
    if (addressOf(port) !== address) return { ok: false, reason: "failed", message: "The account changed while signing" };
    return { ok: true, value: { signature, address } };
  } catch (error) {
    return { ok: false, reason: walletRefusal(error) === "declined" ? "declined" : "failed", message: shortMessage(error) };
  }
}
