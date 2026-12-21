import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deleteAdminItem,
  fetchAdminItems,
  fetchAdminSession,
  fetchAdminViewPreview,
  fetchPublicView,
  uploadAdminItemImage,
} from './api';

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

  it('omits the currency query parameter when currency is null', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await fetchPublicView('abc123', null);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/public/views/abc123', {
      method: 'GET',
      credentials: 'same-origin',
    });
  });
});

describe('admin API helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubOkJson() {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('forwards the required AbortSignal in fetchAdminSession', async () => {
    const fetchMock = stubOkJson();
    const controller = new AbortController();

    await fetchAdminSession(controller.signal);

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/session', {
      method: 'GET',
      credentials: 'same-origin',
      signal: controller.signal,
    });
  });

  it('encodes explicit params and optional signal in fetchAdminItems', async () => {
    const fetchMock = stubOkJson();
    const controller = new AbortController();

    await fetchAdminItems({ includeArchived: true, tag: ' books ', search: ' lamp ' }, controller.signal);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/admin/items?includeArchived=true&tag=books&search=lamp',
      {
        method: 'GET',
        credentials: 'same-origin',
        signal: controller.signal,
      },
    );

    await fetchAdminItems({ includeArchived: false });
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/admin/items?includeArchived=false', {
      method: 'GET',
      credentials: 'same-origin',
      signal: undefined,
    });
  });

  it('includes ?force=true only when force is true in deleteAdminItem', async () => {
    const fetchMock = stubOkJson();

    await deleteAdminItem('item 1', false);
    await deleteAdminItem('item 1', true);

    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/admin/items/item%201', {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/admin/items/item%201?force=true', {
      method: 'DELETE',
      credentials: 'same-origin',
    });
  });

  it('appends the uploaded blob with an explicit filename in uploadAdminItemImage', async () => {
    const fetchMock = stubOkJson();
    const blob = new Blob(['img'], { type: 'image/png' });

    await uploadAdminItemImage('item 1', blob, 'photo.png');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/admin/items/item%201/image');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    const body = init?.body as FormData;
    const uploaded = body.get('file') as File;
    expect(uploaded.name).toBe('photo.png');
  });

  it('forwards explicit currency and AbortSignal in fetchAdminViewPreview', async () => {
    const fetchMock = stubOkJson();
    const controller = new AbortController();

    await fetchAdminViewPreview('view 1', 'EUR', controller.signal);
    await fetchAdminViewPreview('view 1', null, controller.signal);

    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/admin/views/view%201/preview?currency=EUR', {
      method: 'GET',
      credentials: 'same-origin',
      signal: controller.signal,
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/admin/views/view%201/preview', {
      method: 'GET',
      credentials: 'same-origin',
      signal: controller.signal,
    });
  });
});
