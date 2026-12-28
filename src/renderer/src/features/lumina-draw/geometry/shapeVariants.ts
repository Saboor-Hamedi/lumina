import type { Bounds, ShapeVariant, SketchConnectorTool } from '../types/draw';

const variants = new Set<string>(['paper', 'document', 'parchment', 'notebook', 'paperStack', 'speech', 'cloud', 'parallelogram', 'trapezoid', 'triangle', 'hexagon', 'cylinder', 'rounded', 'sketchBox', 'sketchOval']);
export function isSketchConnector(value: unknown): value is SketchConnectorTool {
  return value === 'sketchLine' || value === 'sketchArrow';
}

export function getVariantPolygon(variant?: ShapeVariant): number[][] | null {
  if (variant === 'triangle') return [[0.5, 0], [1, 1], [0, 1]];
  if (variant === 'parallelogram') return [[0.22, 0], [1, 0], [0.78, 1], [0, 1]];
  if (variant === 'trapezoid') return [[0.22, 0], [0.78, 0], [1, 1], [0, 1]];
  if (variant === 'hexagon') return [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]];
  if (variant === 'document') return [[0, 0], [0.78, 0], [1, 0.22], [1, 1], [0, 1]];
  return null;
}
export function isShapeVariant(value: unknown): value is ShapeVariant {
  return typeof value === 'string' && variants.has(value);
}

/** Shared paths for the canvas, previews and SVG export. */
export function getShapeVariantPaths(variant: ShapeVariant, box: Bounds): { outline: string; details: string[] } {
  const p = (x: number, y: number) => `${box.x + x * box.width} ${box.y + y * box.height}`;
  const line = (x: number, y: number, a: number, b: number) => `M${p(x, y)} L${p(a, b)}`;
  switch (variant) {
    case 'sketchBox':
      return { outline: `M${p(.01, .02)} Q${p(.49, -.02)} ${p(.99, .01)} Q${p(1.02, .52)} ${p(.98, .99)} Q${p(.48, 1.02)} ${p(.01, .98)} Q${p(-.01, .48)} ${p(.01, .02)} Z`,
        details: [`M${p(.04, .04)} Q${p(.49, .01)} ${p(.96, .03)}`] };
    case 'sketchOval':
      return { outline: `M${p(.5, .01)} C${p(.8, -.02)} ${p(1.02, .23)} ${p(.99, .52)} C${p(1.01, .82)} ${p(.76, 1.02)} ${p(.48, .99)} C${p(.19, 1.01)} ${p(-.02, .75)} ${p(.01, .48)} C${p(0, .19)} ${p(.23, -.01)} ${p(.5, .01)} Z`,
        details: [`M${p(.27, .07)} Q${p(.4, .01)} ${p(.56, .03)}`] };
    case 'paper':
      return { outline: `M${p(0, 0)} L${p(1, 0)} L${p(1, 1)} L${p(0, 1)} Z`,
        details: [line(.17, 0, .17, 1), ...[.22, .36, .5, .64, .78].map((y) => line(.23, y, .91, y))] };
    case 'notebook':
      return { outline: `M${p(0, 0)} L${p(1, 0)} L${p(1, 1)} L${p(0, 1)} Z`,
        details: [line(.18, 0, .18, 1), ...[.22, .38, .54, .7, .86].map((y) => line(.24, y, .94, y)),
          ...[.18, .5, .82].map((y) => `M${p(.06, y)} Q${p(-.03, y - .06)} ${p(.06, y - .09)} L${p(.12, y - .09)}`)] };
    case 'paperStack':
      return { outline: `M${p(0, 0)} L${p(.88, 0)} L${p(.88, .09)} L${p(.94, .09)} L${p(.94, .17)} L${p(1, .17)} L${p(1, 1)} L${p(.12, 1)} L${p(.12, .92)} L${p(0, .92)} Z`,
        details: [`M${p(.88, .09)} L${p(.88, .83)} L${p(0, .83)}`, `M${p(.94, .17)} L${p(.94, .91)} L${p(.12, .91)}`] };
    case 'speech':
      return { outline: `M${p(.12, 0)} L${p(.88, 0)} Q${p(1, 0)} ${p(1, .15)} L${p(1, .66)} Q${p(1, .8)} ${p(.88, .8)} L${p(.48, .8)} L${p(.25, 1)} L${p(.29, .8)} L${p(.12, .8)} Q${p(0, .8)} ${p(0, .66)} L${p(0, .15)} Q${p(0, 0)} ${p(.12, 0)} Z`, details: [] };
    case 'cloud':
      return { outline: `M${p(.2, .82)} C${p(-.03, .85)} ${p(-.05, .42)} ${p(.15, .37)} C${p(.12, .12)} ${p(.34, .04)} ${p(.45, .2)} C${p(.56, -.08)} ${p(.81, .02)} ${p(.83, .23)} C${p(1.08, .23)} ${p(1.08, .64)} ${p(.9, .7)} C${p(.85, .98)} ${p(.62, 1.02)} ${p(.51, .85)} C${p(.38, 1.04)} ${p(.23, .99)} ${p(.2, .82)} Z`, details: [] };
    case 'parallelogram':
      return { outline: `M${p(.22, 0)} L${p(1, 0)} L${p(.78, 1)} L${p(0, 1)} Z`, details: [] };
    case 'trapezoid':
      return { outline: `M${p(.22, 0)} L${p(.78, 0)} L${p(1, 1)} L${p(0, 1)} Z`, details: [] };
    case 'document':
      return { outline: `M${p(0, 0)} L${p(.78, 0)} L${p(1, .22)} L${p(1, 1)} L${p(0, 1)} Z`,
        details: [`M${p(.78, 0)} L${p(.78, .22)} L${p(1, .22)}`] };
    case 'parchment':
      return { outline: `M${p(.12, .08)} Q${p(.5, -.04)} ${p(.9, .08)} Q${p(.99, .1)} ${p(.94, .24)} L${p(.88, .83)} Q${p(.48, 1.04)} ${p(.08, .9)} Q${p(.01, .85)} ${p(.08, .75)} Z`,
        details: [`M${p(.12, .08)} Q${p(.02, .1)} ${p(.08, .22)} L${p(.2, .22)}`, `M${p(.08, .75)} Q${p(.21, .72)} ${p(.2, .88)} Q${p(.17, .98)} ${p(.08, .9)}`] };
    case 'triangle':
      return { outline: `M${p(.5, 0)} L${p(1, 1)} L${p(0, 1)} Z`, details: [] };
    case 'hexagon':
      return { outline: `M${p(.25, 0)} L${p(.75, 0)} L${p(1, .5)} L${p(.75, 1)} L${p(.25, 1)} L${p(0, .5)} Z`, details: [] };
    case 'cylinder':
      return { outline: `M${p(0, .17)} C${p(0, -.05)} ${p(1, -.05)} ${p(1, .17)} L${p(1, .83)} C${p(1, 1.06)} ${p(0, 1.06)} ${p(0, .83)} Z`,
        details: [`M${p(0, .17)} C${p(0, .39)} ${p(1, .39)} ${p(1, .17)}`] };
    case 'rounded': {
      const r = Math.min(14, box.width / 5, box.height / 5);
      const { x, y, width: w, height: h } = box;
      return { outline: `M${x + r} ${y} H${x + w - r} Q${x + w} ${y} ${x + w} ${y + r} V${y + h - r} Q${x + w} ${y + h} ${x + w - r} ${y + h} H${x + r} Q${x} ${y + h} ${x} ${y + h - r} V${y + r} Q${x} ${y} ${x + r} ${y} Z`, details: [] };
    }
  }
}
