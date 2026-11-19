import type { Metadata, Viewport } from "next";
import "./globals.css";
import PwmaxRuntime from "../components/PwmaxRuntime";
import GlobalStudySidebar from "../components/GlobalStudySidebar";
import AppOnlyDownloads from "../components/AppOnlyDownloads";

export const metadata: Metadata = {
  title: "PW MAX Study",
  description: "PW MAX study portal",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f6f8fc",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body><PwmaxRuntime /><GlobalStudySidebar /><AppOnlyDownloads />{children}</body>
    </html>
  );
}
