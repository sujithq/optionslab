import type { HTMLAttributes, ReactNode } from 'react';

interface CardProps extends HTMLAttributes<HTMLElement> {
  children: ReactNode;
}

export function Card({ children, className = '', ...props }: CardProps) {
  return (
    <section
      className={`rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[0_16px_40px_rgba(15,23,42,0.04)] ${className}`}
      {...props}
    >
      {children}
    </section>
  );
}

interface CardHeadingProps {
  title: string;
  description?: string | undefined;
  action?: ReactNode | undefined;
}

export function CardHeading({ title, description, action }: CardHeadingProps) {
  return (
    <div className="mb-5 flex items-start justify-between gap-4">
      <div>
        <h2 className="text-base font-bold text-[var(--text)]">{title}</h2>
        {description ? (
          <p className="mt-1 text-sm text-[var(--muted)]">{description}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}
