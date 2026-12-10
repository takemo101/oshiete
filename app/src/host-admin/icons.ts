// 小さな線のアイコン（24px・`currentColor`）。形は、固定の座標だけ（データから作らない）。`createElementNS` で組み立てる（`innerHTML` は使わない）。
const NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  open: ['M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0', 'm8.5 12.2 2.4 2.4 4.6-5'],
  closed: ['M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0', 'M10 9.5v5', 'M14 9.5v5'],
  hidden: [
    'M4 4l16 16',
    'M10.6 6.2A9.7 9.7 0 0 1 12 6c4.8 0 8 3.800 9 6a11.500 11.500 0 0 1-2.500 3.300',
    'M6.600 7.600A11.700 11.700 0 0 0 3 12c1 2.200 4.200 6 9 6a9.400 9.400 0 0 0 3.600-.7',
    'M9.900 9.900a3 3 0 0 0 4.200 4.200',
  ],
  expired: ['M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0', 'M12 8v4.200l2.800 1.600'],
  lock: ['M6.500 11h11v8.500h-11z', 'M8.800 11V8.200a3.200 3.200 0 0 1 6.400 0V11'],
  copy: ['M9 9h10.500v11H9z', 'M5 15.500V4h10.500'],
  more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
  back: ['M19 12H5', 'm11 6-6 6 6 6'],
  chevron: ['m9 6 6 6-6 6'],
  plus: ['M12 5v14', 'M5 12h14'],
  x: ['m6.500 6.500 11 11', 'm17.500 6.500-11 11'],
  dash: ['M7 12h10'],
  check: ['m5 12.500 4.500 4.500L19 7.500'],
  file: ['M7 3h7l4 4v14H7z', 'M14 3v4h4'],
  download: ['M12 4v11', 'm7.500 11 4.500 4.500 4.500-4.500', 'M5 20h14'],
  upload: ['M12 15V4', 'm7.500 8.500 4.500-4.500 4.500 4.500', 'M5 20h14'],
  trash: ['M5 7h14', 'M10 7V4h4v3', 'm7 7 1 13h8l1-13'],
  alert: ['M12 4 3 19.500h18z', 'M12 10v4.500', 'M12 17.500h.01'],
  // 外観：自動（画面）・ライト（太陽）・ダーク（月）
  auto: ['M4 5h16v11H4z', 'M9 20h6', 'M12 16v4'],
  sun: [
    'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    'M12 3v2',
    'M12 19v2',
    'M3 12h2',
    'M19 12h2',
    'm5.600 5.600 1.400 1.400',
    'm17 17 1.400 1.400',
    'm5.600 18.400 1.400-1.400',
    'm17 7 1.400-1.400',
  ],
  moon: ['M20 14.500A8 8 0 0 1 9.500 4 8 8 0 1 0 20 14.500'],
  mail: ['M4 6.500h16v11H4z', 'm4.500 7 7.500 6 7.500-6'],
  refresh: ['M20 11a8 8 0 0 0-14.500-3.500L4 9', 'M4 4v5h5', 'M4 13a8 8 0 0 0 14.500 3.500L20 15', 'M20 20v-5h-5'],
  edit: ['M4 20h4L19 9l-4-4L4 16z', 'm13.500 6.500 4 4'],
  ban: ['M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0', 'm6.500 6.500 11 11'],
  people: [
    'M16.500 20v-1.500a3.500 3.500 0 0 0-3.500-3.500H8a3.500 3.500 0 0 0-3.500 3.500V20',
    'M10.500 11.500a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
  ],
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, size = 18): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', name === 'more' ? '3' : '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'ic');
  for (const d of PATHS[name]) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}
