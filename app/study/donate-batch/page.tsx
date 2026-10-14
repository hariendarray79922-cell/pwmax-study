import type { Metadata } from "next";
import Link from "next/link";
import styles from "./page.module.css";
import StudySidebarShared from "../../../components/StudySidebarShared";
import QuietSponsoredSlot from "../../../components/QuietSponsoredSlot";

export const metadata: Metadata = {
  title: "Contribute | PW MAX Study",
  description:
    "Request a batch, report broken study content or share material you are authorised to distribute.",
};

type IconName =
  | "arrow"
  | "book"
  | "check"
  | "flag"
  | "heart"
  | "lock"
  | "send"
  | "sparkles";

function Icon({
  name,
  size = 20,
}: {
  name: IconName;
  size?: number;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  const paths: Record<IconName, React.ReactNode> = {
    arrow: (
      <>
        <path d="m9 18 6-6-6-6" />
      </>
    ),
    book: (
      <>
        <path d="M12 7v14" />
        <path d="M3 18V4h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5v14h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
      </>
    ),
    check: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m8.5 12 2.2 2.2 4.8-5" />
      </>
    ),
    flag: (
      <>
        <path d="M5 21V4" />
        <path d="M5 5h11l-2 4 2 4H5" />
      </>
    ),
    heart: (
      <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z" />
    ),
    lock: (
      <>
        <rect x="4" y="10" width="16" height="11" rx="2" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
      </>
    ),
    send: (
      <>
        <path d="m22 2-7 20-4-9-9-4z" />
        <path d="M22 2 11 13" />
      </>
    ),
    sparkles: (
      <>
        <path d="m12 3-1.1 3.2a3 3 0 0 1-1.9 1.9L6 9.2l3 1.1a3 3 0 0 1 1.9 1.9L12 15.4l1.1-3.2a3 3 0 0 1 1.9-1.9l3-1.1-3-1.1a3 3 0 0 1-1.9-1.9z" />
        <path d="m5 16-.6 1.7a2 2 0 0 1-1.1 1.1l-1.7.6 1.7.6a2 2 0 0 1 1.1 1.1L5 22.8l.6-1.7A2 2 0 0 1 6.7 20l1.7-.6-1.7-.6a2 2 0 0 1-1.1-1.1z" />
      </>
    ),
  };

  return <svg {...common}>{paths[name]}</svg>;
}

const TELEGRAM_URL = "https://t.me/pw_max";

export default function ContributePage() {
  return (
    <div style={{ display: "flex", minHeight: "100dvh", width: "100%" }}>
      <StudySidebarShared />
      <main className={styles.page} style={{ flex: 1, minWidth: 0 }}>
      <div className={styles.ambientOne} aria-hidden="true" />
      <div className={styles.ambientTwo} aria-hidden="true" />

      <header className={styles.header}>
        <Link href="/study" className={styles.brand}>
          <span className={styles.brandMark}>PW</span>
          <span>
            <strong>PW MAX</strong>
            <small>Community contribution</small>
          </span>
        </Link>

        <Link href="/study" className={styles.backLink}>
          Back to Study
          <Icon name="arrow" size={16} />
        </Link>
      </header>

      <section className={styles.hero}>
        <div className={styles.eyebrow}>
          <Icon name="sparkles" size={16} />
          Help the learning community
        </div>

        <h1>
          Help PW MAX grow
          <span> the right way.</span>
        </h1>

        <p>
          Request a missing batch, report something that is not working, or
          share study material that you own or are authorised to distribute.
        </p>

        <div className={styles.heroActions}>
          <a
            href={TELEGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.primaryButton}
          >
            <Icon name="send" size={18} />
            Contact on Telegram
          </a>
          <Link href="/contact" className={styles.secondaryButton}>
            Open support page
          </Link>
        </div>
      </section>

      <section className={styles.actionGrid} aria-label="Contribution options">
        <article className={styles.actionCard}>
          <span className={styles.cardIcon + " " + styles.violet}>
            <Icon name="book" />
          </span>
          <small>REQUEST</small>
          <h2>Ask for a batch</h2>
          <p>
            Send the batch name, class, exam and language. A clear request is
            easier to verify and prioritise.
          </p>
        </article>

        <article className={styles.actionCard}>
          <span className={styles.cardIcon + " " + styles.green}>
            <Icon name="heart" />
          </span>
          <small>CONTRIBUTE</small>
          <h2>Share authorised material</h2>
          <p>
            You may share your own notes or resources only when you have the
            right to distribute them.
          </p>
        </article>

        <article className={styles.actionCard}>
          <span className={styles.cardIcon + " " + styles.amber}>
            <Icon name="flag" />
          </span>
          <small>REPORT</small>
          <h2>Flag broken content</h2>
          <p>
            Include the page, batch and lecture name plus a screenshot of the
            error so the issue can be reproduced.
          </p>
        </article>
      </section>

      <section className={styles.safetyCard}>
        <div className={styles.safetyIcon}>
          <Icon name="lock" size={25} />
        </div>

        <div className={styles.safetyCopy}>
          <div className={styles.safetyLabel}>KEEP YOUR ACCOUNT SAFE</div>
          <h2>Never send login secrets.</h2>
          <p>
            PW MAX support does not need your password, OTP, browser cookie,
            session token or payment information. Do not share another
            person&apos;s account or private material.
          </p>

          <div className={styles.safeList}>
            <span>
              <Icon name="check" size={17} />
              Batch name or public link
            </span>
            <span>
              <Icon name="check" size={17} />
              Error screenshot
            </span>
            <span>
              <Icon name="check" size={17} />
              Material you can legally share
            </span>
          </div>
        </div>
      </section>

      <section className={styles.steps}>
        <div className={styles.stepsHeading}>
          <small>BEFORE YOU MESSAGE</small>
          <h2>Three details make support much faster.</h2>
        </div>

        <ol>
          <li>
            <span>01</span>
            <div>
              <strong>Tell us what you need</strong>
              <p>Request, report or authorised contribution.</p>
            </div>
          </li>
          <li>
            <span>02</span>
            <div>
              <strong>Add useful context</strong>
              <p>Batch, subject, lecture and the exact issue.</p>
            </div>
          </li>
          <li>
            <span>03</span>
            <div>
              <strong>Protect private data</strong>
              <p>Remove names, phone numbers, tokens and payment details.</p>
            </div>
          </li>
        </ol>
      </section>

      <section className={styles.finalCard}>
        <div>
          <small>READY TO HELP?</small>
          <h2>Send a clear message to the PW MAX team.</h2>
          <p>We will review the request when the team is available.</p>
        </div>
        <a
          href={TELEGRAM_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.lightButton}
        >
          Open Telegram
          <Icon name="arrow" size={17} />
        </a>
      </section>

      <QuietSponsoredSlot placement="donate" variant="gallery" />

      <footer className={styles.footer}>
        <span>PW MAX • Learn without limits</span>
        <Link href="/study">Return to dashboard</Link>
      </footer>
      </main>
    </div>
  );
}
