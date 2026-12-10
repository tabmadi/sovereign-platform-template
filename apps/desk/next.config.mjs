// Next.js config of desk, per ADR-0402. The image runs the standalone server on Node.js, like the admin console.

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  reactStrictMode: true,
  // The repository keeps one AGENTS.md at its root, so `next dev` must not write its own.
  agentRules: false,
  // Nor may `next dev` write its upgrade notes into an AGENTS.md of the app.
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
};

export default nextConfig;
