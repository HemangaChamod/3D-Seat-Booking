/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: ["host.docker.internal"],
  devIndicators: false
};

export default nextConfig;
