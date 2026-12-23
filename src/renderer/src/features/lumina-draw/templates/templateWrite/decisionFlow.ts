import type { DiagramTemplate } from '../starterDiagrams';
import { arrow, shape } from './builders';

export const decisionFlowTemplate: DiagramTemplate = {
  id: 'decision-flow',
  label: 'Decision Flowchart',
  category: 'Workflow',
  description: 'Start → Evaluate → Yes / No branching paths with loop',
  createElements: () => {
    const start = shape('ellipse', 40, 150, 130, 62, 'Start', '#dbeafe', '#2563eb');
    const check = shape('diamond', 228, 124, 160, 114, 'Ready?', '#fef3c7', '#d97706');
    const yes = shape('rectangle', 462, 68, 168, 64, 'Ship It', '#dcfce7', '#16a34a');
    const no = shape('rectangle', 462, 226, 168, 64, 'Refine & Test', '#fee2e2', '#dc2626');
    return [
      start, check, yes, no,
      arrow(start, check),
      arrow(check, yes, { label: 'Yes', elbowed: true, color: '#16a34a' }),
      arrow(check, no, { label: 'No', elbowed: true, color: '#dc2626' }),
      arrow(no, check, { dashed: true, elbowed: true }),
    ];
  },
};
