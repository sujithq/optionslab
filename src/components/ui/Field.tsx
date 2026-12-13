import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

interface FieldProps {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  children: ReactNode;
  className?: string | undefined;
}

export function Field({ label, hint, error, children, className = '' }: FieldProps) {
  return (
    <label className={`block text-sm ${className}`}>
      <span className="mb-2 block font-semibold text-[var(--text)]">{label}</span>
      {children}
      {hint ? (
        <span className="mt-1.5 block text-xs text-[var(--muted)]">{hint}</span>
      ) : null}
      {error ? (
        <span className="mt-1.5 block text-xs font-medium text-rose-600" role="alert">
          {error}
        </span>
      ) : null}
    </label>
  );
}

const controlClass =
  'w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[var(--text)] outline-none transition placeholder:text-[var(--subtle)] focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 disabled:cursor-not-allowed disabled:opacity-60';

export function Input({
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${controlClass} ${className}`} {...props} />;
}

export function Select({
  className = '',
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`${controlClass} ${className}`} {...props} />;
}

export function Textarea({
  className = '',
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea className={`${controlClass} min-h-24 resize-y ${className}`} {...props} />
  );
}
