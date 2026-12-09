import { Inter } from "next/font/google";
import Navbar from "@/components/landing/Navbar";
import Footer from "@/components/landing/Footer";
import PricingFAQ from "@/components/landing/PricingFAQ";
import PricingCards from "@/components/landing/PricingCards";
import PricingCTA from "@/components/landing/PricingCTA";
import "@/components/landing/landing.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
export const metadata = { title: "Pricing | Interview Bot" };

export default function PricingPage() {
  return <div className={`landing ${inter.variable}`}>
    <Navbar sectionBase="/" />
    <main className="pricing-main">
      <PricingCards />
      <PricingFAQ />
      <PricingCTA />
    </main>
    <Footer />
  </div>;
}
