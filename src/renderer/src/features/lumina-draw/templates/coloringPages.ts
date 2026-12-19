import { DEFAULT_INK_LIGHT } from '../constants/defaults';
import { randomSeed, uid } from '../geometry/math';
import type { DrawElement, ElementType, Point } from '../types/draw';
import type { DiagramTemplate } from './starterDiagrams';

/**
 * Kid-friendly Coloring Book line-art templates for Lumina Canvas.
 *
 * Every region (ears, wings, belly, fins, clouds, rainbow bands) is an individual
 * crisp-outlined vector shape with `backgroundColor: 'transparent'` so kids can either:
 * - Tap any part with the Paint Bucket (`B`) for instant crisp color fill, or
 * - Color freely inside with Crayon, Highlighter, or Rainbow Brush (`P`).
 */

function shape(
  type: ElementType,
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Partial<DrawElement> = {}
): DrawElement {
  return {
    id: uid(),
    type,
    x,
    y,
    width,
    height,
    angle: 0,
    seed: randomSeed(),
    strokeColor: DEFAULT_INK_LIGHT,
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 3,
    strokeStyle: 'solid',
    roughness: 0,
    roundness: 'round',
    opacity: 100,
    fontFamily: 'hand',
    fontSize: 18,
    textAlign: 'center',
    updatedAt: Date.now(),
    ...extra,
  };
}

function strokeLine(x: number, y: number, points: Point[], extra: Partial<DrawElement> = {}): DrawElement {
  let maxX = 1;
  let maxY = 1;
  for (const p of points) {
    maxX = Math.max(maxX, Math.abs(p.x));
    maxY = Math.max(maxY, Math.abs(p.y));
  }
  return shape('line', x, y, maxX, maxY, {
    points,
    startArrowhead: 'none',
    endArrowhead: 'none',
    ...extra,
  });
}

function createCuteCat(): DrawElement[] {
  return [
    // Tail (curved line behind body)
    strokeLine(340, 290, [{ x: 0, y: 0 }, { x: 75, y: -55 }], { curvePoint: { x: 68, y: 20 }, strokeWidth: 4 }),
    // Body & Belly
    shape('ellipse', 180, 215, 175, 165, { name: 'Cat Body' }),
    shape('ellipse', 220, 255, 95, 100, { name: 'Cat Belly' }),
    // Ears
    shape('diamond', 182, 76, 62, 76, { name: 'Left Ear', angle: -0.25 }),
    shape('diamond', 290, 76, 62, 76, { name: 'Right Ear', angle: 0.25 }),
    // Head
    shape('ellipse', 185, 105, 165, 138, { name: 'Cat Head', backgroundColor: '#ffffff' }),
    // Cheeks
    shape('ellipse', 202, 182, 26, 18, { name: 'Left Cheek', strokeWidth: 2 }),
    shape('ellipse', 306, 182, 26, 18, { name: 'Right Cheek', strokeWidth: 2 }),
    // Eyes
    shape('ellipse', 226, 150, 20, 24, { name: 'Left Eye', backgroundColor: '#181b20' }),
    shape('ellipse', 288, 150, 20, 24, { name: 'Right Eye', backgroundColor: '#181b20' }),
    // Nose
    shape('diamond', 258, 174, 18, 14, { name: 'Cat Nose' }),
    // Smile & Whiskers
    strokeLine(250, 194, [{ x: 0, y: 0 }, { x: 17, y: 8 }, { x: 34, y: 0 }], { strokeWidth: 2.5 }),
    strokeLine(162, 172, [{ x: 0, y: -4 }, { x: 38, y: 4 }], { strokeWidth: 2 }),
    strokeLine(160, 190, [{ x: 0, y: 4 }, { x: 40, y: 0 }], { strokeWidth: 2 }),
    strokeLine(334, 176, [{ x: 0, y: 0 }, { x: 38, y: -8 }], { strokeWidth: 2 }),
    strokeLine(334, 190, [{ x: 0, y: 0 }, { x: 40, y: 4 }], { strokeWidth: 2 }),
    // Paws
    shape('ellipse', 202, 355, 52, 34, { name: 'Left Paw', backgroundColor: '#ffffff' }),
    shape('ellipse', 280, 355, 52, 34, { name: 'Right Paw', backgroundColor: '#ffffff' }),
  ];
}

