import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

// Form parts from docs/design/COMPONENTS.md: the label above, a hint under it, the field, and the error
// right below the field that caused it, with an icon so it never rests on colour alone. The hint
// and the error are tied to the field with aria-describedby.

const INPUT =
  "block min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-step-0 text-text placeholder:text-muted aria-[invalid=true]:border-danger disabled:opacity-45";

function describedBy(id: string, hint: boolean, error: boolean, extra?: string): string | undefined {
  const ids = [hint ? `${id}-hint` : "", error ? `${id}-error` : "", extra ?? ""].filter(Boolean);
  return ids.length ? ids.join(" ") : undefined;
}

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="mt-2 flex items-start gap-2 text-step--1 font-medium text-danger">
      <CircleAlert aria-hidden="true" size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

type TextProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> & {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: ReactNode;
  /** Shown under the field when there is no error, such as a strength meter. */
  note?: ReactNode;
  after?: ReactNode;
};

export function TextField({ id, label, hint, error, note, after, className = "", ...rest }: TextProps) {
  return (
    <div className={className}>
      <label htmlFor={id} className="block font-semibold text-text">
        {label}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="mt-1 max-w-text text-step--1 text-muted">
          {hint}
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, Boolean(hint), Boolean(error), !error && note ? `${id}-note` : undefined)}
          className={`${INPUT} min-w-0 flex-1`}
          {...rest}
        />
        {after}
      </div>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
      {!error && note ? (
        <div id={`${id}-note`} className="mt-2 text-step--1 text-muted" aria-live="polite">
          {note}
        </div>
      ) : null}
    </div>
  );
}

type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "id"> & { id: string; label: string; hint?: ReactNode; error?: ReactNode; children: ReactNode };

export function SelectField({ id, label, hint, error, children, className = "", ...rest }: SelectProps) {
  return (
    <div className={className}>
      <label htmlFor={id} className="block font-semibold text-text">
        {label}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="mt-1 max-w-text text-step--1 text-muted">
          {hint}
        </p>
      ) : null}
      <select id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy(id, Boolean(hint), Boolean(error))} className={`${INPUT} mt-2 cursor-pointer`} {...rest}>
        {children}
      </select>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </div>
  );
}

type CheckProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "type"> & { id: string; label: string; hint?: ReactNode; error?: ReactNode };

export function CheckField({ id, label, hint, error, className = "", ...rest }: CheckProps) {
  return (
    <div className={className}>
      <div className="flex items-start gap-3">
        <input
          id={id}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, Boolean(hint), Boolean(error))}
          className="mt-0.5 size-6 shrink-0 cursor-pointer accent-[var(--primary)]"
          {...rest}
        />
        <div>
          <label htmlFor={id} className="cursor-pointer font-semibold text-text">
            {label}
          </label>
          {hint ? (
            <p id={`${id}-hint`} className="mt-1 max-w-text text-step--1 text-muted">
              {hint}
            </p>
          ) : null}
        </div>
      </div>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </div>
  );
}

export type RadioOption<V extends string> = { value: V; label: string; line?: string };

export function RadioGroup<V extends string>({
  name,
  legend,
  options,
  value,
  onChange,
  error,
}: {
  name: string;
  legend: string;
  options: readonly RadioOption<V>[];
  value: V | null;
  onChange: (value: V) => void;
  error?: ReactNode;
}) {
  return (
    <fieldset aria-describedby={error ? `${name}-error` : undefined}>
      <legend className="font-semibold text-text">{legend}</legend>
      <div className="mt-2 grid gap-2">
        {options.map((o) => (
          <label key={o.value} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-line bg-surface px-3 py-2.5 has-[:checked]:border-primary">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="mt-1 size-5 shrink-0 cursor-pointer accent-[var(--primary)]" />
            <span>
              <span className="block font-medium">{o.label}</span>
              {o.line ? <span className="block text-step--1 text-muted">{o.line}</span> : null}
            </span>
          </label>
        ))}
      </div>
      {error ? <FieldError id={`${name}-error`}>{error}</FieldError> : null}
    </fieldset>
  );
}

export type BannerKind = "info" | "success" | "warning" | "error";

const BANNER_ICON = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleAlert } as const;
const BANNER_TONE = { info: "border-line-strong", success: "border-success", warning: "border-warning", error: "border-danger" } as const;
const ICON_TONE = { info: "text-text", success: "text-success", warning: "text-warning", error: "text-danger" } as const;

/** A notice with an icon and words. Errors and warnings are announced as they appear. */
export function Banner({ kind = "info", title, children, className = "" }: { kind?: BannerKind; title?: string; children?: ReactNode; className?: string }) {
  const Icon = BANNER_ICON[kind];
  return (
    <div role={kind === "error" || kind === "warning" ? "alert" : "status"} className={`flex items-start gap-3 rounded-md border-l-4 bg-surface p-4 text-text ${BANNER_TONE[kind]} ${className}`}>
      <Icon aria-hidden="true" size={20} strokeWidth={1.75} className={`mt-0.5 shrink-0 ${ICON_TONE[kind]}`} />
      <div className="min-w-0">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={title ? "mt-1 text-step--1 text-muted" : ""}>{children}</div> : null}
      </div>
    </div>
  );
}
