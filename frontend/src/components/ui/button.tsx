import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/**
 * Apple-style buttons: filled (system blue), bezel (white push button), tinted (grey fill) and plain (ghost).
 * Pressing scales the control slightly; hover/press colours change over 120–160 ms.
 */
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium select-none " +
    "transition-[background-color,box-shadow,transform,color,opacity] duration-150 ease-[cubic-bezier(0.2,0.8,0.2,1)] " +
    "active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40",
  {
    variants: {
      variant: {
        default: "bg-azurite text-white shadow-[0_1px_2px_rgba(0,113,227,0.35)] hover:bg-[#0077ed] active:bg-azurite-press",
        accent: "bg-azurite text-white shadow-[0_1px_2px_rgba(0,113,227,0.35)] hover:bg-[#0077ed] active:bg-azurite-press",
        outline:
          "bg-white text-ink shadow-[0_0_0_0.5px_rgba(0,0,0,0.14),0_1px_1.5px_rgba(0,0,0,0.1)] hover:bg-[#f7f7f9] active:bg-[#ececf0]",
        tinted: "bg-rule-soft text-ink hover:bg-[rgba(60,60,67,0.13)] active:bg-[rgba(60,60,67,0.18)]",
        ghost: "text-ink-soft hover:bg-[rgba(60,60,67,0.09)] hover:text-ink active:bg-[rgba(60,60,67,0.15)]",
        active: "bg-azurite-soft text-azurite hover:bg-[rgba(0,113,227,0.18)] active:bg-[rgba(0,113,227,0.24)]",
      },
      size: {
        sm: "h-7 rounded-[8px] px-2.5 text-[12.5px]",
        md: "h-8 rounded-[9px] px-3.5 text-[13px]",
        icon: "h-8 w-8 rounded-[9px] text-[13px]",
        iconSm: "h-7 w-7 rounded-[8px] text-[13px]",
        round: "h-9 w-9 rounded-full text-[13px]",
      },
    },
    defaultVariants: { variant: "outline", size: "md" },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, ...props }, ref) => (
  <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
));
Button.displayName = "Button";
