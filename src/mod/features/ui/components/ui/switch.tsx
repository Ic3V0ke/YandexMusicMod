import * as React from "react";
import * as SwitchPrimitive from "@radix-ui/react-switch";

import { cn } from "@ui/lib/utils";

import "@ui/components/design/design.css";

/** Переключатель: янтарная дорожка во включённом состоянии, бегунок сплющивается при нажатии (стили в design.css) */
function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root data-slot="switch" className={cn("ymd-switch", className)} {...props}>
      <SwitchPrimitive.Thumb data-slot="switch-thumb" className="ymd-switch-thumb" />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
