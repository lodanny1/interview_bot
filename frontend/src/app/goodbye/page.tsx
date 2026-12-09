import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Inter } from "next/font/google";
import { CheckCircle2 } from "lucide-react";
import logo from "@/components/landing/images/logo.png";
import Footer from "@/components/landing/Footer";
import "@/components/landing/landing.css";
import styles from "./goodbye.module.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export default async function GoodbyePage() {
  const cookieStore = await cookies();
  if (cookieStore.get("phyyve_account_deleted")?.value !== "1" || cookieStore.has("ib_session")) redirect("/");

  return (
    <div className={`landing ${inter.variable} ${styles.wrapper}`}>
    <main className={`${styles.page} ${inter.className}`}>
      <section className={styles.card} aria-labelledby="goodbye-title">
        <div className={styles.brand}>
          <Image src={logo} alt="" width={32} height={32} />
          <span>Phyyve</span>
        </div>
        <div className={styles.mascot}>
          <Image src="/bye.png" alt="Phyyve wearing a graduation gown and waving goodbye" width={240} height={240} priority />
        </div>
        <h1 id="goodbye-title">Here&apos;s to your<br />next chapter!</h1>
        <p className={styles.message}>Wherever your journey takes you, we hope you&apos;re stepping into it with a little more confidence. Thanks for letting Phyyve be part of your story.</p>
        <p className={styles.confirmation}><CheckCircle2 size={16} aria-hidden="true" /> Your account has been successfully deleted.</p>
        <Link href="/" className={styles.button}>Until Next Time!</Link>
      </section>
    </main>
    <Footer />
    </div>
  );
}
