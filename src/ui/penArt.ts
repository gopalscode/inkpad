import type { ToolId } from '../tools/state';

/**
 * The pen tray: each tool drawn as the object it is, tip up, the tip in the current ink.
 * viewBox 0 0 28 64; the bottom is clipped by the toolbar so pens read as sitting in a tray.
 */
const ART: Record<ToolId, string> = {
  ballpoint: `
    <path class="body" d="M9 24 h10 v40 h-10 z"/>
    <rect class="lit" x="10.2" y="24" width="1.6" height="40"/>
    <rect class="shade" x="16.4" y="24" width="2.6" height="40"/>
    <path class="metal" d="M9 24 L12.6 9 h2.8 L19 24 z"/>
    <path class="hi" d="M11.4 22 L13.4 11 h0.8 L12.6 22 z"/>
    <rect class="band" x="9" y="30" width="10" height="2.5"/>
    <path class="ink" d="M12.6 9 h2.8 L14.8 5.6 a0.8 0.8 0 0 0 -1.6 0 z"/>`,
  fountain: `
    <path class="body" d="M8 30 h12 v34 h-12 z"/>
    <rect class="lit" x="9.2" y="30" width="1.8" height="34"/>
    <rect class="shade" x="17" y="30" width="3" height="34"/>
    <rect class="band" x="8" y="34" width="12" height="2.5"/>
    <path class="metal" d="M8.5 30 L8.5 22 C8.5 16 12 9 14 4 C16 9 19.5 16 19.5 22 L19.5 30 z"/>
    <path class="hi" d="M11 27 L11 21 C11 17 12.6 12 14 8.5 L13.2 21 z"/>
    <path class="slit" d="M14 7.5 V20"/>
    <circle class="slit-dot" cx="14" cy="21.5" r="1.3"/>
    <path class="ink" d="M14 4 C14.7 5.8 15.3 7.2 15.6 8.4 L12.4 8.4 C12.7 7.2 13.3 5.8 14 4 z"/>`,
  brush: `
    <path class="body" d="M10.5 34 h7 l1 30 h-9 z"/>
    <path class="shade" d="M15.4 34 h2.1 l1 30 h-2.4 z"/>
    <path class="metal" d="M9 22 h10 v12 h-10 z"/>
    <path class="hi" d="M10.4 23 h1.6 v10 h-1.6 z"/>
    <path class="ink" d="M9.2 22 C8.4 16 11 9 14 3 C17 9 19.6 16 18.8 22 z"/>`,
  mono: `
    <path class="body" d="M9 22 h10 v42 h-10 z"/>
    <rect class="lit" x="10.2" y="22" width="1.6" height="42"/>
    <rect class="shade" x="16.4" y="22" width="2.6" height="42"/>
    <path class="metal" d="M10.5 22 L12.3 14 h3.4 L17.5 22 z"/>
    <rect class="band" x="9" y="28" width="10" height="2.5"/>
    <rect class="ink" x="13" y="6" width="2" height="8.4" rx="0.6"/>`,
  highlighter: `
    <path class="body" d="M7 26 h14 v38 h-14 z"/>
    <rect class="lit" x="8.2" y="26" width="2" height="38"/>
    <rect class="shade" x="18" y="26" width="3" height="38"/>
    <rect class="ink cap-band" x="7" y="31" width="14" height="3"/>
    <path class="metal" d="M8.5 26 L10 17 h8 L19.5 26 z"/>
    <path class="hi" d="M10.4 24.5 L11.4 18.5 h1.2 L11.8 24.5 z"/>
    <path class="ink" d="M10 17 L10 10.5 L18 7 L18 17 z"/>`,
  eraser: `
    <path class="body" d="M8 30 h12 v34 h-12 z"/>
    <rect class="lit" x="9.2" y="30" width="1.8" height="34"/>
    <rect class="shade" x="17" y="30" width="3" height="34"/>
    <path class="sleeve" d="M7.5 22 h13 v12 h-13 z"/>
    <path class="rubber" d="M8.5 22 V10 a3.5 3.5 0 0 1 3.5 -3.5 h4 a3.5 3.5 0 0 1 3.5 3.5 V22 z"/>
    <path class="rubber-hi" d="M10.2 20.5 V10.5 a2 2 0 0 1 2 -2 h0.8 V20.5 z"/>`,
  lasso: `
    <path class="body" d="M11 30 h6 v34 h-6 z"/>
    <rect class="shade" x="15.4" y="30" width="1.6" height="34"/>
    <path class="metal" d="M10 26 h8 v4 h-8 z"/>
    <path class="loop" d="M14 26 C 6 24 3 16 7 10 C 11 4 20 4 23 10 C 25.5 15 21 21 15.5 22"/>`,
  laser: `
    <path class="body" d="M10.5 22 h7 v42 h-7 z"/>
    <rect class="lit" x="11.4" y="22" width="1.2" height="42"/>
    <rect class="shade" x="15.8" y="22" width="1.7" height="42"/>
    <rect class="band" x="10.5" y="36" width="7" height="2"/>
    <path class="metal" d="M11 22 L12.8 13 h2.4 L17 22 z"/>
    <circle class="laser-glow" cx="14" cy="10" r="5"/>
    <circle class="laser-tip" cx="14" cy="10.5" r="2.2"/>`,
};

export function penArt(pen: ToolId): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 28 64');
  svg.setAttribute('width', '32');
  svg.setAttribute('height', '73');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('pen-art', `pen-${pen}`);
  // static, trusted markup authored above
  svg.innerHTML = ART[pen];
  return svg;
}
