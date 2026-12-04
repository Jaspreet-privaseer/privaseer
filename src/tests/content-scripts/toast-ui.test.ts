// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { showToast, dismissToast } from '@/content-scripts/toast-ui';
import type { ToastData } from '@/content-scripts/toast-ui';

const data = {
  collectorName: 'example-tracker.com',
  dataType: 'email',
  riskLevel: 'high',
  alternatives: [],
  showBurnerEmail: false,
} as unknown as ToastData;

describe('toast-ui', () => {
  afterEach(() => {
    dismissToast();
    document.body.innerHTML = '';
  });

  it('does not inject inline event handlers that strict page CSPs block', () => {
    showToast(data);
    const toast = document.querySelector('[role="alert"]') as HTMLElement;
    expect(toast).not.toBeNull();
    expect(toast.querySelector('[onerror]')).toBeNull();
    expect(toast.innerHTML).not.toMatch(/\son[a-z]+\s*=/i);
  });

  it('hides the favicon if it fails to load', () => {
    showToast(data);
    const img = document.querySelector('.pv-collector-favicon') as HTMLImageElement;
    img.dispatchEvent(new Event('error'));
    expect(img.style.display).toBe('none');
  });
});
