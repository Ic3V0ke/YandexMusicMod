import * as React from "react";

import { Switch } from "@ui/components/ui/switch";
import { cn } from "@ui/lib/utils";

/** Строка настройки: подпись слева, переключатель справа, нажимается вся строка */
function SwitchRow({
  id,
  label,
  checked,
  onCheckedChange,
  className,
  ...props
}: {
  id: string;
  label: React.ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  className?: string;
} & Omit<React.ComponentProps<typeof Switch>, "id" | "checked" | "onCheckedChange">) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex min-h-[52px] cursor-pointer items-center gap-3.5 rounded-[14px] py-1.5 pr-1.5 pl-2 text-sm leading-snug transition-colors hover:bg-foreground/5",
        className,
      )}
    >
      <span className="min-w-0 flex-1 text-foreground">{label}</span>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} {...props} />
    </label>
  );
}

export { SwitchRow };
