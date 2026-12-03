import { Hammer } from "lucide-react";
import { STATUS } from "./copy";

// The thin band under the hero that says where things stand.
export function StatusLine() {
  return (
    <div className="border-y border-line bg-sunk">
      <p className="page flex items-start gap-3 py-4 font-medium text-text sm:items-center">
        <Hammer aria-hidden="true" size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 sm:mt-0" />
        <span className="max-w-text text-balance">{STATUS}</span>
      </p>
    </div>
  );
}
