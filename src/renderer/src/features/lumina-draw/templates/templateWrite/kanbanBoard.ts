import type { DiagramTemplate } from '../starterDiagrams';
import { frame, sticky } from './builders';

export const kanbanBoardTemplate: DiagramTemplate = {
  id: 'kanban-board',
  label: 'Kanban Board',
  category: 'Planning',
  description: 'Three-column To Do, In Progress, and Done board',
  createElements: () => [
    frame(40, 40, 224, 330, 'To Do', '#dbeafe', '#2563eb'),
    frame(288, 40, 224, 330, 'In Progress', '#fef3c7', '#d97706'),
    frame(536, 40, 224, 330, 'Done', '#dcfce7', '#16a34a'),
    sticky(60, 92, 184, 84, 'Draft spec & goals', '#fef08a'),
    sticky(60, 192, 184, 84, 'Gather references', '#fed7aa'),
    sticky(308, 92, 184, 84, 'Build core feature', '#bfdbfe'),
    sticky(308, 192, 184, 84, 'Review & polish UI', '#ddd6fe'),
    sticky(556, 92, 184, 84, 'Ship v1 milestone', '#bbf7d0'),
  ],
};
