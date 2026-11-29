"use client";

import type React from "react";

type MediaAudioProps = React.AudioHTMLAttributes<HTMLAudioElement>;

export function MediaAudio({ children, ...audioProps }: MediaAudioProps) {
  return (
    <div className="relative h-full w-full">
      {children}
      {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- Library audio assets do not carry caption tracks. */}
      <audio {...audioProps} className="absolute bottom-2 w-full" controls />
    </div>
  );
}
