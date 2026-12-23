import type { DiagramTemplate } from '../starterDiagrams';
import { frame, sticky } from './builders';

export const priorityMatrixTemplate: DiagramTemplate = {
  id: 'priority-matrix',
  label: 'Priority Matrix (2×2)',
  category: 'Strategy',
  description: 'High/Low Impact vs Effort decision grid',
  createElements: () => [
    frame(40, 40, 260, 180, 'Quick Wins (Do Now)', '#dcfce7', '#16a34a'),
    frame(320, 40, 260, 180, 'Big Bets (Plan)', '#dbeafe', '#2563eb'),
    frame(40, 240, 260, 180, 'Fill-Ins (Later)', '#fef3c7', '#d97706'),
    frame(320, 240, 260, 180, 'Avoid (Drop)', '#fee2e2', '#dc2626'),
    sticky(64, 92, 212, 96, 'High impact · Low effort', '#bbf7d0'),
    sticky(344, 92, 212, 96, 'High impact · High effort', '#bfdbfe'),
    sticky(64, 292, 212, 96, 'Low impact · Low effort', '#fef08a'),
    sticky(344, 292, 212, 96, 'Low impact · High effort', '#fecaca'),
  ],
};
