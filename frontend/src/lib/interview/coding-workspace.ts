import type { InterviewMessage } from "@/types/interview";

export const CODING_PREFIX = "Coding exercise:\n";
export const SUBMISSION_PREFIX = "Coding solution (";
export const MAX_CODE_LENGTH = 3400;

// Infer the workspace from the saved transcript so a page reload can restore it.
export function getOpenCodingQuestion(messages: readonly InterviewMessage[]) {
  let question: InterviewMessage | null = null;
  for (const message of messages) {
    if (message.role === "interviewer" && message.content.startsWith(CODING_PREFIX)) {
      question = message;
    } else if (message.role === "candidate" && message.content.startsWith(SUBMISSION_PREFIX)) {
      question = null;
    }
  }
  return question;
}

export function formatCodingSolution(language: string, code: string): string {
  return `${SUBMISSION_PREFIX}${language}):\n${code.trimEnd()}`;
}

// The stored marker is application metadata, not interviewer dialogue.
export function interviewDialogue(content: string): string {
  return content.startsWith(CODING_PREFIX) ? content.slice(CODING_PREFIX.length) : content;
}
