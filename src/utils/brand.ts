// Logo and colours for the popups shown on web pages.
export const BRAND_GRADIENT = 'linear-gradient(135deg, #2563eb, #1d4ed8)';

// onBlue puts the logo on a white tile so it shows up on blue backgrounds.
// The large icon is scaled down so it stays sharp on high resolution screens.
export function logoImg(size: number, onBlue = false): string {
  const src = chrome.runtime.getURL('icons/icon128.png');
  const inner = onBlue ? size - 2 : size;
  const img = `<img src="${src}" alt="" width="${inner}" height="${inner}" style="display:block;margin:0;padding:0;width:${inner}px;height:${inner}px;max-width:none;" />`;
  const tile = onBlue ? 'background:#fff;border-radius:5px;' : '';
  return `<span style="display:flex;align-items:center;justify-content:center;flex-shrink:0;width:${size}px;height:${size}px;${tile}">${img}</span>`;
}
