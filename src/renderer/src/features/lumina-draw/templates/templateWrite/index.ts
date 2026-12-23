import type { DiagramTemplate } from '../starterDiagrams';
import { decisionFlowTemplate } from './decisionFlow';
import { kanbanBoardTemplate } from './kanbanBoard';
import { luminaArchitectureTemplate } from './luminaArchitecture';
import { mindMapTemplate } from './mindMap';
import { priorityMatrixTemplate } from './priorityMatrix';
import { slideDeckTemplate } from './slideDeck';
import { sprintRoadmapTemplate } from './sprintRoadmap';
import { swotMatrixTemplate } from './swotMatrix';
import { userJourneyTemplate } from './userJourney';

export const TEMPLATE_WRITE_TEMPLATES: DiagramTemplate[] = [
  luminaArchitectureTemplate,
  kanbanBoardTemplate,
  mindMapTemplate,
  swotMatrixTemplate,
  sprintRoadmapTemplate,
  userJourneyTemplate,
  decisionFlowTemplate,
  priorityMatrixTemplate,
  slideDeckTemplate,
];
