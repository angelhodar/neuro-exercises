"use client";

import { useEffect, useEffectEvent, useState } from "react";

export function useIntersectionObserver(
  callback: (entries: IntersectionObserverEntry[]) => void,
  options?: IntersectionObserverInit
) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const onIntersection = useEffectEvent(callback);
  const { root, rootMargin, threshold } = options ?? {};

  useEffect(() => {
    if (!element) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => onIntersection(entries),
      { root, rootMargin, threshold }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, root, rootMargin, threshold]);

  return setElement;
}
