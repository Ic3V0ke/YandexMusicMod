import * as React from "react";

import { cn } from "@ui/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "file:text-foreground text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground flex h-12 w-full min-w-0 rounded-[14px] border-0 bg-secondary px-3.5 py-1 text-base outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        "focus-visible:ring-2 focus-visible:ring-primary",
        "aria-invalid:ring-2 aria-invalid:ring-destructive hover:bg-secondary/70 transition-[background-color,box-shadow] duration-150 ease-in-out",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
