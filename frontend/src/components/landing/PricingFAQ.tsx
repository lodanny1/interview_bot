import { ChevronDown } from "lucide-react";

const questions = [
  ["Can I switch or cancel my plan anytime?", "Yes. After signing in, open Manage Plan in Settings. You can upgrade or return to Basic."],
  ["How realistic are the AI interview simulations?", "Practice with AI-generated questions tailored to your target role, company and resume. Feedback helps you prepare, but does not guarantee hiring outcomes."],
  ["What is included in each practice mode?", "Basic offers text practice, Standard adds voice practice, and Pro adds video practice and presentation analysis. These are the planned tier benefits."],
  ["What payment options do you support?", "This project uses simulated subscriptions. No payment details are collected and no money is charged."],
] as const;

export default function PricingFAQ() {
  return <section id="faq" className="pricing-faq">
    <p className="pricing-eyebrow">GOT QUESTIONS?</p>
    <h2>Frequently Asked Questions</h2>
    <p>Everything you need to know about pricing and interview practice.</p>
    <div className="pricing-faq-list">
      {questions.map(([q, a]) => <details key={q}><summary>{q}<ChevronDown size={18} aria-hidden /></summary><p>{a}</p></details>)}
    </div>
  </section>;
}
