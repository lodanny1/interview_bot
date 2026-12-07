import { Suspense } from "react";
import ProgressDashboard from "../../../components/progress/ProgressDashboard";
import { ReadinessOverview } from "@/components/readiness/ReadinessOverview";
import { getProgressReports } from "../../../lib/progress/progress-mock";

export default async function ProgressPage() {
  const reports = await getProgressReports();
  return (
    <Suspense>
      {/* Interview Readiness Summary (Issue #34): real data, shown under the heading. */}
      <ProgressDashboard reports={reports} readiness={<ReadinessOverview />} />
    </Suspense>
  );
}
