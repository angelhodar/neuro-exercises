"use client";

import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";

interface ScrollToElementButtonProps extends ComponentProps<typeof Button> {
  elementId: string;
}

export function ScrollToElementButton({
  children,
  elementId,
  ...props
}: ScrollToElementButtonProps) {
  const scrollToElement = () => {
    // oxlint-disable-next-line unicorn/prefer-query-selector -- elementId is a literal ID, not a CSS selector.
    const element = document.getElementById(elementId);
    if (element) {
      element.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  };

  return (
    <Button onClick={scrollToElement} {...props}>
      {children}
    </Button>
  );
}
