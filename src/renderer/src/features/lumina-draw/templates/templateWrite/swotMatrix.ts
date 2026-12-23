import type { DiagramTemplate } from '../starterDiagrams';
import { frame, sticky } from './builders';

export const swotMatrixTemplate: DiagramTemplate = {
  id: 'swot-matrix',
  label: 'SWOT Analysis',
  category: 'Strategy',
  description: '2×2 Strengths, Weaknesses, Opportunities, and Threats',
  createElements: () => [
    frame(40, 40, 280, 190, 'Strengths', '#dcfce7', '#16a34a'),
    frame(340, 40, 280, 190, 'Weaknesses', '#fee2e2', '#dc2626'),
    frame(40, 250, 280, 190, 'Opportunities', '#dbeafe', '#2563eb'),
    frame(340, 250, 280, 190, 'Threats', '#fef3c7', '#d97706'),
    sticky(64, 92, 232, 108, '• Fast local-first engine\n• Clean modular UI', '#bbf7d0'),
    sticky(364, 92, 232, 108, '• Onboarding depth\n• Mobile parity', '#fecaca'),
    sticky(64, 302, 232, 108, '• AI plugin ecosystem\n• Team sync', '#bfdbfe'),
    sticky(364, 302, 232, 108, '• Fast competitors\n• API price shifts', '#fef08a'),
  ],
};
