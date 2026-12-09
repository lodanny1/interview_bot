"use client";
import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Lock, X } from "lucide-react";
import { normalizeTier, type SubscriptionTier } from "@/lib/subscription-tier";
export const canUse = (tier: SubscriptionTier, required: SubscriptionTier) => ["BASIC", "STANDARD", "PRO"].indexOf(tier) >= ["BASIC", "STANDARD", "PRO"].indexOf(required);
type Upgrade = { tier: "STANDARD" | "PRO"; feature: string };
const Access = createContext<{ tier: SubscriptionTier; upgrade: (value: Upgrade) => void }>({ tier: "BASIC", upgrade: () => {} });
export const useSubscriptionAccess = () => useContext(Access);
export function SubscriptionAccess({ tier, children }: { tier: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [request, setRequest] = useState<Upgrade | null>(null);
  return <Access.Provider value={{ tier: normalizeTier(tier), upgrade: value => { setRequest(value); dialog.current?.showModal(); } }}>
    {children}
    <dialog ref={dialog} aria-labelledby="upgrade-title" className="fixed top-1/2 left-1/2 m-0 w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line-subtle bg-card p-6 text-primary shadow-xl backdrop:bg-black/40">
      <div className="flex justify-between items-center"><span className="rounded-lg bg-tinted p-3 text-cta"><Lock className="size-5" /></span><button type="button" aria-label="Close" onClick={() => dialog.current?.close()}><X className="size-5" /></button></div>
      <h2 id="upgrade-title" className="mt-4 text-xl font-bold">Upgrade to {request?.tier === "PRO" ? "Pro" : "Standard"}</h2>
      <p className="mt-2 text-sm text-secondary">{request?.feature} requires the {request?.tier === "PRO" ? "Pro" : "Standard"} plan.</p>
      <div className="mt-6 flex justify-end gap-3"><button type="button" className="rounded-lg border border-line-subtle px-4 py-2 text-sm" onClick={() => dialog.current?.close()}>Not now</button><Link href="/settings" onClick={() => dialog.current?.close()} className="rounded-lg bg-cta px-4 py-2 text-sm font-semibold text-white">Manage Plan</Link></div>
    </dialog>
  </Access.Provider>;
}
