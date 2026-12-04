import { PerformanceProgressPanel } from "@/components/progress/PerformanceProgressPanel";

export default function ProgressPage() {
  const weekDays = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  const streakDays = [true, true, true, true, true, true, false]; // filled = practiced

  return (
    <div className="p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Progress</h1>
        <p className="text-sm text-gray-500">
          Earn badges, hit milestones, and track your progress
        </p>
      </div>

      <div className="flex gap-8">
        {/* Left Column: streaks and badges (placeholders) */}
        <div className="w-80 shrink-0 space-y-8">
          {/* Weekly Streaks */}
          <div className="p-6 bg-gray-50 rounded-xl border border-gray-200">
            <h3 className="font-semibold text-gray-900 mb-4">Weekly Streaks</h3>
            <div className="flex items-center justify-between">
              {weekDays.map((day, i) => (
                <div key={day} className="flex flex-col items-center gap-2">
                  <div
                    className={`w-8 h-8 rounded-full ${
                      streakDays[i] ? "bg-gray-700" : "bg-gray-300"
                    }`}
                  />
                  <span className="text-[10px] font-medium text-gray-600">{day}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Badges Grid (placeholder) */}
          <div className="grid grid-cols-3 gap-3">
            {Array.from({ length: 9 }).map((_, i) => (
              <div
                key={i}
                className="flex flex-col items-center p-3 bg-gray-50 border border-gray-200 rounded-xl"
              >
                <div className="w-10 h-10 bg-gray-200 rounded-lg mb-2 flex items-center justify-center">
                  <span className="text-gray-400 text-xs">🏆</span>
                </div>
                <p className="text-sm font-medium text-gray-700">Title</p>
                <p className="text-xs text-gray-400">Desc</p>
              </div>
            ))}
          </div>
        </div>

        {/* Right Column: Performance Progress Tracking (Issue #36) */}
        <div className="flex-1 min-w-0">
          <PerformanceProgressPanel />
        </div>
      </div>
    </div>
  );
}
