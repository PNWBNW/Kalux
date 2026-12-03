import { JobCard } from "../cards/JobCard";
import { CheckList } from "../ui/CheckList";
import { Section, titleId } from "../ui/Section";
import { SampleTag } from "../ui/Tag";
import { LABELS, SAMPLES, WORK } from "./copy";
import { SectionIntro } from "./SectionIntro";

// For people looking for work: the words at the left, three sample postings at the
// right, stepping across like stones.
const STEP = ["", "lg:ml-10", "lg:ml-20"];

export function ForWorkers() {
  const id = "work";
  return (
    <Section id={id} className="grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-8">
      <div className="lg:col-span-5">
        <SectionIntro titleId={titleId(id)} eyebrow={WORK.eyebrow} state={LABELS.beingBuilt} heading={WORK.heading}>
          <p>{WORK.text}</p>
        </SectionIntro>
        <CheckList items={WORK.points} className="mt-8" />
      </div>
      <ul aria-label={SAMPLES.jobsLabel} className="flex flex-col gap-4 lg:col-span-6 lg:col-start-7">
        {SAMPLES.jobs.map((job, index) => (
          <li key={job.title} className={`lg:max-w-[28rem] ${STEP[index] ?? ""}`}>
            <JobCard job={job} tag={<SampleTag label={LABELS.sample} />} />
          </li>
        ))}
      </ul>
    </Section>
  );
}
