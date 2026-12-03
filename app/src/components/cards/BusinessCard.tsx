import { MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { Card } from "../ui/Card";
import { StatusTag } from "../ui/Tag";

// A business listing: what it does, where, and whether it is taking clients.

export type Listing = { name: string; field: string; area: string; status: string; about: string };

export function BusinessCard({ listing, tag, className = "" }: { listing: Listing; tag?: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <div className="flex items-start justify-between gap-3">
        <p className="eyebrow">{listing.field}</p>
        {tag}
      </div>
      <h3 className="mt-2 text-step-2 font-bold">{listing.name}</h3>
      <p className="mt-1 text-muted">{listing.about}</p>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-step--1">
        <span className="inline-flex items-center gap-1.5 text-muted">
          <MapPin aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0" />
          {listing.area}
        </span>
        <StatusTag label={listing.status} />
      </div>
    </Card>
  );
}
