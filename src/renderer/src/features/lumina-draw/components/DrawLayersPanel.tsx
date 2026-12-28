import React, { memo, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Circle,
  Crosshair,
  Diamond,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  Frame,
  Group,
  Image as ImageIcon,
  Layers,
  Lock,
  LockOpen,
  Minus,
  Pencil,
  PenTool,
  Search,
  Square,
  StickyNote,
  Table2,
  BookMarked,
  Trash2,
  Type,
  Ungroup,
  X,
} from 'lucide-react';
import { getElementDisplayName, getOutermostGroupId } from '../geometry/align';
import type { DrawElement } from '../types/draw';

interface DrawLayersPanelProps {
  open: boolean;
  elements: DrawElement[];
  selectedIds: string[];
  editingGroupId: string | null;
  groupNames: Record<string, string>;
  onClose: () => void;
  onSelectIds: (ids: string[], nextEditingGroupId?: string | null) => void;
  onFocusElement: (el: DrawElement) => void;
  onRenameElement: (elementId: string, name: string) => void;
  onRenameGroup: (groupId: string, name: string) => void;
  onToggleLockIds: (ids: string[]) => void;
  onToggleHideIds: (ids: string[]) => void;
  onReorder: (dir: 'front' | 'forward' | 'backward' | 'back') => void;
  onGroup: () => void;
  onUngroup: () => void;
  onDelete: () => void;
}

type LayerTreeNode =
  | { kind: 'element'; element: DrawElement }
  | { kind: 'group'; groupId: string; name: string; members: DrawElement[] };

function ElementTypeIcon({ type }: { type: DrawElement['type'] }) {
  const cls = 'w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]';
  switch (type) {
    case 'rectangle':
      return <Square className={cls} />;
    case 'diamond':
      return <Diamond className={cls} />;
    case 'ellipse':
      return <Circle className={cls} />;
    case 'frame':
      return <Frame className={cls} />;
    case 'sticky':
      return <StickyNote className={cls} />;
    case 'card':
      return <BookMarked className={cls} />;
    case 'table':
      return <Table2 className={cls} />;
    case 'arrow':
      return <ArrowRight className={cls} />;
    case 'line':
      return <Minus className={cls} />;
    case 'freedraw':
      return <PenTool className={cls} />;
    case 'text':
      return <Type className={cls} />;
    case 'image':
      return <ImageIcon className={cls} />;
    default:
      return <Square className={cls} />;
  }
}

