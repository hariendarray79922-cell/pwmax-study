import Link from "next/link";

type AppShellProps = {
  active: "study" | "tracker" | "batches" | "profile";
  children: React.ReactNode;
};

const nav = [
  { href: "/study", label: "Dashboard", icon: "⌂", key: "study" },
  { href: "/tracker", label: "Tracker", icon: "◫", key: "tracker" },
  { href: "/batches", label: "Batches", icon: "▦", key: "batches" },
  { href: "/profile", label: "Profile", icon: "●", key: "profile" },
] as const;

export default function AppShell({ active, children }: AppShellProps) {
  return (
    <div className="appShell">
      <aside className="sidebar">
        <Link href="/study" className="brand">
          <span className="brandMark">PW</span>
          <span>
            <b>PW MAX</b>
            <small>Study Portal</small>
          </span>
        </Link>

        <nav className="sideNav" aria-label="Study navigation">
          {nav.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              className={active === item.key ? "navItem active" : "navItem"}
            >
              <span>{item.icon}</span>
              <b>{item.label}</b>
            </Link>
          ))}
        </nav>

        <div className="sideFooter">
          <small>PW MAX</small>
          <span>Learn without limits</span>
        </div>
      </aside>

      <div className="mainArea">
        <header className="topbar">
          <div>
            <small>WELCOME BACK</small>
            <h1>PW MAX Student</h1>
          </div>

          <Link href="/profile" className="avatar" aria-label="Open profile">
            PM
          </Link>
        </header>

        <main className="content">{children}</main>
      </div>

      <nav className="mobileNav" aria-label="Mobile navigation">
        {nav.map((item) => (
          <Link
            key={item.key}
            href={item.href}
            className={active === item.key ? "mobileItem active" : "mobileItem"}
          >
            <span>{item.icon}</span>
            <b>{item.label}</b>
          </Link>
        ))}
      </nav>
    </div>
  );
}
