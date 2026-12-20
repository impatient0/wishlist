// Minimal pathname routing and #recover= fragment parsing per ADR 0007 (no router library).
export type Route =
  | { kind: 'root' }
  | { kind: 'publicView'; slug: string }
  | { kind: 'admin' }
  | { kind: 'notFound' };

function safeDecodeURIComponent(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export function parseRoute(pathname: string): Route {
  if (pathname === '/') {
    return { kind: 'root' };
  }

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return { kind: 'admin' };
  }

  if (pathname.startsWith('/v/')) {
    const rest = pathname.slice(3);
    if (rest.length > 0 && !rest.includes('/')) {
      const slug = safeDecodeURIComponent(rest);
      if (slug !== null && slug.length > 0 && !slug.includes('/')) {
        return { kind: 'publicView', slug };
      }
    }
    return { kind: 'notFound' };
  }

  return { kind: 'notFound' };
}

export function extractRecoveryCodeFromHash(hash: string): string | null {
  if (!hash.startsWith('#') || hash.length < 2) {
    return null;
  }
  const params = new URLSearchParams(hash.slice(1));
  const raw = params.get('recover');
  if (raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function buildRecoveryShareUrl(origin: string, slug: string, recoveryCode: string): string {
  return `${origin}/v/${encodeURIComponent(slug)}#recover=${encodeURIComponent(recoveryCode)}`;
}
