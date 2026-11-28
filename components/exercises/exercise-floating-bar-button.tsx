import type { ComponentProps, RefObject } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const FloatingBarButton = ({
  className,
  children,
  ref,
  ...props
}: ComponentProps<typeof Button> & {
  ref?: RefObject<HTMLButtonElement | null>;
}) => (
  <Button
    className={cn(
      "h-10 w-10 rounded-full transition-colors duration-200 hover:bg-blue-100 hover:text-blue-700",
      className
    )}
    ref={ref}
    size="sm"
    variant="ghost"
    {...props}
  >
    {children}
  </Button>
);

FloatingBarButton.displayName = "FloatingBarButton";
