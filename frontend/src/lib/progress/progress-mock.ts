import type { ProgressReport } from "../../types/progress";

// SAMPLE DATA ONLY. Replace getProgressReports with a real data source.
const base = { company: "TechCorp Inc.", role: "Senior Frontend Engineer", durationMinutes: 45 };

const sample: ProgressReport[] = [
  {
    ...base, id: "s1", completedAt: "2026-09-21T14:00:00", type: "behavioral",
    overallScore: 75, speakingMinutes: 28, wordsPerMinute: 158,
    fillerWords: [{ word: "um", count: 18 }, { word: "like", count: 12 }],
    skills: [{ name: "Communication", score: 70 }, { name: "Answer Structure", score: 74 }, { name: "Answer Specificity", score: 64 }],
    strengths: [{ title: "STAR Method", detail: "Clear structure on 3 behavioral questions." }],
    focusAreas: [{ title: "Pacing", detail: "Speaking rate was slightly fast." }],
  },
  {
    ...base, id: "s2", completedAt: "2026-10-05T10:00:00", type: "technical",
    overallScore: 80, speakingMinutes: 30, wordsPerMinute: 142,
    fillerWords: [{ word: "um", count: 9 }, { word: "like", count: 6 }],
    skills: [{ name: "Technical Knowledge", score: 85 }, { name: "Problem Solving", score: 68 }, { name: "Communication", score: 72 }],
    strengths: [{ title: "Pacing", detail: "Maintained a steady speaking rate." }],
    focusAreas: [{ title: "System Design Depth", detail: "Expand on database scaling strategies." }],
  },
  {
    ...base, id: "s3", completedAt: "2026-10-12T14:00:00", type: "behavioral",
    overallScore: 78, speakingMinutes: 30, wordsPerMinute: 141,
    fillerWords: [{ word: "um", count: 5 }, { word: "like", count: 4 }, { word: "you know", count: 3 }],
    skills: [{ name: "Communication", score: 72 }, { name: "Answer Structure", score: 88 }, { name: "Answer Specificity", score: 68 }],
    strengths: [
      { title: "STAR Method", detail: "Strong structure on 5 consecutive behavioral questions." },
      { title: "Pacing", detail: "Maintained a speaking rate of 141 wpm." },
    ],
    focusAreas: [{ title: "Answer Specificity", detail: "Add measurable results to your examples." }],
  },
  {
    ...base, id: "s4", completedAt: "2026-10-20T09:00:00", type: "technical",
    overallScore: null, speakingMinutes: null, wordsPerMinute: null, fillerWords: null,
    skills: [], strengths: [], focusAreas: [],
  },
];

export async function getProgressReports(): Promise<ProgressReport[]> {
  return sample;
}
