import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONES = {
  neutral: "bg-rule-soft text-ink-soft",
  azurite: "bg-azurite-soft text-azurite",
  malachite: "bg-malachite-soft text-malachite",
  warn: "bg-[rgba(255,159,10,0.16)] text-[#9a5b00]",
  danger: "bg-[rgba(255,59,48,0.12)] text-[#c4281d]",
} as const;

export function Badge({ tone = "neutral", children, className, title }: { tone?: keyof typeof TONES; children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cn("inline-flex items-center gap-1 rounded-full px-2 py-[1px] text-[11px] font-medium leading-[18px]", TONES[tone], className)}>
      {children}
    </span>
  );
}
