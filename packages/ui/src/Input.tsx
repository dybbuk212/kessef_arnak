import type { InputHTMLAttributes } from "react";

export function Input({ className = "", ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 ${className}`}
      {...rest}
    />
  );
}
