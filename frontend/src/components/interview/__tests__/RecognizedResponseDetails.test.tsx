// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  RECOGNIZED_COPY as COPY,
  RecognizedResponseDetails,
} from "@/components/interview/RecognizedResponseDetails";

afterEach(cleanup);

const words = [
  { text: "I", start: 0, end: 0.2 },
  { text: "led", start: 0.3, end: 0.6 },
  { text: "the", start: 0.7, end: 0.8 },
  { text: "project", start: 0.9, end: 1.5 },
];

describe("RecognizedResponseDetails", () => {
  it("shows nothing for typed answers in a text interview", () => {
    const { container } = render(
      <RecognizedResponseDetails
        message={{ role: "candidate", content: "Typed" }}
        mode="text"
      />,
    );

    expect(container.innerHTML).toBe("");
  });

  it("shows nothing for interviewer messages", () => {
    const { container } = render(
      <RecognizedResponseDetails
        message={{ role: "interviewer", content: "Question", words }}
        mode="voice"
      />,
    );

    expect(container.innerHTML).toBe("");
  });

  it("reveals what was heard for an answer sent as heard", async () => {
    render(
      <RecognizedResponseDetails
        message={{ role: "candidate", content: "I led the project.", words }}
        mode="voice"
      />,
    );

    expect(screen.getByText(COPY.spoken)).toBeTruthy();
    expect(screen.queryByText(COPY.edited)).toBeNull();
    expect(screen.queryByText("I led the project")).toBeNull();

    const toggle = screen.getByRole("button", { name: COPY.show });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    await userEvent.click(toggle);

    expect(screen.getByRole("button", { name: COPY.hide }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("I led the project")).toBeTruthy();
    expect(screen.getByText(COPY.sentAsHeard)).toBeTruthy();
    expect(screen.getByText(COPY.details(4, "2 sec"))).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: COPY.hide }));
    expect(screen.queryByText("I led the project")).toBeNull();
  });

  it("flags an answer that was edited before sending", async () => {
    render(
      <RecognizedResponseDetails
        message={{ role: "candidate", content: "I led the whole project.", words }}
        mode="voice"
      />,
    );

    expect(screen.getByText(COPY.edited)).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: COPY.show }));

    expect(screen.getByText("I led the project")).toBeTruthy();
    expect(screen.getByText(COPY.editedNote)).toBeTruthy();
  });

  it("explains when a voice answer has no speech transcript", () => {
    render(
      <RecognizedResponseDetails
        message={{ role: "candidate", content: "Typed instead", words: [{ text: 5 }] }}
        mode="voice"
      />,
    );

    expect(screen.getByText(COPY.unavailable)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("summarizes the transcript", () => {
    expect(COPY.summary({ spoken: 1, edited: 0, unavailable: 0 })).toBe("1 spoken answer");
    expect(COPY.summary({ spoken: 3, edited: 1, unavailable: 2 })).toBe(
      "3 spoken answers · 1 edited before sending · 2 without a speech transcript",
    );
  });
});
