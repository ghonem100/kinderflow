import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withSerwist } from '@serwist/turbopack';
import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');

const config: NextConfig = {
  poweredByHeader: false,
  // Self-contained server bundle for the production image (KF-S0-OPS-003):
  // `.next/standalone` carries only the files the server needs.
  output: 'standalone',
  reactStrictMode: true,
  // The workspace root holds the lockfile and the packages this app imports.
  turbopack: { root: repoRoot },
  outputFileTracingRoot: repoRoot,
};

export default createNextIntlPlugin('./i18n/request.ts')(withSerwist(config));
