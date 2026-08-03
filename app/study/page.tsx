"use client";

import { useEffect, useState } from "react";

type Profile = {
  name: string;
  mobile: string;
  randomID: string;
  avatarText?: string;
};

type ProfileResponse = {
  success: boolean;
  profile?: Profile;
};

export default function StudyPage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;

    async function loadProfile() {
      try {
        // Same-origin call. Route study-domain/api/* to the PW MAX backend Worker.
        const response = await fetch("/api/profile", {
          method: "GET",
          credentials: "include",
          cache: "no-store",
        });

        if (!response.ok) {
          throw new Error(`Profile request failed: ${response.status}`);
        }

        const data = (await response.json()) as ProfileResponse;

        if (!data.success || !data.profile) {
          throw new Error("Profile not found");
        }

        if (!cancelled) {
          setProfile(data.profile);
          setStatus("ready");
        }
      } catch (error) {
        console.error(error);

        if (!cancelled) {
          setStatus("error");
        }
      }
    }

    loadProfile();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main style={styles.page}>
      <section style={styles.card}>
        <div style={styles.logo}>PW</div>

        {status === "loading" && (
          <>
            <p style={styles.eyebrow}>PW MAX STUDY</p>
            <h1 style={styles.heading}>Preparing your study space…</h1>
            <p style={styles.text}>
              Your profile is being checked securely.
            </p>
          </>
        )}

        {status === "ready" && profile && (
          <>
            <p style={styles.eyebrow}>WELCOME TO PW MAX</p>
            <h1 style={styles.heading}>Hello, {profile.name}</h1>
            <p style={styles.text}>
              Your profile is ready. The complete study dashboard will be added
              in the next step.
            </p>

            <div style={styles.profileBox}>
              <span style={styles.label}>Profile name</span>
              <strong>{profile.name}</strong>

              <span style={styles.label}>Mobile</span>
              <strong>{profile.mobile}</strong>
            </div>
          </>
        )}

        {status === "error" && (
          <>
            <p style={styles.eyebrow}>LOGIN REQUIRED</p>
            <h1 style={styles.heading}>Profile could not be loaded.</h1>
            <p style={styles.text}>
              Open PW MAX from the Start Learning or Study / Batches button.
            </p>

            <a href="https://pwmax.live/go?next=/study" style={styles.button}>
              Continue from PW MAX →
            </a>
          </>
        )}
      </section>
    </main>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    padding: "24px",
    display: "grid",
    placeItems: "center",
    background:
      "radial-gradient(circle at 15% 10%, rgba(37,99,235,.16), transparent 28%), #f5f9ff",
    color: "#101828",
    fontFamily:
      "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif",
  },
  card: {
    width: "min(100%, 620px)",
    padding: "clamp(28px, 6vw, 52px)",
    border: "1px solid #d8e5f8",
    borderRadius: "28px",
    background: "rgba(255,255,255,.92)",
    boxShadow: "0 24px 70px rgba(31,83,164,.14)",
    textAlign: "center",
  },
  logo: {
    width: "66px",
    height: "66px",
    margin: "0 auto 25px",
    borderRadius: "20px",
    display: "grid",
    placeItems: "center",
    color: "white",
    background: "linear-gradient(145deg,#1769ff,#69adff)",
    fontSize: "22px",
    fontWeight: 950,
    boxShadow: "0 15px 32px rgba(23,105,255,.25)",
  },
  eyebrow: {
    margin: 0,
    color: "#0e4fd0",
    fontSize: "11px",
    fontWeight: 900,
    letterSpacing: "1.2px",
  },
  heading: {
    margin: "12px 0 0",
    fontSize: "clamp(32px, 7vw, 50px)",
    lineHeight: 1.05,
    letterSpacing: "-1.8px",
  },
  text: {
    maxWidth: "500px",
    margin: "17px auto 0",
    color: "#667085",
    fontSize: "16px",
    lineHeight: 1.65,
    fontWeight: 600,
  },
  profileBox: {
    marginTop: "28px",
    padding: "20px",
    borderRadius: "18px",
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "9px 18px",
    textAlign: "left",
    background: "#eef4ff",
    border: "1px solid #d7e5fa",
  },
  label: {
    color: "#667085",
    fontSize: "12px",
    fontWeight: 700,
  },
  button: {
    minHeight: "52px",
    marginTop: "27px",
    padding: "0 20px",
    borderRadius: "15px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    background: "linear-gradient(100deg,#1769ff,#0e4fd0)",
    color: "white",
    fontWeight: 900,
    textDecoration: "none",
    boxShadow: "0 15px 34px rgba(23,105,255,.24)",
  },
};
