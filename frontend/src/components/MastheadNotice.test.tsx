import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MastheadNotice } from './MastheadNotice';

describe('MastheadNotice', () => {
  it('renders the 560px masthead notice structure without an action slot', () => {
    const html = renderToStaticMarkup(
      <MastheadNotice
        date={new Date('2026-12-20T12:00:00Z')}
        locale="en"
        mode="light"
        heading="List not found"
        body="Check the link."
        onToggleLocale={() => {}}
        onToggleMode={() => {}}
      />,
    );

    expect(html).toContain('<main class="px-4 py-20 flex justify-center">');
    expect(html).toContain('<div class="w-full max-w-[560px] text-center">');
    expect(html).toContain('<h1 class="t-display-900 masthead-title">List not found</h1>');
    expect(html).toContain('<p class="italic text-[17px] pt-5 mx-auto max-w-[52ch]">Check the link.</p>');
    expect(html).toContain('<div class="oxford"></div>');
    expect(html).not.toContain('Retry');
  });

  it('renders optional children between the body paragraph and footer', () => {
    const html = renderToStaticMarkup(
      <MastheadNotice
        date={new Date('2026-12-20T12:00:00Z')}
        locale="en"
        mode="dark"
        heading="Could not load"
        body="Try again."
        onToggleLocale={() => {}}
        onToggleMode={() => {}}
      >
        <div className="mt-6">
          <button type="button" className="btn btn-primary">
            Retry
          </button>
        </div>
      </MastheadNotice>,
    );

    const bodyClose = html.indexOf('</p>');
    const retryPos = html.indexOf('<div class="mt-6">');
    const footerPos = html.indexOf('<footer');
    expect(bodyClose).toBeGreaterThan(-1);
    expect(retryPos).toBeGreaterThan(bodyClose);
    expect(footerPos).toBeGreaterThan(retryPos);
  });
});
