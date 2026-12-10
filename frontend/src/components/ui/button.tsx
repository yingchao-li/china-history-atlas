import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[4px] text-[13px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-45 select-none",
  {
    variants: {
      variant: {
        default: "bg-ink text-white hover:bg-[#2c3b41]",
        outline: "border border-rule bg-white text-ink hover:bg-rule-soft",
        ghost: "text-ink-soft hover:bg-rule-soft hover:text-ink",
        accent: "bg-azurite text-white hover:bg-[#274f76]",
        active: "bg-azurite-soft text-azurite border border-[#bcd0e3]",
      },
      size: { sm: "h-7 px-2", md: "h-8 px-3", icon: "h-8 w-8", iconSm: "h-7 w-7" },
    },
    defaultVariants: { variant: "outline", size: "md" },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, ...props }, ref) => (
  <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
));
Button.displayName = "Button";