function createButterfly(): DrawElement[] {
  return [
    // Upper Wings
    shape('ellipse', 95, 95, 165, 125, { name: 'Top Left Wing', angle: -0.25 }),
    shape('ellipse', 290, 95, 165, 125, { name: 'Top Right Wing', angle: 0.25 }),
    // Lower Wings
    shape('ellipse', 125, 215, 130, 115, { name: 'Bottom Left Wing', angle: 0.22 }),
    shape('ellipse', 295, 215, 130, 115, { name: 'Bottom Right Wing', angle: -0.22 }),
    // Wing Spots
    shape('ellipse', 142, 132, 54, 48, { name: 'Left Wing Spot' }),
    shape('ellipse', 354, 132, 54, 48, { name: 'Right Wing Spot' }),
    shape('ellipse', 165, 248, 42, 42, { name: 'Bottom Left Spot' }),
    shape('ellipse', 343, 248, 42, 42, { name: 'Bottom Right Spot' }),
    // Body & Head
    shape('ellipse', 254, 145, 42, 170, { name: 'Butterfly Body', backgroundColor: '#ffffff' }),
    shape('ellipse', 251, 102, 48, 48, { name: 'Butterfly Head', backgroundColor: '#ffffff' }),
    // Antennae
    strokeLine(262, 104, [{ x: 0, y: 0 }, { x: -32, y: -42 }], { curvePoint: { x: -8, y: -32 }, strokeWidth: 2.5 }),
    strokeLine(288, 104, [{ x: 0, y: 0 }, { x: 32, y: -42 }], { curvePoint: { x: 8, y: -32 }, strokeWidth: 2.5 }),
    shape('ellipse', 222, 54, 14, 14, { name: 'Left Antenna Tip' }),
    shape('ellipse', 314, 54, 14, 14, { name: 'Right Antenna Tip' }),
  ];
}

function createFriendlyDino(): DrawElement[] {
  return [
    // Back Plates
    shape('diamond', 202, 162, 34, 38, { name: 'Plate 1' }),
    shape('diamond', 246, 152, 38, 42, { name: 'Plate 2' }),
    shape('diamond', 296, 166, 34, 38, { name: 'Plate 3' }),
    // Tail
    shape('ellipse', 325, 242, 115, 44, { name: 'Dino Tail', angle: -0.18 }),
    // Legs
    shape('rectangle', 190, 298, 48, 80, { name: 'Front Leg' }),
    shape('rectangle', 292, 298, 48, 80, { name: 'Back Leg' }),
    // Body & Belly
    shape('ellipse', 168, 184, 195, 140, { name: 'Dino Body', backgroundColor: '#ffffff' }),
    shape('ellipse', 205, 232, 118, 76, { name: 'Dino Belly' }),
    // Neck & Head
    shape('rectangle', 132, 116, 56, 108, { name: 'Dino Neck', backgroundColor: '#ffffff' }),
    shape('ellipse', 92, 86, 118, 76, { name: 'Dino Head', backgroundColor: '#ffffff' }),
    // Eye & Smile
    shape('ellipse', 136, 108, 16, 16, { name: 'Dino Eye', backgroundColor: '#181b20' }),
    strokeLine(104, 138, [{ x: 0, y: 0 }, { x: 38, y: 4 }], { curvePoint: { x: 18, y: 12 }, strokeWidth: 2.5 }),
  ];
}

