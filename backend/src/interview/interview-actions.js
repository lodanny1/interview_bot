// The transcript is the durable state; no schema change or client-only flags.
const CODING_PREFIX = "Coding exercise:\n";
const SUBMISSION_PREFIX = "Coding solution (";
const SOFTWARE_ROLE = /\b(?:software (?:engineering|engineer|developer|development(?: engineer)?|programmer)|(?:front[ -]?end|back[ -]?end|full[ -]?stack|web|mobile|application|game|embedded) (?:engineer|developer)|(?:machine learning|ml|ai|data) engineer|data scientist|programmer|sde|swe)\b/i;
const NON_SOFTWARE_ROLE = /\b(?:mechanical|civil|chemical|medical|physician|doctor|nurse|dentist|clinical|surgeon|pharmacist|therapist)\b/i;

function codingEligible({ role, interviewType, title } = {}) {
  if (!/^(technical|mixed)$/i.test(interviewType || "")) return false;
  const name = role && !/^(entry(?: level)?|junior|mid(?: level)?|senior|lead(?: \/ manager)?|executive|intern|manager|not provided)$/i.test(role.trim()) ? role : (title || role || "");
  return !NON_SOFTWARE_ROLE.test(name) && SOFTWARE_ROLE.test(name);
}
function codingState(conversation = []) {
  let used = false, active = false;
  for (const message of conversation) {
    if (message.role === "assistant" && message.content.startsWith(CODING_PREFIX)) {
      used = true; active = true;
    } else if (message.role === "user" && message.content.startsWith(SUBMISSION_PREFIX)) {
      active = false;
    }
  }
  return { used, active };
}
function parseInterviewAction(response, { allowCoding = false, allowEnding = true, codingActive = false } = {}) {
  const raw = String(response?.text || "").trim();
  let parsed;
  try { parsed = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/gi, "")); } catch {
    // Keep legacy plain-text answers usable, but never interpret them as actions.
    return { ...response, text: raw.startsWith("{") || raw.startsWith("```") || raw.startsWith(CODING_PREFIX) ? "Could you elaborate on your approach?" : raw, intent: "CONTINUE_INTERVIEW" };
  }
  const text = typeof parsed?.response === "string" ? parsed.response.trim() : "";
  if (!text) return { ...response, text: "Could you elaborate on your approach?", intent: "CONTINUE_INTERVIEW" };
  if (parsed.intent === "END_INTERVIEW") return allowEnding ? { ...response, text, intent: "END_INTERVIEW" } : { ...response, text: "Could you explain your solution’s time and space complexity?", intent: "CONTINUE_INTERVIEW" };
  if (parsed.intent === "CODING_QUESTION") return allowCoding
    ? { ...response, text: CODING_PREFIX + text.replace(/^Coding exercise:\s*/i, ""), intent: "CODING_QUESTION" }
    : { ...response, text: codingActive ? text.replace(/^Coding exercise:\s*/i, "") : "Let's discuss a technical challenge relevant to your role. How would you approach it?", intent: "CONTINUE_INTERVIEW" };
  return { ...response, text: text.startsWith(CODING_PREFIX) ? (codingActive ? text.slice(CODING_PREFIX.length) : "Could you explain your technical approach?") : text, intent: "CONTINUE_INTERVIEW" };
}
// Conservative full-utterance fallback for clear present-tense exit requests.
// Do not search arbitrary substrings in answers, code, or quoted examples.
function explicitExit(content) {
  if (typeof content !== "string" || content.startsWith(SUBMISSION_PREFIX)) return false;
  const text = content.toLowerCase().replace(/[’‘]/g, "'").replace(/[,!.?]+/g, " ").replace(/\s+/g, " ").trim();
  return /^(?:(?:hey|sorry|i'm sorry|i am sorry|unfortunately|well|okay|ok|yeah|yes|um|uh|thank you|thanks) )*(?:(?:i'm|i am) (?:short on|out of|running out of) time )?(?:i (?:(?:kind of|sort of|really|actually|just|um|uh) )*(?:have|need|got) to (?:go|leave)(?: right now| now| early)?|i (?:must|should) (?:go|leave)(?: right now| now)?|(?:can|could|shall) we (?:end|stop|finish|wrap up)(?: (?:the|this|our) interview| here| now)?|(?:let's|let us) (?:end|stop|finish|wrap up)(?: (?:the|this|our) interview| here| now)?|i (?:want|would like|need) to (?:end|stop|finish) (?:the|this|our) interview|that's all for today)(?: (?:please|thank you|thanks|sorry))*$/.test(text);
}

function candidateGreetingName(value) {
  if (typeof value !== "string" || value.includes("@")) return "";
  return value.replace(/[<>\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80).trim();
}

function introductionMessage(displayName, prompt) {
  const name = candidateGreetingName(displayName);
  const greeting = name ? `Hello, ${name}!` : "Hello!";
  const agenda = codingEligible(prompt)
    ? "We'll start with a brief introduction, then move to a coding exercise and technical follow-up questions."
    : "We'll start with a brief introduction, then move into questions relevant to your interview.";
  return `${greeting} I'm your interviewer today. ${agenda} To get started, could you briefly introduce yourself?`;
}

function codingDue(conversation, prompt) {
  if (!codingEligible(prompt) || codingState(conversation).used) return false;
  return conversation.filter(m => m.role === "user" && !explicitExit(m.content) && !m.content.startsWith(SUBMISSION_PREFIX) && m.content.trim().split(/\s+/).length >= 2 && !/^(?:can|could|would) (?:you|we) (?:clarify|repeat|move on|skip|explain|take a break)/i.test(m.content.trim()) && !m.content.trim().endsWith("?")).length >= 1;
}

function enforceInterviewAction(response, conversation, prompt) {
  const latest = conversation[conversation.length - 1];
  if (latest?.role === "user" && explicitExit(latest.content)) {
    return response.intent === "END_INTERVIEW" ? response : { ...response, intent: "END_INTERVIEW", text: "Of course. Thank you for taking the time to practice today. Best of luck with your upcoming interview!" };
  }
  if (response.intent === "END_INTERVIEW") return response;
  const allowed = codingDue(conversation, prompt);
  if (allowed && response.intent === "CODING_QUESTION" && response.text.startsWith(CODING_PREFIX)) return response;
  if (codingDue(conversation, prompt)) {
    // Reliable fallback if the model ignores the required coding action.
    return { ...response, intent: "CODING_QUESTION", text: CODING_PREFIX + "Let's move to a coding exercise. Given an array of integers and a target, return the indices of two distinct elements whose sum equals the target. For example, [2, 7, 11, 15] with target 9 returns [0, 1]. Assume exactly one solution exists. Use any language and explain your approach as you work." };
  }
  return response;
}
module.exports = { CODING_PREFIX, SUBMISSION_PREFIX, codingEligible, codingState, parseInterviewAction, explicitExit, codingDue, enforceInterviewAction, candidateGreetingName, introductionMessage };
