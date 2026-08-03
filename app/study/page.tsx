import Link from "next/link";
import AppShell from "../../components/AppShell";

const cards = [
  {
    tag: "Continue learning",
    title: "Your active batches",
    text: "Open your enrolled batches and continue from where you stopped.",
    href: "/batches",
    action: "View batches",
  },
  {
    tag: "Quick access",
    title: "Saved lectures",
    text: "Resume lectures and keep your daily study momentum.",
    href: "/batches",
    action: "Open lectures",
  },
  {
    tag: "Practice",
    title: "Tests & revision",
    text: "Use practice material and revise important topics.",
    href: "/batches",
    action: "Start practice",
  },
];

export default function StudyPage() {
  return (
    <AppShell active="study">
      <section className="welcomePanel">
        <div>
          <span className="eyebrow">SMART LEARNING</span>
          <h2>Everything you need to keep moving forward.</h2>
          <p>
            Access batches, lectures and study resources through one clean
            dashboard.
          </p>

          <Link href="/batches" className="primaryButton">
            Explore Batches →
          </Link>
        </div>

        <div className="heroVisual" aria-hidden="true">
          <span className="heroOrb" />
          <div className="heroCard">
            <span>PW</span>
            <b>Study smarter</b>
            <small>Stay consistent every day</small>
          </div>
        </div>
      </section>

      <section className="statsGrid">
        <article>
          <b>24×7</b>
          <span>Learning access</span>
        </article>
        <article>
          <b>Fast</b>
          <span>Cloud delivery</span>
        </article>
        <article>
          <b>All devices</b>
          <span>Responsive experience</span>
        </article>
      </section>

      <section className="sectionBlock">
        <div className="sectionTitle">
          <div>
            <small>YOUR STUDY SPACE</small>
            <h2>Quick actions</h2>
          </div>
        </div>

        <div className="actionGrid">
          {cards.map((card) => (
            <article className="actionCard" key={card.title}>
              <span className="cardTag">{card.tag}</span>
              <h3>{card.title}</h3>
              <p>{card.text}</p>
              <Link href={card.href}>{card.action} →</Link>
            </article>
          ))}
        </div>
      </section>
    </AppShell>
  );
}
