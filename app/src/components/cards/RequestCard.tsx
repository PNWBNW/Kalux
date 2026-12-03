import { MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { Card } from "../ui/Card";
import { Chip, VisibilityTag } from "../ui/Tag";

// A customer's request for work, as the customer sees it: their own words, the field
// they picked, and who can read it.

export type Request = { title: string; words: string; field: string; area: string; visibility: string };

export function RequestCard({ request, tag, className = "" }: { request: Request; tag?: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-step-1 font-bold">{request.title}</h3>
        {tag}
      </div>
      <p className="mt-3 border-l-2 border-line-strong pl-4 text-step-1">{request.words}</p>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-step--1">
        <Chip>{request.field}</Chip>
        <span className="inline-flex items-center gap-1.5 text-muted">
          <MapPin aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0" />
          {request.area}
        </span>
      </div>
      <div className="mt-4 border-t border-line pt-4">
        <VisibilityTag kind="shown" label={request.visibility} />
      </div>
    </Card>
  );
}