function createSpaceRocket(): DrawElement[] {
  return [
    // Background Stars
    shape('diamond', 110, 112, 28, 28, { name: 'Star 1' }),
    shape('diamond', 415, 140, 32, 32, { name: 'Star 2' }),
    shape('diamond', 124, 310, 22, 22, { name: 'Star 3' }),
    // Flame
    shape('diamond', 238, 324, 74, 96, { name: 'Rocket Flame' }),
    // Fins
    shape('diamond', 165, 248, 66, 98, { name: 'Left Fin', angle: 0.25 }),
    shape('diamond', 319, 248, 66, 98, { name: 'Right Fin', angle: -0.25 }),
    // Rocket Body
    shape('rectangle', 215, 135, 120, 200, { name: 'Rocket Body', backgroundColor: '#ffffff' }),
    // Nose Cone
    shape('diamond', 215, 62, 120, 145, { name: 'Nose Cone', backgroundColor: '#ffffff' }),
    // Stripe & Window
    shape('rectangle', 215, 272, 120, 34, { name: 'Rocket Stripe' }),
    shape('ellipse', 243, 178, 64, 64, { name: 'Window Frame' }),
    shape('ellipse', 255, 190, 40, 40, { name: 'Window Glass' }),
  ];
}

function createHappyWhale(): DrawElement[] {
  return [
    // Water Spout Drops
    shape('ellipse', 218, 72, 26, 36, { name: 'Spout Left', angle: -0.3 }),
    shape('ellipse', 268, 72, 26, 36, { name: 'Spout Right', angle: 0.3 }),
    strokeLine(255, 145, [{ x: 0, y: 0 }, { x: 0, y: -42 }], { strokeWidth: 3 }),
    // Tail Fin
    shape('ellipse', 392, 176, 62, 36, { name: 'Tail Top', angle: -0.5 }),
    shape('ellipse', 396, 222, 62, 36, { name: 'Tail Bottom', angle: 0.5 }),
    // Whale Body & Belly
    shape('ellipse', 126, 142, 285, 165, { name: 'Whale Body', backgroundColor: '#ffffff' }),
    shape('ellipse', 152, 236, 178, 68, { name: 'Whale Belly' }),
    // Side Fin
    shape('ellipse', 228, 258, 72, 34, { name: 'Side Fin', angle: 0.32, backgroundColor: '#ffffff' }),
    // Eye & Smile
    shape('ellipse', 176, 196, 18, 18, { name: 'Whale Eye', backgroundColor: '#181b20' }),
    strokeLine(136, 236, [{ x: 0, y: 0 }, { x: 52, y: -6 }], { curvePoint: { x: 26, y: 14 }, strokeWidth: 3 }),
  ];
}

function createSunAndRainbow(): DrawElement[] {
  return [
    // Rainbow Bands (3 big concentric arches made of rounded rectangles/ellipses)
    shape('ellipse', 110, 120, 360, 260, { name: 'Outer Rainbow Band' }),
    shape('ellipse', 146, 156, 288, 210, { name: 'Middle Rainbow Band' }),
    shape('ellipse', 182, 192, 216, 160, { name: 'Inner Rainbow Band' }),
    shape('ellipse', 218, 228, 144, 110, { name: 'Sky Center', backgroundColor: '#ffffff' }),
    // Fluffy Clouds (covering bottom of rainbow)
    shape('ellipse', 86, 250, 128, 76, { name: 'Left Cloud', backgroundColor: '#ffffff' }),
    shape('ellipse', 366, 250, 128, 76, { name: 'Right Cloud', backgroundColor: '#ffffff' }),
    // Sun & Rays
    shape('ellipse', 432, 68, 78, 78, { name: 'Happy Sun', backgroundColor: '#ffffff' }),
    strokeLine(471, 44, [{ x: 0, y: 0 }, { x: 0, y: 16 }], { strokeWidth: 3 }),
    strokeLine(471, 154, [{ x: 0, y: 0 }, { x: 0, y: 16 }], { strokeWidth: 3 }),
    strokeLine(408, 107, [{ x: 0, y: 0 }, { x: 16, y: 0 }], { strokeWidth: 3 }),
    strokeLine(518, 107, [{ x: 0, y: 0 }, { x: 16, y: 0 }], { strokeWidth: 3 }),
  ];
}

