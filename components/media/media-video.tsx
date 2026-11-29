"use client";

import type React from "react";
import { cn } from "@/lib/utils";

type MediaVideoProps = React.VideoHTMLAttributes<HTMLVideoElement>;

export function MediaVideo({
  children,
  className,
  ...videoProps
}: MediaVideoProps) {
  return (
    // oxlint-disable-next-line jsx-a11y/media-has-caption -- Library video assets do not carry caption tracks.
    <video
      {...videoProps}
      className={cn("block h-full w-full object-cover", className)}
      controls
    />
  );
}
