import * as SliderPrimitive from "@radix-ui/react-slider";
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from "react";
import { cn } from "@/lib/utils";

export const Slider = forwardRef<ElementRef<typeof SliderPrimitive.Root>, ComponentPropsWithoutRef<typeof SliderPrimitive.Root>>(
  ({ className, ...props }, ref) => (
    <SliderPrimitive.Root ref={ref} className={cn("relative flex h-5 w-full touch-none select-none items-center", className)} {...props}>
      <SliderPrimitive.Track className="relative h-[4px] w-full grow overflow-hidden rounded-full bg-[rgba(120,120,128,0.24)]">
        <SliderPrimitive.Range className="absolute h-full bg-azurite" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        className={
          "block h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.3),0_0_0_0.5px_rgba(0,0,0,0.08)] " +
          "transition-transform duration-150 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:scale-110 active:scale-95"
        }
      />
    </SliderPrimitive.Root>
  ),
);
Slider.displayName = "Slider";
