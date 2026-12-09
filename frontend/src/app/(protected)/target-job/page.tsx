import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import type { Metadata } from "next";
import { TargetJobsManager } from "@/components/target-job/TargetJobsManager";

export const metadata: Metadata = {
  title: "Target Jobs - Phyyve",
};

export default function TargetJobPage() {
  return (
    <PageContainer>
      <PageHeader
        title="Target Jobs"
        subtitle="Save multiple jobs you are preparing for. You can select one when starting an interview."
      />

      <TargetJobsManager />
    </PageContainer>
  );
}
