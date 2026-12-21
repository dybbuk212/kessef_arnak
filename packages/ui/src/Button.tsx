import type { ButtonHTMLAttributes, ReactNode } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "lime" | "ghost";
  children: ReactNode;
};

export function Button({ variant = "primary", className = "", children, ...rest }: Props) {
  const base = "rounded-full px-5 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40";
  const styles =
    variant === "primary" ? "bg-[#141414] text-white hover:bg-black" :
    variant === "lime" ? "bg-[#d9ff3f] text-[#141414] hover:bg-[#c8f02e]" :
    "border border-slate-300 text-slate-700 hover:bg-slate-50";
  return <button type="button" className={`${base} ${styles} ${className}`} {...rest}>{children}</button>;
}
