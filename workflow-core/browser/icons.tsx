// The icons the viewer draws, as the host draws them: Lucide shapes by name. Used when the viewer runs on its own in a browser.
import { createElement } from 'react';

const glyphs: Record<string, string> = {
  CircleDot: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>',
  OctagonPause: '<path d="M8.3 2.5h7.4l5.8 5.8v7.4l-5.8 5.8H8.3l-5.8-5.8V8.3z"/><path d="M10 9v6M14 9v6"/>',
  ExternalLink: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  Hourglass: '<path d="M6 2h12M6 22h12"/><path d="M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22"/><path d="M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4a2 2 0 0 0 .6-1.4V2"/>',
  RotateCcw: '<path d="M3 12a9 9 0 1 0 9-9 9.7 9.7 0 0 0-6.7 2.7L3 8"/><path d="M3 3v5h5"/>',
  Diamond: '<path d="M7 5h10l5 7-5 7H7l-5-7z"/>',
  Info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  TriangleAlert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  Plus: '<path d="M12 5v14M5 12h14"/>', X: '<path d="M18 6 6 18M6 6l12 12"/>', ChevronDown: '<path d="m6 9 6 6 6-6"/>', Check: '<path d="M20 6 9 17l-5-5"/>',
  CirclePlay: '<circle cx="12" cy="12" r="9"/><path d="m10 8.5 5.5 3.5-5.5 3.5z"/>',
  Flag: '<path d="M4 22V4s1-1 4-1 5 2 8 2 4-1 4-1v11s-1 1-4 1-5-2-8-2-4 1-4 1"/>',
  Eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  Layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
  BookOpen: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  ArrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  File: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  RefreshCw: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
  Puzzle: '<path d="M4 9h4.5a2.5 2.5 0 1 1 5 0H20v11H4z"/>',
};

export function Icon({ name, size = 16, color = 'currentColor' }: { name: string; size?: number; color?: string }) {
  return createElement('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: color, strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
    'aria-hidden': true, 'data-icon': name, style: { flex: 'none', color }, dangerouslySetInnerHTML: { __html: glyphs[name] || '' } });
}
