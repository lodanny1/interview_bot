import Link from "next/link";
import Image from "next/image";
import { ArrowRight } from "lucide-react";
import robot from "./images/robot-thumbsup.png";

export default function PricingCTA() {
  return <section className="pricing-cta">
    <div><h2>Ready to Ace Your Next Interview?</h2><p>Build confidence with personalized AI mock interviews and actionable feedback.</p>
      <Link href="/signup" className="btn btn-primary">Start Practicing Free<ArrowRight size={18} /></Link></div>
    <Image src={robot} alt="Interview Bot robot giving a thumbs up" />
  </section>;
}
