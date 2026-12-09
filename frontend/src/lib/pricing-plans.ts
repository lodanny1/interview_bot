import { Rocket, Sparkles, Award } from "lucide-react";

export const plans = [
  { tier: "BASIC", name: "Basic", price: "$0", tag: "Starter Pack", icon: Rocket,
    description: "Explore AI-driven mock interviews at your own pace.",
    features: ["5 mock interviews per month", "Interactive text practice", "Basic interview feedback", "Resume upload and review", "Target jobs, calendar and basic progress"] },
  { tier: "STANDARD", name: "Standard", price: "$10", tag: "Active Job Seeker", icon: Sparkles,
    description: "A complete practice toolkit for active job seekers.",
    features: ["Unlimited mock interviews", "Detailed per-question feedback", "Voice interview practice", "Filler words, speaking pace and pause analysis", "Everything in Basic"] },
  { tier: "PRO", name: "Pro", price: "$15", tag: "Intensive Preparation", icon: Award,
    description: "Advanced preparation with personalized presentation analysis.",
    features: ["Everything in Standard", "Video interview practice", "Eye contact and body language analysis", "Contextual presentation coaching", "Advanced progress analytics"] },
] as const;