export const DrawLayersPanel = memo(function DrawLayersPanel({
  open,
  elements,
  selectedIds,
  editingGroupId,
  groupNames,
  onClose,
  onSelectIds,
  onFocusElement,
  onRenameElement,
  onRenameGroup,
  onToggleLockIds,
  onToggleHideIds,
  onReorder,
  onGroup,
  onUngroup,
  onDelete,
}: DrawLayersPanelProps) {
  const [filter, setFilter] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const treeNodes = useMemo<LayerTreeNode[]>(() => {
    const q = filter.trim().toLowerCase();
    // Reverse z-order: top-most painted element appears first in Layers
    const reversed = [...elements].reverse();

    if (q) {
      return reversed
        .filter((el) => {
          const label = getElementDisplayName(el).toLowerCase();
          const gId = getOutermostGroupId(el);
          const gLabel = gId ? (groupNames[gId] || 'Group').toLowerCase() : '';
          return label.includes(q) || el.type.toLowerCase().includes(q) || gLabel.includes(q);
        })
        .map((el) => ({ kind: 'element', element: el }));
    }

    const out: LayerTreeNode[] = [];
    const seenGroups = new Set<string>();
    const groupMembersMap = new Map<string, DrawElement[]>();

    for (const el of reversed) {
      const gid = getOutermostGroupId(el);
      if (gid) {
        const list = groupMembersMap.get(gid) ?? [];
        list.push(el);
        groupMembersMap.set(gid, list);
      }
    }

    let groupCounter = 0;
    for (const el of reversed) {
      const gid = getOutermostGroupId(el);
      if (!gid) {
        out.push({ kind: 'element', element: el });
        continue;
      }
      if (seenGroups.has(gid)) continue;
      seenGroups.add(gid);
      groupCounter += 1;
      const members = groupMembersMap.get(gid) ?? [el];
      out.push({
        kind: 'group',
        groupId: gid,
        name: groupNames[gid] || `Group ${groupCounter}`,
        members,
      });
    }

    return out;
  }, [elements, filter, groupNames]);

  if (!open) return null;

  const toggleCollapse = (gid: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(gid)) next.delete(gid);
      else next.add(gid);
      return next;
    });
  };

  const commitRename = (kind: 'element' | 'group', id: string) => {
    const val = renameDraft.trim();
    if (kind === 'element') onRenameElement(id, val);
    else onRenameGroup(id, val);
    setRenamingKey(null);
  };

  const handleRowClick = (e: React.MouseEvent, ids: string[], nextEditGroup?: string | null) => {
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      const allSelected = ids.every((id) => selectedSet.has(id));
      const next = allSelected
        ? selectedIds.filter((id) => !ids.includes(id))
        : Array.from(new Set([...selectedIds, ...ids]));
      onSelectIds(next, nextEditGroup);
    } else {
      onSelectIds(ids, nextEditGroup);
    }
  };

  const anySelectedGrouped = elements.some(
    (el) => selectedSet.has(el.id) && (el.groupIds?.length ?? 0) > 0
  );

  const renderElementRow = (el: DrawElement, indent = false, parentGroupId?: string) => {
    const isSel = selectedSet.has(el.id);
    const key = `el:${el.id}`;
    const isRenaming = renamingKey === key;
    const label = getElementDisplayName(el);

    return (
      <div
        key={el.id}
        onClick={(e) => handleRowClick(e, [el.id], parentGroupId ?? null)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setRenamingKey(key);
          setRenameDraft(el.name || label);
        }}
        className={`group flex items-center gap-1.5 h-8 rounded-lg pr-1.5 text-xs transition-colors cursor-pointer ${
          indent ? 'pl-6' : 'pl-2'
        } ${
          isSel
            ? 'bg-[#2563EB]/[0.12] text-[#1D4ED8] dark:bg-[#3B82F6]/20 dark:text-[#93C5FD]'
            : 'text-[var(--text-main)] hover:bg-black/[0.045] dark:hover:bg-white/[0.06]'
        } ${el.isHidden ? 'opacity-50' : ''}`}
      >
        <ElementTypeIcon type={el.type} />
        {isRenaming ? (
          <input
            autoFocus
            value={renameDraft}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setRenameDraft(e.target.value)}
            onBlur={() => commitRename('element', el.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitRename('element', el.id);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setRenamingKey(null);
              }
            }}
            className="flex-1 min-w-0 h-6 px-1.5 rounded border border-[var(--text-accent)] bg-[var(--bg-editor)] text-xs text-[var(--text-main)] caret-[var(--text-accent)] outline-none"
          />
        ) : (
          <span className="flex-1 min-w-0 truncate font-medium">{label}</span>
        )}

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setRenamingKey(key);
              setRenameDraft(el.name || label);
            }}
            data-lumina-tooltip="Rename layer (F2)"
            className="p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-black/[0.07] dark:hover:bg-white/[0.1] text-[#64748B] cursor-pointer"
          >
            <Pencil className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFocusElement(el);
            }}
            data-lumina-tooltip="Focus on canvas"
            className="p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-black/[0.07] dark:hover:bg-white/[0.1] text-[#64748B] cursor-pointer"
          >
            <Crosshair className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleLockIds([el.id]);
            }}
            data-lumina-tooltip={el.isLocked ? 'Unlock layer' : 'Lock layer'}
            className={`p-1 rounded hover:bg-black/[0.07] dark:hover:bg-white/[0.1] cursor-pointer ${
              el.isLocked
                ? 'opacity-100 text-amber-600 dark:text-amber-400'
                : 'opacity-0 group-hover:opacity-100 text-[#64748B]'
            }`}
          >
            {el.isLocked ? <Lock className="w-3 h-3" /> : <LockOpen className="w-3 h-3" />}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleHideIds([el.id]);
            }}
            data-lumina-tooltip={el.isHidden ? 'Show layer' : 'Hide layer'}
            className={`p-1 rounded hover:bg-black/[0.07] dark:hover:bg-white/[0.1] cursor-pointer ${
              el.isHidden
                ? 'opacity-100 text-[var(--text-accent)]'
                : 'opacity-0 group-hover:opacity-100 text-[#64748B]'
            }`}
          >
            {el.isHidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
          </button>
        </div>
      </div>
    );
  };

  return (
    <aside
      aria-label="Layers and groups"
      className="pointer-events-auto w-[216px] max-h-full flex flex-col rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-[0_8px_24px_-6px_rgba(15,23,42,0.12)] dark:shadow-[0_10px_28px_-6px_rgba(0,0,0,0.5)] backdrop-blur-md overflow-hidden select-none"
    >
      <div className="px-3 py-2.5 flex items-center justify-between gap-2 border-b border-[var(--border-main)]">
        <div className="flex items-center gap-1.5 min-w-0">
          <Layers className="w-3.5 h-3.5 text-[var(--text-accent)] shrink-0" />
          <span className="text-[11.5px] font-display font-semibold text-[var(--text-main)]">
            Layers
          </span>
          <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
            · {elements.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          data-lumina-tooltip="Close Layers Panel (Ctrl+Shift+O)"
          aria-label="Close layers panel"
          className="p-0.5 rounded-md text-[#64748B] hover:text-[#181B20] dark:hover:text-[#ECEFF4] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {elements.length > 5 && (
        <div className="px-2.5 py-1.5 border-b border-[var(--border-main)] flex items-center gap-1.5">
          <Search className="w-3 h-3 text-[#94A3B8] shrink-0" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter layers or groups…"
            className="flex-1 min-w-0 bg-transparent text-[11.5px] text-[var(--text-main)] placeholder:text-[#94A3B8] outline-none"
          />
          {filter && (
            <button
              type="button"
              onClick={() => setFilter('')}
              className="text-[#94A3B8] hover:text-[#475569] cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-0.5">
        {treeNodes.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-[var(--text-muted)]">
            {elements.length === 0 ? 'Canvas is empty' : 'No layers match your filter'}
          </div>
        ) : (
          treeNodes.map((node) => {
            if (node.kind === 'element') {
              return renderElementRow(node.element, false);
            }

            const memberIds = node.members.map((m) => m.id);
            const allSelected = memberIds.every((id) => selectedSet.has(id));
            const someSelected = memberIds.some((id) => selectedSet.has(id));
            const allLocked = node.members.every((m) => m.isLocked);
            const allHidden = node.members.every((m) => m.isHidden);
            const isCollapsed = collapsedGroups.has(node.groupId);
            const isDrilledIn = editingGroupId === node.groupId;
            const gKey = `grp:${node.groupId}`;
            const isRenaming = renamingKey === gKey;

            return (
              <div key={node.groupId} className="space-y-0.5">
                <div
                  onClick={(e) => handleRowClick(e, memberIds, null)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setRenamingKey(gKey);
                    setRenameDraft(node.name);
                  }}
                  className={`group flex items-center gap-1 h-8 rounded-lg px-1.5 text-xs transition-colors cursor-pointer ${
                    allSelected
                      ? 'bg-violet-500/14 text-violet-700 dark:bg-violet-400/20 dark:text-violet-300'
                      : someSelected || isDrilledIn
                        ? 'bg-violet-500/[0.07] text-[var(--text-main)]'
                        : 'text-[var(--text-main)] hover:bg-black/[0.045] dark:hover:bg-white/[0.06]'
                  } ${allHidden ? 'opacity-50' : ''}`}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleCollapse(node.groupId);
                    }}
                      data-lumina-tooltip={isCollapsed ? 'Expand group' : 'Collapse group'}
                      aria-label={isCollapsed ? 'Expand group' : 'Collapse group'}
                    className="p-0.5 rounded hover:bg-black/[0.06] dark:hover:bg-white/[0.1] text-[#64748B] cursor-pointer shrink-0"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                  {isCollapsed ? (
                    <Folder className="w-3.5 h-3.5 shrink-0 text-violet-600 dark:text-violet-400" />
                  ) : (
                    <FolderOpen className="w-3.5 h-3.5 shrink-0 text-violet-600 dark:text-violet-400" />
                  )}

                  {isRenaming ? (
                    <input
                      autoFocus
                      value={renameDraft}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={() => commitRename('group', node.groupId)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitRename('group', node.groupId);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setRenamingKey(null);
                        }
                      }}
                      className="flex-1 min-w-0 h-6 px-1.5 rounded border border-[var(--text-accent)] bg-[var(--bg-editor)] text-xs text-[var(--text-main)] caret-[var(--text-accent)] outline-none"
                    />
                  ) : (
                    <span className="flex-1 min-w-0 truncate font-medium">
                      {node.name}
                      <span className="ml-1 text-[10.5px] font-mono tabular-nums text-[var(--text-muted)]">
                        ({node.members.length})
                      </span>
                    </span>
                  )}

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRenamingKey(gKey);
                        setRenameDraft(node.name);
                      }}
                      data-lumina-tooltip="Rename group"
                      className="p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-black/[0.07] dark:hover:bg-white/[0.1] text-[#64748B] cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleLockIds(memberIds);
                      }}
                      data-lumina-tooltip={allLocked ? 'Unlock group' : 'Lock group'}
                      className={`p-1 rounded hover:bg-black/[0.07] dark:hover:bg-white/[0.1] cursor-pointer ${
                        allLocked
                          ? 'opacity-100 text-amber-600 dark:text-amber-400'
                          : 'opacity-0 group-hover:opacity-100 text-[#64748B]'
                      }`}
                    >
                      {allLocked ? <Lock className="w-3 h-3" /> : <LockOpen className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleHideIds(memberIds);
                      }}
                      data-lumina-tooltip={allHidden ? 'Show group' : 'Hide group'}
                      className={`p-1 rounded hover:bg-black/[0.07] dark:hover:bg-white/[0.1] cursor-pointer ${
                        allHidden
                          ? 'opacity-100 text-[var(--text-accent)]'
                          : 'opacity-0 group-hover:opacity-100 text-[#64748B]'
                      }`}
                    >
                      {allHidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    </button>
                  </div>
                </div>

                {!isCollapsed && (
                  <div className="space-y-0.5">
                    {node.members.map((m) => renderElementRow(m, true, node.groupId))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {selectedIds.length > 0 && (
        <div className="px-2 py-1.5 border-t border-[var(--border-main)] flex items-center justify-between gap-1 bg-black/[0.015] dark:bg-white/[0.02]">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onReorder('forward')}
              data-lumina-tooltip="Move up one layer (])"
              className="p-1.5 rounded-md text-[var(--text-main)] hover:bg-black/[0.06] dark:hover:bg-white/[0.09] cursor-pointer"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onReorder('backward')}
              data-lumina-tooltip="Move down one layer ([)"
              className="p-1.5 rounded-md text-[var(--text-main)] hover:bg-black/[0.06] dark:hover:bg-white/[0.09] cursor-pointer"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {selectedIds.length >= 2 && (
              <button
                type="button"
                onClick={onGroup}
                data-lumina-tooltip="Group selection (Ctrl+G)"
                className="p-1.5 rounded-md text-[var(--text-main)] hover:bg-black/[0.06] dark:hover:bg-white/[0.09] cursor-pointer"
              >
                <Group className="w-3.5 h-3.5" />
              </button>
            )}
            {anySelectedGrouped && (
              <button
                type="button"
                onClick={onUngroup}
                data-lumina-tooltip="Ungroup selection (Ctrl+Shift+G)"
                className="p-1.5 rounded-md text-[var(--text-main)] hover:bg-black/[0.06] dark:hover:bg-white/[0.09] cursor-pointer"
              >
                <Ungroup className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onDelete}
            data-lumina-tooltip="Delete selected (Del)"
            className="p-1.5 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </aside>
  );
});
