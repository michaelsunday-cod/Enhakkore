import type { InputHTMLAttributes, ReactNode } from 'react';

/* Small building blocks shared by the account forms. */

export function AuthTitle({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="text-[1.75rem] font-bold leading-tight tracking-tight sm:text-[2rem] [overflow-wrap:anywhere] text-[#111]">{title}</h1>
      {subtitle && <p className="mt-2 text-[0.9375rem] leading-relaxed text-[#5d6474]">{subtitle}</p>}
    </div>
  );
}

export function AuthField({ label, error, hint, trailing, ...props }: { label: string; error?: string; hint?: ReactNode; trailing?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  const id = props.id ?? `f-${props.name ?? label.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[0.8125rem] font-semibold text-[#232838]">{label}</label>
      <div className="relative">
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          className={`h-12 w-full rounded-xl border px-4 text-[1rem] outline-none transition bg-[#f7f4ee] text-[#111] placeholder:text-[#8d93a1] focus:border-[#07090f] focus:bg-white focus:ring-2 focus:ring-[#07090f]/15 ${error ? 'border-[#b42318]' : 'border-[color:var(--field,#8d93a1)]'} ${trailing ? 'pr-16' : ''}`}
          {...props}
        />
        {trailing && <span className="absolute inset-y-0 right-2 flex items-center">{trailing}</span>}
      </div>
      {error ? <p id={`${id}-error`} className="mt-1.5 text-[0.8125rem] text-[#b42318]">{error}</p> : hint ? <p id={`${id}-hint`} className="mt-1.5 text-[0.8125rem] text-[#5d6474]">{hint}</p> : null}
    </div>
  );
}

export const AUTH_PRIMARY = 'inline-flex h-12 w-full items-center justify-center rounded-full bg-[#07090f] px-6 text-[0.9375rem] font-bold text-white transition hover:bg-[#1a2030] disabled:opacity-60';
export const AUTH_SECONDARY = 'inline-flex h-12 w-full items-center justify-center rounded-full border border-[#d8d0c2] bg-white px-6 text-[0.9375rem] font-semibold text-[#07090f] transition hover:bg-[#f7f4ee]';
export const AUTH_LINK = 'inline-flex min-h-10 items-center font-semibold text-[#8a6630] hover:underline';
