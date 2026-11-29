"use client";

import { cn } from "@/lib/utils";

export function CardActionStop({
  children,
  className,
}: React.ComponentProps<"div">) {
  return (
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- Only prevents parent link navigation.
    <div className={cn("z-10", className)} onClick={(e) => e.preventDefault()}>
      {children}
    </div>
  );
}
