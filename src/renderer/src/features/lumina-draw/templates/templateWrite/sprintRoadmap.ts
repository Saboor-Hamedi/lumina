import type { DiagramTemplate } from '../starterDiagrams';
import { arrow, shape } from './builders';

export const sprintRoadmapTemplate: DiagramTemplate = {
  id: 'sprint-roadmap',
  label: 'Sprint Roadmap',
  category: 'Planning',
  description: '4-phase timeline from Discovery to Launch',
  createElements: () => {
    const p1 = shape('rectangle', 40, 130, 160, 74, '1. Discover\nWeek 1', '#dbeafe', '#2563eb');
    const p2 = shape('rectangle', 240, 130, 160, 74, '2. Design\nWeek 2', '#ede9fe', '#6d28d9');
    const p3 = shape('rectangle', 440, 130, 160, 74, '3. Build\nWeek 3–4', '#fef3c7', '#d97706');
    const p4 = shape('rectangle', 640, 130, 160, 74, '4. Launch\nWeek 5', '#dcfce7', '#16a34a');
    return [p1, p2, p3, p4, arrow(p1, p2), arrow(p2, p3), arrow(p3, p4)];
  },
};
