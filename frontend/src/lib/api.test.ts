import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchPublicView } from './api';

describe('fetchPublicView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requests the encoded public view URL without an unused AbortSignal', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({
          view: {
            slug: 'test slug',
            name: 'Birthday',
            description: '',
            filterCurrency: null,
            maxPrice: null,
            minPrice: null,
          },
          items: [],
          displayCurrency: 'EUR',
          fxUpdatedAt: null,
          hasVisitorSession: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    await fetchPublicView('test slug', 'EUR');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/public/views/test%20slug?currency=EUR');
    expect(init).toEqual({
      method: 'GET',
      credentials: 'same-origin',
    });
    expect('signal' in (init ?? {})).toBe(false);
  });

  it('omits the currency query parameter when currency is null or undefined', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await fetchPublicView('abc123', null);
    await fetchPublicView('abc123');

    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/public/views/abc123', {
      method: 'GET',
      credentials: 'same-origin',
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/public/views/abc123', {
      method: 'GET',
      credentials: 'same-origin',
    });
  });
});
