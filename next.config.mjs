/** @type {import("next").NextConfig} */
const noStoreHeaders = [
  { key: "Cache-Control", value: "no-store, no-cache, must-revalidate, max-age=0" },
  { key: "CDN-Cache-Control", value: "no-store" },
  { key: "Cloudflare-CDN-Cache-Control", value: "no-store" },
];

/** @type {import("next").NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async headers() {
    return [
      { source: "/study/:path*", headers: noStoreHeaders },
      { source: "/tracker", headers: noStoreHeaders },
      { source: "/contact", headers: noStoreHeaders },
    ];
  },
};

export default nextConfig;
