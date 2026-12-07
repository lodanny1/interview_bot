import { Suspense } from "react";
import ProgressDashboard from "../../../components/progress/ProgressDashboard";
import { getProgressReports } from "../../../lib/progress/progress-mock";

export default async function ProgressPage() {
  const reports = await getProgressReports();
  return (
    <Suspense>
      <ProgressDashboard reports={reports} />
    </Suspense>
  );
}
