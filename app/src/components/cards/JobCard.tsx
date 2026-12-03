import { MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { Card } from "../ui/Card";
import { Chip } from "../ui/Tag";

// A job posting: title, the business, the place and how the work is done, the kind of work.

export type Job = { title: string; business: string; place: string; mode: string; kind: string };

export function JobCard({ job, tag, className = "" }: { job: Job; tag?: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-step-2 font-bold">{job.title}</h3>
        {tag}
      </div>
      <p className="mt-1 text-muted">{job.business}</p>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-step--1">
        <span className="inline-flex items-center gap-1.5 text-muted">
          <MapPin aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0" />
          {job.place} · {job.mode}
        </span>
        <Chip>{job.kind}</Chip>
      </div>
    </Card>
  );
}
