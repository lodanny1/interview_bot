import { describe, expect, it } from "vitest";
import { CODING_PREFIX, formatCodingSolution, getOpenCodingQuestion, interviewDialogue } from "./coding-workspace";
import type { InterviewMessage } from "@/types/interview";
const message = (role: InterviewMessage["role"], content: string, id = "1"): InterviewMessage => ({ role, content, id, timestamp: new Date(0) });
describe("coding workspace", () => {
  it("restores an open coding exercise from the transcript", () => {
    const question = message("interviewer", CODING_PREFIX + "Reverse a list");
    expect(getOpenCodingQuestion([question, message("candidate", "Can I use Python?"), message("interviewer", "Yes.")])).toEqual(question);
  });
  it("closes after submitting a solution and preserves the code", () => {
    const solution = formatCodingSolution("Python", "def f():\n    return 1");
    expect(solution).toBe("Coding solution (Python):\ndef f():\n    return 1");
    expect(getOpenCodingQuestion([message("interviewer", CODING_PREFIX + "Write a function"), message("candidate", solution)])).toBeNull();
  });
  it("removes only the internal coding marker from displayed dialogue", () => {
    expect(interviewDialogue(CODING_PREFIX + "Let's move on to a problem.")).toBe("Let's move on to a problem.");
    expect(interviewDialogue("Can you explain your approach?")).toBe("Can you explain your approach?");
  });
  it("does not open from a candidate message", () => {
    expect(getOpenCodingQuestion([message("candidate", CODING_PREFIX + "Test")])).toBeNull();
  });
});
