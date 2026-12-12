import path from 'node:path';
import type { NextConfig } from 'next';

/**
 * 브라우저 → web(:3000)/api/* → (rewrite) → api(:4000)/*
 * 같은 출처라 CORS 없이 httpOnly 세션 쿠키를 그대로 쓴다.
 * rewrites 는 빌드 시점에 routes-manifest 에 기록되므로 Docker 빌드 인자로 주입한다.
 */
const apiInternalUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  output: 'standalone',
  // 모노레포 루트 기준으로 의존성을 추적해야 standalone 에 workspace 패키지가 포함된다
  outputFileTracingRoot: path.join(import.meta.dirname, '../../'),
  poweredByHeader: false,
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiInternalUrl}/:path*` }];
  },
};

export default nextConfig;
