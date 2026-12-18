import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Local-only app: runs talk to Ollama on this machine and write to data/bench.sqlite.
  devIndicators: false,
};

export default nextConfig;
