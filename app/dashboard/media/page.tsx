import { Suspense } from "react";
import MediaPageContent from "@/app/dashboard/media/media-page-content";
import { Spinner } from "@/components/ui/spinner";

export default function MediasPage() {
  return (
    <Suspense
      fallback={
        <div className="mt-16 flex justify-center">
          <Spinner className="size-8 text-muted-foreground" />
        </div>
      }
    >
      <MediaPageContent />
    </Suspense>
  );
}
