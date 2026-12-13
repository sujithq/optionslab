import { GraduationCap } from 'lucide-react';

export function EducationNote({
  title,
  beginner,
  advanced,
  mode,
}: {
  title: string;
  beginner: string;
  advanced: string;
  mode: 'beginner' | 'advanced';
}) {
  return (
    <details className="group rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-sm text-teal-950">
      <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500">
        <GraduationCap className="h-4 w-4 shrink-0" aria-hidden="true" />
        {title}
      </summary>
      <p className="mt-3 leading-6 text-teal-900">
        {mode === 'beginner' ? beginner : advanced}
      </p>
    </details>
  );
}
