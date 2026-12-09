export interface TargetProgressSession {
  id: string;
  title: string;
  mode: string;
  completedAt: string;
  status: string;
  feedbackStatus: string | null;
  score: number | null;
  fillers: number | null;
  pace: number | null;
  gaze: number | null;
  categories: { label: string; score: number }[];
  strengths: string[];
  improvements: string[];
}

export interface TargetProgress {
  target: { id: string | null; jobTitle: string; company: string | null; interviewDate: string | null };
  summary: {
    readinessScore: number | null;
    sessionsCounted: number;
    confidence: string | null;
    focus: { label: string; average: number } | null;
    categories: { key: string; label: string; average: number }[];
  };
  sessions: TargetProgressSession[];
}
