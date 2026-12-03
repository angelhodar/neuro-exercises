import { clsx } from "clsx";
import type { ClassValue } from "clsx";
import type { CSSProperties } from "react";
import { twMerge } from "tailwind-merge";

export type CSSPropertiesWithVariables = CSSProperties &
  Record<`--${string}`, string | number | undefined>;

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
