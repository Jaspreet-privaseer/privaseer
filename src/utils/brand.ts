// Logo and colours for the popups shown on web pages.
export const BRAND_GRADIENT = 'linear-gradient(135deg, #2563eb, #1d4ed8)';

export function logoImg(size: number): string {
  const src = chrome.runtime.getURL('icons/icon48.png');
  return `<img src="${src}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px;object-fit:contain;flex-shrink:0;" />`;
}
