import type { ToolId } from '../types/draw';
import { getShapeVariantPaths, isShapeVariant } from '../geometry/shapeVariants';

/** Large previews keep the silhouette and connector direction visible in the picker. */
export function DrawToolPreview({ tool }: { tool: ToolId }) {
  const outline = { stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const shape = { ...outline, fill: 'var(--text-accent)', fillOpacity: 0.15 };
  const variant = isShapeVariant(tool) ? getShapeVariantPaths(tool, { x: 17, y: 7, width: 62, height: 38 }) : null;
  return (
    <svg viewBox="0 0 96 52" className="h-12 w-full" aria-hidden="true">
      {variant && <g><path d={variant.outline} {...shape} />{variant.details.map((d, i) =>
        <path key={i} d={d} {...outline} fill="none" strokeWidth="1.2" opacity="0.65" />
      )}</g>}
      {(tool === 'sketchLine' || tool === 'sketchArrow') && <g {...outline} fill="none">
        <path d="M16 39 Q45 30 79 13" />
        <path d="M18 40 Q48 30 75 15" opacity="0.45" strokeWidth="1.1" />
        {tool === 'sketchArrow' && <path d="M64 13 79 13 71 26" />}
      </g>}
      {tool === 'rectangle' && <rect x="17" y="10" width="62" height="32" rx="4" {...shape} />}
      {tool === 'diamond' && <path d="M48 5 78 26 48 47 18 26Z" {...shape} />}
      {tool === 'ellipse' && <ellipse cx="48" cy="26" rx="30" ry="17" {...shape} />}
      {tool === 'line' && <path d="M17 39 79 13" {...outline} fill="none" />}
      {tool === 'arrow' && <path d="M17 39 77 14 M64 13 79 13 71 26" {...outline} fill="none" />}
      {tool === 'frame' && <g {...outline} fill="none"><rect x="13" y="12" width="70" height="32" strokeDasharray="4 3" /><path d="M17 7h25" strokeWidth="2" /></g>}
      {tool === 'sticky' && <g {...shape}><path d="M25 7h45v29L57 46H25Z" /><path d="M57 46V35h13" fill="none" /><path d="M33 19h28M33 26h20" fill="none" strokeWidth="1.5" /></g>}
      {tool === 'card' && <g {...shape}><rect x="16" y="8" width="64" height="36" rx="5" /><path d="M24 19h28M24 27h48M24 34h35" fill="none" strokeWidth="1.5" /></g>}
      {tool === 'table' && <g {...shape}><rect x="13" y="8" width="70" height="36" /><path d="M13 20h70M13 32h70M36 8v36M60 8v36" fill="none" strokeWidth="1" /></g>}
      {tool === 'laser' && <g {...outline} fill="none"><path d="M16 39 64 18" strokeDasharray="3 4" /><circle cx="72" cy="14" r="5" fill="#ef4444" stroke="#ef4444" /></g>}
    </svg>
  );
}
