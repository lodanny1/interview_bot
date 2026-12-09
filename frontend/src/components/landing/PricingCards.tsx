"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { plans } from "@/lib/pricing-plans";

export default function PricingCards() {
  const [annual, setAnnual] = useState(false);
  return <section className="pricing-section" aria-labelledby="pricing-heading">
    <div className="pricing-intro">
      <h1 id="pricing-heading">Invest in Your Career.<br /><span>Land Your Dream Job.</span></h1>
      <p>Compare plans for every stage of your interview preparation. Practice with AI mock interviews, personalized feedback and coaching.</p>
      <div className="pricing-toggle" role="group" aria-label="Billing preview">
        <button aria-pressed={!annual} onClick={() => setAnnual(false)}>Monthly Billing</button>
        <button aria-pressed={annual} onClick={() => setAnnual(true)}>Annual Billing</button>
      </div>
      <small>Simulated billing · No payment collected. Billing interval is a preview only.</small>
    </div>
    <div className="pricing-grid">
      {plans.map(p => { const Icon = p.icon; const free = p.tier === "BASIC"; const amount = Number(p.price.slice(1)) * (annual ? 12 : 1);
        return <article className={`pricing-card pricing-${p.tier.toLowerCase()}`} key={p.tier}>
          <div className="pricing-card-top"><span>{p.tag}</span><Icon size={20} aria-hidden /></div>
          <h2>{p.name}</h2><p className="pricing-description">{p.description}</p>
          <div className="pricing-amount"><strong>${amount}</strong><span> / {free ? "forever free" : annual ? "year" : "month"}</span><small>{free ? "No payment method required" : "Simulated billing · Change anytime"}</small></div>
          <ul>{p.features.map(f => <li key={f}><Check size={16} aria-hidden />{f}</li>)}</ul>
        </article>;
      })}
    </div>
    <p className="pricing-note">Start with a free account. Manage your subscription anytime in Settings after signing in.</p>
    <p className="pricing-note">Plan benefits shown are the intended subscription features.</p>
  </section>;
}
