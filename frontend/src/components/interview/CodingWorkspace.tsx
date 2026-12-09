"use client";

import { useRef, useState } from "react";
import { Code2, Send } from "lucide-react";
import { CODING_PREFIX, MAX_CODE_LENGTH, formatCodingSolution } from "@/lib/interview/coding-workspace";
import type { InterviewMessage } from "@/types/interview";

const LANGUAGES = ["Python", "JavaScript", "TypeScript", "Java", "C++", "C", "C#", "Go", "Rust", "SQL", "Other"];
const KEYWORDS = /^(?:def|class|return|if|else|elif|for|while|in|is|not|and|or|import|from|try|catch|except|finally|raise|throw|break|continue|pass|const|let|var|function|new|public|private|static|void|int|float|double|bool|boolean|string|char|struct|enum|namespace|include|using|async|await|match|fn|impl|use|package|func|interface|type|select|where|join|group|order|by|limit|as|true|false|null|none|nil|self|this)$/i;
function HighlightedCode({ code }: { code: string }) {
  const tokens = code.split(/(\/\/[^\n]*|#[^\n]*|--[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b)/g);
  return <>{tokens.map((token, index) => <span key={index} className={KEYWORDS.test(token) ? "text-violet-300" : /^(\/\/|#|--)/.test(token) ? "text-slate-400" : /^["']/.test(token) ? "text-emerald-300" : /^\d/.test(token) ? "text-amber-300" : "text-slate-100"}>{token}</span>)}{"\n"}</>;
}

export default function CodingWorkspace({ question, disabled, onSubmit }: {
  question: InterviewMessage;
  disabled: boolean;
  onSubmit: (content: string) => Promise<boolean>;
}) {
  const [language, setLanguage] = useState("Python");
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const highlight = useRef<HTMLPreElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const busy = submitting || disabled;
  async function submit() {
    if (busy || !code.trim()) return;
    setSubmitting(true);
    try { await onSubmit(formatCodingSolution(language, code)); }
    finally { setSubmitting(false); }
  }
  return (
    <section className="flex min-h-[340px] min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line-subtle bg-card">
      <div className="space-y-2 border-b border-line-subtle p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-primary"><Code2 className="size-5 text-cta" /> Coding exercise</h2>
          <label className="flex items-center gap-2 text-xs text-secondary">Language
            <select value={language} onChange={event => setLanguage(event.target.value)} disabled={busy} className="rounded-md border border-line bg-card px-2 py-1.5 text-sm text-primary">
              {LANGUAGES.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
        </div>
        <p className="max-h-36 overflow-auto whitespace-pre-wrap text-sm leading-relaxed text-primary">{question.content.slice(CODING_PREFIX.length)}</p>
      </div>
      <div className="relative min-h-[180px] flex-1 bg-slate-950 text-sm text-white">
        <pre ref={highlight} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre p-4 font-mono text-sm leading-6 [tab-size:4]"><HighlightedCode code={code} /></pre>
        <textarea ref={input} aria-label="Coding solution" spellCheck={false} autoCapitalize="off" autoCorrect="off" wrap="off" value={code} maxLength={MAX_CODE_LENGTH} disabled={busy}
          placeholder="Write your solution here…"
          onChange={event => setCode(event.target.value)}
          onScroll={event => { if (highlight.current) { highlight.current.scrollTop = event.currentTarget.scrollTop; highlight.current.scrollLeft = event.currentTarget.scrollLeft; } }}
          onKeyDown={event => {
            if (event.key !== "Tab" || event.shiftKey) return;
            event.preventDefault();
            const { selectionStart, selectionEnd } = event.currentTarget;
            const updated = code.slice(0, selectionStart) + "    " + code.slice(selectionEnd);
            if (updated.length > MAX_CODE_LENGTH) return;
            setCode(updated);
            requestAnimationFrame(() => input.current?.setSelectionRange(selectionStart + 4, selectionStart + 4));
          }}
          className="absolute inset-0 h-full w-full resize-none overflow-auto whitespace-pre bg-transparent p-4 font-mono text-sm leading-6 text-transparent caret-white outline-none placeholder:text-slate-400 selection:bg-blue-500/50 [tab-size:4]" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle p-3">
        <p className="text-xs text-secondary">AI-reviewed, not executed · {code.length}/{MAX_CODE_LENGTH}</p>
        <button type="button" onClick={() => void submit()} disabled={busy || !code.trim()} className="inline-flex items-center gap-2 rounded-lg bg-cta px-4 py-2 text-sm font-semibold text-white hover:bg-cta-hover disabled:opacity-50"><Send className="size-4" />{submitting ? "Submitting…" : "Submit code"}</button>
      </div>
    </section>
  );
}
