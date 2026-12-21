import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ModalDialog } from './ModalDialog';

describe('ModalDialog', () => {
  it('renders the shared modal shell, ARIA attributes, and Oxford rule without a kicker', () => {
    const html = renderToStaticMarkup(
      <ModalDialog
        titleId="test-modal-title"
        title="Confirm action"
        maxWidthClass="max-w-[460px]"
        ruleMarginClass="mb-4"
        closeLabel="Close"
        dismissDisabled={false}
        onClose={() => {}}
      >
        <p>Body</p>
      </ModalDialog>,
    );

    expect(html).toContain('class="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop"');
    expect(html).toContain('class="modal w-full max-w-[460px] p-6 max-h-[90vh] overflow-y-auto"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="test-modal-title"');
    expect(html).toContain('<h2 id="test-modal-title" class="t-display text-[24px]">Confirm action</h2>');
    expect(html).toContain('class="modal-close"');
    expect(html).not.toContain('disabled=""');
    expect(html).toContain('<div class="oxford mt-3 mb-4"></div><p>Body</p>');
  });

  it('renders the optional kicker, wide rule margin, and disabled close button while busy', () => {
    const html = renderToStaticMarkup(
      <ModalDialog
        titleId="guard-title"
        title="Blocked"
        kicker="Warning"
        maxWidthClass="max-w-[520px]"
        ruleMarginClass="mb-5"
        closeLabel="Close"
        dismissDisabled={true}
        onClose={() => {}}
      >
        <div>Actions</div>
      </ModalDialog>,
    );

    expect(html).toContain('class="modal w-full max-w-[520px] p-6 max-h-[90vh] overflow-y-auto"');
    expect(html).toContain(
      '<div class="min-w-0"><p class="t-label t-verm mb-1">Warning</p><h2 id="guard-title" class="t-display text-[24px]">Blocked</h2></div>',
    );
    expect(html).toContain('disabled=""');
    expect(html).toContain('<div class="oxford mt-3 mb-5"></div><div>Actions</div>');
  });
});
