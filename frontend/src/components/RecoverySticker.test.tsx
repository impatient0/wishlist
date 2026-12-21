import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RecoverySticker } from './RecoverySticker';

describe('RecoverySticker', () => {
  it('renders a non-blocking top-pinned perforated slip with Russian copy and inline SVG icons', () => {
    const html = renderToStaticMarkup(
      <RecoverySticker
        locale="ru"
        code="H7KP-4M9W-2Q8X-N5VR"
        onCopyCode={() => {}}
        onCopyLink={() => {}}
        onDismiss={() => {}}
      />,
    );

    expect(html).toContain('class="recovery-slip-anchor"');
    expect(html).not.toContain('backdrop');
    expect(html).not.toContain('aria-modal');
    expect(html).toContain('Код для другого браузера');
    expect(html).toContain('H7KP-4M9W-2Q8X-N5VR');
    expect(html).toContain('aria-label="Скопировать код"');
    expect(html).toContain('class="recovery-icon-copy"');
    expect(html).toContain('aria-label="Скопировать ссылку"');
    expect(html).toContain('>Ссылка</button>');
    expect(html).toContain('aria-label="Оторвать"');
    expect(html).toContain('class="recovery-icon-scissors"');
    expect(html).toContain('class="perf"');
  });

  it('renders localized English labels', () => {
    const html = renderToStaticMarkup(
      <RecoverySticker
        locale="en"
        code="H7KP-4M9W-2Q8X-N5VR"
        onCopyCode={() => {}}
        onCopyLink={() => {}}
        onDismiss={() => {}}
      />,
    );

    expect(html).toContain('Code for another browser');
    expect(html).toContain('aria-label="Copy code"');
    expect(html).toContain('aria-label="Copy link"');
    expect(html).toContain('>Link</button>');
    expect(html).toContain('aria-label="Tear off"');
  });
});
