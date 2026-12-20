import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RecoveryModal } from './RecoveryModal';

describe('RecoveryModal', () => {
  it('renders the double Oxford rule directly beneath the title row and before the tabs', () => {
    const html = renderToStaticMarkup(
      <RecoveryModal
        locale="en"
        initialTab="enter"
        hasVisitorSession={false}
        sessionCode={null}
        onClose={() => {}}
        onRedeem={async () => null}
        onRotate={async () => null}
        onCopyCode={() => {}}
        onCopyLink={() => {}}
      />,
    );

    const headingCloseIndex = html.indexOf('</h2>');
    const oxfordIndex = html.indexOf('<div class="oxford mt-3 mb-4"></div>');
    const tablistIndex = html.indexOf('role="tablist"');

    expect(headingCloseIndex).toBeGreaterThan(-1);
    expect(oxfordIndex).toBeGreaterThan(headingCloseIndex);
    expect(tablistIndex).toBeGreaterThan(oxfordIndex);
    expect(html).toContain('</div><div class="oxford mt-3 mb-4"></div><div class="tabs tabs-sm mb-5" role="tablist">');
  });
});
