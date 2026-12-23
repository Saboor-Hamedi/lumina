import type { DiagramTemplate } from '../starterDiagrams';
import { arrow, frame, shape, sticky } from './builders';

export const userJourneyTemplate: DiagramTemplate = {
  id: 'user-journey',
  label: 'User Journey Map',
  category: 'Product',
  description: 'Discover → Onboard → Activate → Retain stages',
  createElements: () => {
    const f = frame(30, 30, 790, 260, 'User Journey Flow', '#f1f5f9', '#64748b');
    const s1 = shape('rectangle', 58, 96, 152, 62, 'Discover', '#dbeafe', '#2563eb');
    const s2 = shape('rectangle', 252, 96, 152, 62, 'Onboard', '#ede9fe', '#6d28d9');
    const s3 = shape('rectangle', 446, 96, 152, 62, 'Activate', '#fef3c7', '#d97706');
    const s4 = shape('rectangle', 640, 96, 152, 62, 'Retain', '#dcfce7', '#16a34a');
    return [
      f, s1, s2, s3, s4,
      arrow(s1, s2), arrow(s2, s3), arrow(s3, s4),
      sticky(58, 184, 152, 80, 'Landing page & demo', '#bfdbfe'),
      sticky(252, 184, 152, 80, 'First note in 30s', '#ddd6fe'),
      sticky(446, 184, 152, 80, 'Canvas & AI win', '#fef08a'),
      sticky(640, 184, 152, 80, 'Daily habit loop', '#bbf7d0'),
    ];
  },
};
