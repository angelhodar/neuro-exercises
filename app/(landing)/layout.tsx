import type { PropsWithChildren } from "react";
import { Toaster } from "sonner";

export default function LandingLayout({ children }: PropsWithChildren) {
  return (
    <div className="relative min-h-screen font-(family-name:--font-body) text-slate-900 antialiased selection:bg-blue-100">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[linear-gradient(rgba(59,130,246,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(59,130,246,0.04)_1px,transparent_1px)] bg-size-[60px_60px]" />
      {children}
      <Toaster />
    </div>
  );
}
