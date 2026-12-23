import type { DiagramTemplate } from '../starterDiagrams';
import { frame, shape, sticky } from './builders';

export const slideDeckTemplate: DiagramTemplate = {
  id: 'slide-deck',
  label: '3-Slide Deck',
  category: 'Presentation',
  description: 'Three ordered Section Frames ready for Presentation Mode',
  createElements: () => [
    frame(40, 40, 420, 260, 'Slide 1 — Title', '#dbeafe', '#2563eb'),
    frame(496, 40, 420, 260, 'Slide 2 — Key Insights', '#ede9fe', '#6d28d9'),
    frame(952, 40, 420, 260, 'Slide 3 — Next Steps', '#dcfce7', '#16a34a'),
    shape('rectangle', 96, 128, 308, 92, 'Project Overview\nSubtitle or tagline', '#eff6ff', '#2563eb'),
    sticky(524, 96, 174, 172, '1. Problem\n\n2. Opportunity\n\n3. Why now', '#ddd6fe'),
    sticky(714, 96, 174, 172, '• Key metric\n\n• User feedback\n\n• Target outcome', '#fef08a'),
    shape('rectangle', 1008, 128, 308, 92, 'Action Plan\nOwner · Timeline', '#f0fdf4', '#16a34a'),
  ],
};
