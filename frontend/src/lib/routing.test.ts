import { describe, expect, it } from 'vitest';
import { buildRecoveryShareUrl, extractRecoveryCodeFromHash, parseRoute } from './routing';

describe('routing helpers', () => {
  it('parses root, /v/:slug, /admin*, and unknown routes without a router library', () => {
    expect(parseRoute('/')).toEqual({ kind: 'root' });
    expect(parseRoute('/v/k8xP2mQ9vL4nR7wT1yZ3aB')).toEqual({
      kind: 'publicView',
      slug: 'k8xP2mQ9vL4nR7wT1yZ3aB',
    });
    expect(parseRoute('/v/my%20list')).toEqual({
      kind: 'publicView',
      slug: 'my list',
    });
    expect(parseRoute('/admin')).toEqual({ kind: 'admin' });
    expect(parseRoute('/admin/')).toEqual({ kind: 'admin' });
    expect(parseRoute('/admin/views/123')).toEqual({ kind: 'admin' });
    expect(parseRoute('/v/')).toEqual({ kind: 'notFound' });
    expect(parseRoute('/v/slug/extra')).toEqual({ kind: 'notFound' });
    expect(parseRoute('/v/%E0%A4%A')).toEqual({ kind: 'notFound' });
    expect(parseRoute('/v/a%2Fb')).toEqual({ kind: 'notFound' });
    expect(parseRoute('/other')).toEqual({ kind: 'notFound' });
  });

  it('extracts #recover=<code> from URL hash fragments', () => {
    expect(extractRecoveryCodeFromHash('#recover=7K3M-9P2X-4W8N-6Q5V')).toBe(
      '7K3M-9P2X-4W8N-6Q5V',
    );
    expect(extractRecoveryCodeFromHash('#recover=%207K3M-9P2X-4W8N-6Q5V%20')).toBe(
      '7K3M-9P2X-4W8N-6Q5V',
    );
    expect(extractRecoveryCodeFromHash('#foo=bar&recover=ABCD-EFGH-JKLM-NPQR')).toBe(
      'ABCD-EFGH-JKLM-NPQR',
    );
    expect(extractRecoveryCodeFromHash('')).toBeNull();
    expect(extractRecoveryCodeFromHash('#')).toBeNull();
    expect(extractRecoveryCodeFromHash('#recover=   ')).toBeNull();
    expect(extractRecoveryCodeFromHash('#other=123')).toBeNull();
  });

  it('builds recovery share URLs using a URL fragment so the code stays client-side', () => {
    expect(
      buildRecoveryShareUrl('https://wishlist.example.com', 'abc123', '7K3M-9P2X-4W8N-6Q5V'),
    ).toBe('https://wishlist.example.com/v/abc123#recover=7K3M-9P2X-4W8N-6Q5V');
  });
});
