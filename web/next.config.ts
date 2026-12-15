import type { NextConfig } from 'next';

// Cache Components (the scaffold's default) is off on purpose: every page
// shows live stock that must be read on each request, so there is nothing to
// prerender or cache. Pages opt into per-request rendering themselves.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false, // keeps demo screenshots clean
};

export default nextConfig;
