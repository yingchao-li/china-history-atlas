import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONES = {
  neutral: "bg-rule-soft text-ink-soft",
  azurite: "bg-azurite-soft text-azurite",
  malachite: "bg-malachite-soft text-malachite",
  warn: "bg-[#f6e9d6] text-[#8a5a17]",
  danger: "bg-[#f5e1de] text-cinnabar",
} as const;

export function Badge({ tone = "neutral", children, className, title }: { tone?: keyof typeof TONES; children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cn("inline-flex items-center gap-1 rounded-[3px] px-1.5 py-[1px] text-[11.5px] leading-[18px]", TONES[tone], className)}>
      {children}
    </span>
  );
}
