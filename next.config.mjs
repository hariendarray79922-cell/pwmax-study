/** @type {import("next").NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // On Cloudflare keep the existing OpenNext behavior. A separately built VPS
  // artifact uses native Node standalone hosting, not a Cloudflare Worker.
  ...(process.env.PWMAX_DEPLOY_TARGET === "vps"
    ? { output: "standalone" }
    : {}),
};

export default nextConfig;
