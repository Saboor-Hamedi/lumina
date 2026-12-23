import type { DiagramTemplate } from '../starterDiagrams';
import { arrow, shape } from './builders';

export const mindMapTemplate: DiagramTemplate = {
  id: 'mind-map',
  label: 'Mind Map',
  category: 'Brainstorm',
  description: 'Central topic branching into 6 connected themes',
  createElements: () => {
    const core = shape('ellipse', 310, 165, 190, 84, 'Core Topic', '#ede9fe', '#6d28d9');
    const n1 = shape('rectangle', 40, 40, 180, 56, 'Key Pillar 1', '#dbeafe', '#2563eb');
    const n2 = shape('rectangle', 40, 179, 170, 56, 'Key Pillar 2', '#e0f2fe', '#0284c7');
    const n3 = shape('rectangle', 40, 318, 180, 56, 'Key Pillar 3', '#fef3c7', '#d97706');
    const n4 = shape('rectangle', 590, 40, 180, 56, 'Key Pillar 4', '#dcfce7', '#16a34a');
    const n5 = shape('rectangle', 600, 179, 170, 56, 'Key Pillar 5', '#fce7f3', '#db2777');
    const n6 = shape('rectangle', 590, 318, 180, 56, 'Key Pillar 6', '#f1f5f9', '#475569');
    return [
      core, n1, n2, n3, n4, n5, n6,
      arrow(core, n1, { color: '#2563eb' }),
      arrow(core, n2, { color: '#0284c7' }),
      arrow(core, n3, { color: '#d97706' }),
      arrow(core, n4, { color: '#16a34a' }),
      arrow(core, n5, { color: '#db2777' }),
      arrow(core, n6, { color: '#475569' }),
    ];
  },
};