function withGroup(elements: DrawElement[]): DrawElement[] {
  const groupId = uid();
  return elements.map((el) => ({ ...el, groupIds: [groupId] }));
}

export const COLORING_PAGE_TEMPLATES: DiagramTemplate[] = [
  { id: 'color-cat', label: 'Cute Cat', category: 'Coloring', description: 'Tap or color a friendly kitten', createElements: () => withGroup(createCuteCat()) },
  { id: 'color-butterfly', label: 'Butterfly', category: 'Coloring', description: 'Symmetrical wings & spots', createElements: () => withGroup(createButterfly()) },
  { id: 'color-dino', label: 'Friendly Dino', category: 'Coloring', description: 'Happy dinosaur to color in', createElements: () => withGroup(createFriendlyDino()) },
  { id: 'color-rocket', label: 'Space Rocket', category: 'Coloring', description: 'Rocket ship & stars', createElements: () => withGroup(createSpaceRocket()) },
  { id: 'color-whale', label: 'Happy Whale', category: 'Coloring', description: 'Ocean whale with water spout', createElements: () => withGroup(createHappyWhale()) },
  { id: 'color-rainbow', label: 'Sun & Rainbow', category: 'Coloring', description: 'Rainbow arches, clouds & sun', createElements: () => withGroup(createSunAndRainbow()) },
];

function createSticker(emoji: string, name: string): DrawElement[] {
  return [
    shape('rectangle', 220, 180, 64, 64, {
      name,
      text: emoji,
      fontSize: 42,
      fontFamily: 'sans',
      textAlign: 'center',
      strokeColor: 'transparent',
      backgroundColor: 'transparent',
      strokeWidth: 0,
    }),
  ];
}

function createSpeechBubbleSticker(): DrawElement[] {
  return withGroup([
    shape('ellipse', 180, 150, 180, 104, {
      name: 'Speech Bubble',
      backgroundColor: '#ffffff',
      strokeWidth: 2.5,
      text: 'Hi!',
      fontSize: 22,
    }),
    shape('diamond', 210, 236, 26, 26, {
      name: 'Bubble Tail',
      backgroundColor: '#ffffff',
      strokeWidth: 2.5,
    }),
  ]);
}

export const COLORING_STICKERS: DiagramTemplate[] = [
  { id: 'sticker-star', label: '⭐', category: 'Stickers', description: 'Star sticker', createElements: () => createSticker('⭐', 'Star Sticker') },
  { id: 'sticker-heart', label: '❤️', category: 'Stickers', description: 'Heart sticker', createElements: () => createSticker('❤️', 'Heart Sticker') },
  { id: 'sticker-cloud', label: '☁️', category: 'Stickers', description: 'Cloud sticker', createElements: () => createSticker('☁️', 'Cloud Sticker') },
  { id: 'sticker-crown', label: '👑', category: 'Stickers', description: 'Crown sticker', createElements: () => createSticker('👑', 'Crown Sticker') },
  { id: 'sticker-flower', label: '🌸', category: 'Stickers', description: 'Flower sticker', createElements: () => createSticker('🌸', 'Flower Sticker') },
  { id: 'sticker-bolt', label: '⚡', category: 'Stickers', description: 'Lightning sticker', createElements: () => createSticker('⚡', 'Lightning Sticker') },
  { id: 'sticker-trophy', label: '🏆', category: 'Stickers', description: 'Trophy sticker', createElements: () => createSticker('🏆', 'Trophy Sticker') },
  { id: 'sticker-bubble', label: '💬', category: 'Stickers', description: 'Speech bubble', createElements: createSpeechBubbleSticker },
];
