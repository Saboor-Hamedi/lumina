import { DrawLayersPanel } from './DrawLayersPanel';
import { DrawPropertiesPanel } from './DrawPropertiesPanel';
import type { AlignMode, DrawElement, StyleConfig, ToolId } from '../types/draw';

/**
 * Mutually-exclusive right-side dock container for Lumina Canvas:
 * renders either the Style Inspector (`DrawPropertiesPanel`) or the
 * Layers & Groups panel (`DrawLayersPanel`) in the same top-right slot.
 */

interface DrawRightDockProps {
  showProperties: boolean;
  layersOpen: boolean;
  activeTool: ToolId;
  styleConfig: StyleConfig;
  elements: DrawElement[];
  selectedIds: string[];
  selectedElements: DrawElement[];
  editingGroupId: string | null;
  groupNames: Record<string, string>;
  canResetLayout: boolean;
  isDark: boolean;
  renameRequestTick: number;
  onCloseProperties: () => void;
  onCloseLayers: () => void;
  onChangeStyle: (patch: Partial<StyleConfig> & { curved?: boolean; cardSource?: string }) => void;
  onPreviewStyle: (patch: Partial<StyleConfig> & { curved?: boolean; cardSource?: string }) => void;
  onCommitPreviewStyle: () => void;
  onSwapShapeType: (targetType: 'rectangle' | 'diamond' | 'ellipse') => void;
  onReverseConnectors: () => void;
  onRenameElement: (elementId: string, name: string) => void;
  onRenameGroup: (groupId: string, name: string) => void;
  onUpdateGeometry: (
    elementId: string,
    patch: Partial<{ x: number; y: number; width: number; height: number; angleDeg: number }>
  ) => void;
  onAlign: (mode: AlignMode) => void;
  onAutoLayout: (dir: 'LR' | 'TB') => void;
  onResetLayout: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onEnterGroup: (groupId: string) => void;
  onExitGroup: () => void;
  onToggleLock: () => void;
  onToggleLockIds: (ids: string[]) => void;
  onToggleHideIds: (ids: string[]) => void;
  onToggleFrameAttach: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onReorder: (dir: 'front' | 'forward' | 'backward' | 'back') => void;
  onSelectLayerIds: (ids: string[], nextEditingGroup?: string | null) => void;
  onFocusElement: (el: DrawElement) => void;
}

export function DrawRightDock({
  showProperties,
  layersOpen,
  activeTool,
  styleConfig,
  elements,
  selectedIds,
  selectedElements,
  editingGroupId,
  groupNames,
  canResetLayout,
  isDark,
  renameRequestTick,
  onCloseProperties,
  onCloseLayers,
  onChangeStyle,
  onPreviewStyle,
  onCommitPreviewStyle,
  onSwapShapeType,
  onReverseConnectors,
  onRenameElement,
  onRenameGroup,
  onUpdateGeometry,
  onAlign,
  onAutoLayout,
  onResetLayout,
  onGroup,
  onUngroup,
  onEnterGroup,
  onExitGroup,
  onToggleLock,
  onToggleLockIds,
  onToggleHideIds,
  onToggleFrameAttach,
  onDuplicate,
  onDelete,
  onReorder,
  onSelectLayerIds,
  onFocusElement,
}: DrawRightDockProps) {
  if (!showProperties && !layersOpen) return null;

  return (
    <div className="pointer-events-none absolute top-[42px] right-1.5 bottom-12 z-20 flex items-start">
      {showProperties ? (
        <DrawPropertiesPanel
          activeTool={activeTool}
          styleConfig={styleConfig}
          selectedElements={selectedElements}
          editingGroupId={editingGroupId}
          groupNames={groupNames}
          canResetLayout={canResetLayout}
          isDark={isDark}
          renameRequestTick={renameRequestTick}
          onClose={onCloseProperties}
          onChangeStyle={onChangeStyle}
          onPreviewStyle={onPreviewStyle}
          onCommitPreviewStyle={onCommitPreviewStyle}
          onSwapShapeType={onSwapShapeType}
          onReverseConnectors={onReverseConnectors}
          onRenameElement={onRenameElement}
          onRenameGroup={onRenameGroup}
          onUpdateGeometry={onUpdateGeometry}
          onAlign={onAlign}
          onAutoLayout={onAutoLayout}
          onResetLayout={onResetLayout}
          onGroup={onGroup}
          onUngroup={onUngroup}
          onEnterGroup={onEnterGroup}
          onExitGroup={onExitGroup}
          onToggleLock={onToggleLock}
          onToggleFrameAttach={onToggleFrameAttach}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
          onReorder={onReorder}
        />
      ) : (
        <DrawLayersPanel
          open={layersOpen}
          elements={elements}
          selectedIds={selectedIds}
          editingGroupId={editingGroupId}
          groupNames={groupNames}
          onClose={onCloseLayers}
          onSelectIds={onSelectLayerIds}
          onFocusElement={onFocusElement}
          onRenameElement={onRenameElement}
          onRenameGroup={onRenameGroup}
          onToggleLockIds={onToggleLockIds}
          onToggleHideIds={onToggleHideIds}
          onReorder={onReorder}
          onGroup={onGroup}
          onUngroup={onUngroup}
          onDelete={onDelete}
        />
      )}
    </div>
  );
}
