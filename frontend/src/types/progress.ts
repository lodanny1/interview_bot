export type InterviewType = "behavioral" | "technical";

/** null means "not analyzed". Never substitute 0 or a guess. */
export interface ProgressReport {
  id: string;
  role: string;
  company: string;
  completedAt: string; // ISO date
  durationMinutes: number;
  type: InterviewType;
  overallScore: number | null;
  fillerWords: { word: string; count: number }[] | null;
  speakingMinutes: number | null;
  wordsPerMinute: number | null;
  skills: { name: string; score: number | null }[];
  strengths: { title: string; detail: string }[];
  focusAreas: { title: string; detail: string }[];
}
