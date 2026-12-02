import CtaSection from "@/app/(landing)/cta";
import FeaturesSection from "@/app/(landing)/features";
import { Footer } from "@/app/(landing)/footer";
import HeroSection from "@/app/(landing)/hero";
import MultimediaSection from "@/app/(landing)/multimedia";
import { Nav } from "@/app/(landing)/nav";
import WorkflowSection from "@/app/(landing)/workflow";

export default function LandingPage() {
  return (
    <>
      <Nav />
      <main>
        <HeroSection />
        <FeaturesSection />
        <MultimediaSection />
        <WorkflowSection />
        <CtaSection />
      </main>
      <Footer />
    </>
  );
}
