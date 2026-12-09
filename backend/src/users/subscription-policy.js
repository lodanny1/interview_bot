const rank = tier => ({ BASIC: 0, STANDARD: 1, PRO: 2, PREMIUM: 2 }[tier] ?? 0);
const allows = (tier, required) => rank(tier) >= rank(required);
const requiredForMode = mode => mode === "avatar" ? "PRO" : mode === "voice" ? "STANDARD" : "BASIC";
function upgradeError(requiredTier, feature) {
  return Object.assign(new Error(`${feature} requires ${requiredTier === "PRO" ? "Pro" : "Standard"}.`), { code: "upgrade_required", requiredTier });
}
function enforceMode(tier, mode) {
  const required = requiredForMode(mode);
  if (!allows(tier, required)) throw upgradeError(required, mode === "avatar" ? "Video interviews" : "Voice interviews");
}
function filterReport(report, tier) {
  if (!report) return report;
  const filtered = { ...report };
  if (!allows(tier, "STANDARD")) { filtered.questions = []; delete filtered.fillerMetrics; }
  if (!allows(tier, "PRO")) delete filtered.visualFeedback;
  return filtered;
}
function filterMessages(messages, tier) {
  return messages.map(message => {
    const filtered = { ...message };
    if (!allows(tier, "STANDARD")) delete filtered.words;
    if (!allows(tier, "PRO")) delete filtered.visual_metrics;
    return filtered;
  });
}
module.exports = { allows, enforceMode, filterReport, filterMessages, upgradeError };
