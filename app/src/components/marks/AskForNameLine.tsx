"use client";

import Link from "next/link";
import { isOrganisationForm } from "../../marks/ask";
import { ASK } from "./ask_copy";
import { askNameHref } from "./paths";

// The line under the name step's refusal of a name kept for the business it names: "If you are
// this business, you can ask for it", opening "Ask for your name" with the name. Only for one of an
// organisation's own forms on the list: an impostor form ("paypal-help") is given to nobody.

export function AskForNameLine({ name }: { name: string }) {
  if (!isOrganisationForm(name)) return null;
  return (
    <p className="-mt-3 max-w-text text-step--1 text-muted">
      {ASK.nameStep.line}{" "}
      <Link href={askNameHref(name)} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
        {ASK.nameStep.link}
      </Link>
    </p>
  );
}
