import * as SwitchPrimitive from "@radix-ui/react-switch";
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from "react";
import { cn } from "@/lib/utils";

/** iOS-style toggle: green track when on, white thumb with a soft shadow that stretches slightly while pressed. */
export const Switch = forwardRef<ElementRef<typeof SwitchPrimitive.Root>, ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>>(
  ({ className, ...props }, ref) => (
    <SwitchPrimitive.Root
      ref={ref}
      className={cn(
        "group peer inline-flex h-[22px] w-[38px] shrink-0 cursor-pointer items-center rounded-full p-[2px] transition-colors duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] " +
          "data-[state=checked]:bg-[#34c759] data-[state=unchecked]:bg-[rgba(120,120,128,0.3)]",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        className={
          "pointer-events-none block h-[18px] w-[18px] rounded-full bg-white shadow-[0_2px_4px_rgba(0,0,0,0.25),0_0_0_0.5px_rgba(0,0,0,0.04)] " +
          "transition-[transform,width] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:w-[22px] " +
          "data-[state=checked]:translate-x-[16px] group-active:data-[state=checked]:translate-x-[12px] data-[state=unchecked]:translate-x-0"
        }
      />
    </SwitchPrimitive.Root>
  ),
);
Switch.displayName = "Switch";
