"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CreditCard, X } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { SettingRow } from "../SettingRow";
import { SettingsCard } from "../SettingsCard";
import { normalizeTier, type SubscriptionTier } from "@/lib/subscription-tier";
import type { Plan } from "@/types/settings";

import { plans } from "@/lib/pricing-plans";

export function SubscriptionSection({ plan }: { plan: Plan }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const current = normalizeTier(plan.name.toUpperCase());
  const [selected, setSelected] = useState<SubscriptionTier>(current);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open() {
    setSelected(current);
    setError(null);
    dialog.current?.showModal();
  }

  async function save() {
    if (pending || selected === current) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/settings/subscription", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier: selected, simulated: true }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to change your plan.");
      dialog.current?.close();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to change your plan.");
    } finally {
      setPending(false);
    }
  }

  return (
    <SettingsCard
      icon={CreditCard}
      title="Subscription & Plan"
      description="Manage billing cycle and subscription features"
      headerEnd={<Badge>{plan.status}</Badge>}
    >
      <SettingRow
        filled
        title={`${plan.name} (${plan.price})`}
        control={<Button variant="soft" size="sm" onClick={open}>Manage Plan</Button>}
      />
      <dialog
        ref={dialog}
        aria-labelledby="manage-plan-title"
        onCancel={(event) => { if (pending) event.preventDefault(); }}
        className="fixed top-1/2 left-1/2 m-0 w-[94vw] max-w-5xl -translate-x-1/2 -translate-y-1/2 max-h-[90dvh] overflow-y-auto rounded-2xl border border-line-subtle bg-card p-5 text-primary shadow-xl backdrop:bg-black/40 sm:p-8"
      >
        <div className="flex justify-end">
          <button type="button" aria-label="Close plan selection" disabled={pending} onClick={() => dialog.current?.close()} className="rounded-lg p-2 text-secondary hover:bg-tinted disabled:opacity-50">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="text-center">
          <h2 id="manage-plan-title" className="text-2xl font-bold sm:text-3xl">Invest in Your Career.</h2>
          <p className="text-2xl font-bold text-cta sm:text-3xl">Land Your Dream Job.</p>
          <p className="mx-auto mt-3 max-w-xl text-sm text-secondary">Choose the plan that fits your interview preparation.</p>
          <p className="mt-2 text-xs text-tertiary">Simulated subscription checkout. No payment will be collected.</p>
        </div>
        <fieldset disabled={pending} className="mt-6 grid gap-4 md:grid-cols-3">
          <legend className="sr-only">Choose subscription</legend>
          {plans.map((p) => {
            const Icon = p.icon;
            return (
              <label key={p.tier} className={`relative flex cursor-pointer flex-col rounded-2xl border bg-card p-5 shadow-sm transition-colors focus-within:ring-2 focus-within:ring-cta ${selected === p.tier ? "border-cta ring-2 ring-cta" : "border-line-subtle hover:border-cta"}`}>
                <input type="radio" name="subscription-tier" value={p.tier} checked={selected === p.tier} onChange={() => setSelected(p.tier)} className="sr-only" />
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-tinted px-2 py-1 text-[11px] font-medium text-secondary">{p.tag}</span>
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-tinted text-secondary"><Icon className="size-4" aria-hidden /></span>
                </div>
                <h3 className="mt-3 text-xl font-bold">{p.name}</h3>
                <p className="mt-2 min-h-12 text-sm text-secondary">{p.description}</p>
                <div className="-mx-5 my-4 bg-app px-5 py-4">
                  <span className="text-3xl font-bold">{p.price}</span>
                  <span className="ml-1 text-xs text-secondary">{p.tier === "BASIC" ? "/ forever free" : "/ month"}</span>
                  <p className="mt-1 text-xs text-secondary">{p.tier === "BASIC" ? "No payment method required" : "Monthly plan · Simulated billing"}</p>
                </div>
                <ul className="mb-5 flex flex-1 flex-col gap-3">
                  {p.features.map(feature => (
                    <li key={feature} className="flex items-start gap-2 text-sm"><Check className="mt-0.5 size-4 shrink-0 text-cta" aria-hidden />{feature}</li>
                  ))}
                </ul>
                <span className={`mt-auto rounded-lg px-3 py-2.5 text-center text-sm font-semibold ${selected === p.tier ? "bg-cta text-white" : "bg-tinted text-secondary"}`}>
                  {p.tier === current ? "Current plan" : selected === p.tier ? "Selected" : `Choose ${p.name}`}
                </span>
              </label>
            );
          })}
        </fieldset>
        <p className="mt-4 text-xs text-secondary">Changes take effect after confirmation. Existing interview history is retained.</p>
        {error && <p role="alert" className="mt-3 text-sm text-error">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="soft" disabled={pending} onClick={() => dialog.current?.close()}>Cancel</Button>
          <Button disabled={pending || selected === current} onClick={save}>{pending ? "Updating…" : "Confirm Plan"}</Button>
        </div>
      </dialog>
    </SettingsCard>
  );
}
