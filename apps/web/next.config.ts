import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: [
    "@pravvar/shared-types",
    "@pravvar/canon",
    "@pravvar/policy-engine",
    "@pravvar/policy-store",
    "@pravvar/prava-client",
  ],
};

export default nextConfig;
