// Logo and colours for the popups shown on web pages.
export const BRAND_GRADIENT = 'linear-gradient(135deg, #2563eb, #1d4ed8)';

// onBlue puts the logo on a white tile so it shows up on blue backgrounds.
export function logoImg(size: number, onBlue = false): string {
  const src = chrome.runtime.getURL('icons/icon48.png');
  const tile = onBlue ? 'background:#fff;border-radius:5px;padding:2px;' : '';
  return `<img src="${src}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px;object-fit:contain;flex-shrink:0;box-sizing:border-box;${tile}" />`;
}
