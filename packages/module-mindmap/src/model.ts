import {
  CURRENT_MINDMAP_SCHEMA_VERSION,
  type MindmapColorPreset,
  type MindmapDocumentV1,
  type MindmapLayoutType,
  type MindmapNode,
  type MindmapRelation,
  type ParsedMindmapResult,
} from './types';

let seq = 0;

export function createMindmapId(prefix = 'mm'): string {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}_${seq}_${Math.random().toString(36).slice(2, 6)}`;
}

export const MINDMAP_COLOR_PRESETS: readonly MindmapColorPreset[] = [
  {
    id: 'modern-indigo',
    name: '现代靛蓝',
    rootBg: '#2563EB',
    rootFg: '#FFFFFF',
    branches: ['#3B82F6', '#8B5CF6', '#10B981', '#F59E0B', '#EC4899', '#06B6D4'],
  },
  {
    id: 'forest-sage',
    name: '翡翠自然',
    rootBg: '#0F766E',
    rootFg: '#FFFFFF',
    branches: ['#0D9488', '#16A34A', '#65A30D', '#0284C7', '#D97706', '#059669'],
  },
  {
    id: 'warm-terracotta',
    name: '暖阳陶土',
    rootBg: '#C2410C',
    rootFg: '#FFFFFF',
    branches: ['#EA580C', '#D97706', '#E11D48', '#7C3AED', '#0D9488', '#2563EB'],
  },
  {
    id: 'minimal-graphite',
    name: '极简石墨',
    rootBg: '#1E293B',
    rootFg: '#F8FAFC',
    branches: ['#475569', '#64748B', '#334155', '#0F172A', '#6B7280', '#52525B'],
  },
];

export function getMindmapColorPreset(presetId?: string): MindmapColorPreset {
  return (
    MINDMAP_COLOR_PRESETS.find((p) => p.id === presetId) ?? MINDMAP_COLOR_PRESETS[0]!
  );
}

export function createEmptyMindmapDocument(title = '中心主题'): MindmapDocumentV1 {
  return {
    format: 'sedge-mindmap',
    schemaVersion: CURRENT_MINDMAP_SCHEMA_VERSION,
    title,
    updatedAt: new Date().toISOString(),
    layout: 'logic-right',
    colorPresetId: 'modern-indigo',
    rootId: 'root',
    nodes: {
      root: {
        id: 'root',
        text: title,
        childrenIds: ['n1', 'n2'],
        collapsed: false,
      },
      n1: { id: 'n1', text: '分支主题 1', childrenIds: [], collapsed: false },
      n2: { id: 'n2', text: '分支主题 2', childrenIds: [], collapsed: false },
    },
    relations: [],
  };
}

export function parseMindmapDocument(
  rawContent: string,
  fallbackTitle = '中心主题'
): ParsedMindmapResult {
  if (!rawContent || !rawContent.trim()) {
    return { document: createEmptyMindmapDocument(fallbackTitle), readOnly: false };
  }
  try {
    const parsed = JSON.parse(rawContent) as Record<string, unknown>;
    const schemaVersion =
      typeof parsed.schemaVersion === 'number'
        ? parsed.schemaVersion
        : CURRENT_MINDMAP_SCHEMA_VERSION;
    const readOnly = schemaVersion > CURRENT_MINDMAP_SCHEMA_VERSION;
    const readOnlyReason = readOnly
      ? `该思维导图版本 (v${schemaVersion}) 高于当前客户端支持版本 (v${CURRENT_MINDMAP_SCHEMA_VERSION})，已锁定为只读安全预览模式。`
      : undefined;

    const layout: MindmapLayoutType =
      parsed.layout === 'balanced' || parsed.layout === 'org-down' || parsed.layout === 'logic-right'
        ? parsed.layout
        : 'logic-right';
    const rootId = typeof parsed.rootId === 'string' && parsed.rootId ? parsed.rootId : 'root';
    const rawNodes = (parsed.nodes ?? {}) as Record<string, Record<string, unknown>>;
    const nodes: Record<string, MindmapNode> = {};

    for (const [id, raw] of Object.entries(rawNodes)) {
      if (!raw || typeof raw !== 'object') continue;
      const nodeId = typeof raw.id === 'string' && raw.id ? raw.id : id;
      nodes[nodeId] = {
        id: nodeId,
        text: typeof raw.text === 'string' ? raw.text : '',
        childrenIds: Array.isArray(raw.childrenIds)
          ? (raw.childrenIds as unknown[]).filter((c): c is string => typeof c === 'string')
          : [],
        collapsed: Boolean(raw.collapsed),
        note: typeof raw.note === 'string' ? raw.note : undefined,
        docLink: typeof raw.docLink === 'string' ? raw.docLink : undefined,
        externalUrl: typeof raw.externalUrl === 'string' ? raw.externalUrl : undefined,
        branchColor: typeof raw.branchColor === 'string' ? raw.branchColor : undefined,
      };
    }

    if (!nodes[rootId]) {
      return {
        document: createEmptyMindmapDocument(fallbackTitle),
        readOnly: true,
        readOnlyReason: '导图文件缺少有效根节点（rootId），已锁定为只读保护模式防止覆写原文件。',
      };
    }

    // 清理不存在的子节点引用并从 rootId 做 DFS 去环与去重父，彻底杜绝布局栈溢出
    const visited = new Set<string>();
    const pruneTree = (id: string) => {
      visited.add(id);
      const cur = nodes[id];
      if (!cur) return;
      const validChildren: string[] = [];
      for (const cid of cur.childrenIds) {
        if (!nodes[cid] || cid === id || visited.has(cid)) continue;
        validChildren.push(cid);
        pruneTree(cid);
      }
      cur.childrenIds = validChildren;
    };
    pruneTree(rootId);

    const rawRelations = Array.isArray(parsed.relations) ? parsed.relations : [];
    const relations: MindmapRelation[] = [];
    for (const r of rawRelations) {
      if (!r || typeof r !== 'object') continue;
      const rec = r as Record<string, unknown>;
      const fromNodeId = typeof rec.fromNodeId === 'string' ? rec.fromNodeId : '';
      const toNodeId = typeof rec.toNodeId === 'string' ? rec.toNodeId : '';
      if (nodes[fromNodeId] && nodes[toNodeId]) {
        relations.push({
          id: typeof rec.id === 'string' ? rec.id : createMindmapId('rel'),
          fromNodeId,
          toNodeId,
          label: typeof rec.label === 'string' ? rec.label : undefined,
        });
      }
    }

    return {
      document: {
        format: 'sedge-mindmap',
        schemaVersion,
        title:
          typeof parsed.title === 'string' && parsed.title.trim()
            ? parsed.title
            : nodes[rootId]!.text || fallbackTitle,
        ...(typeof parsed.icon === 'string' && parsed.icon.trim()
          ? { icon: parsed.icon.trim() }
          : {}),
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        layout,
        colorPresetId:
          typeof parsed.colorPresetId === 'string' ? parsed.colorPresetId : 'modern-indigo',
        rootId,
        nodes,
        relations,
      },
      readOnly,
      readOnlyReason,
    };
  } catch {
    return {
      document: createEmptyMindmapDocument(fallbackTitle),
      readOnly: true,
      readOnlyReason: '思维导图 JSON 格式受损，已锁定为只读保护模式防止自动覆写原文件。',
    };
  }
}

export function serializeMindmapDocument(doc: MindmapDocumentV1): string {
  return JSON.stringify(
    {
      ...doc,
      format: 'sedge-mindmap',
      updatedAt: new Date().toISOString(),
    },
    null,
    2
  );
}

export function findParentId(doc: MindmapDocumentV1, targetId: string): string | null {
  if (targetId === doc.rootId) return null;
  for (const node of Object.values(doc.nodes)) {
    if (node.childrenIds.includes(targetId)) {
      return node.id;
    }
  }
  return null;
}

export function isDescendantOf(
  doc: MindmapDocumentV1,
  candidateId: string,
  ancestorId: string
): boolean {
  if (candidateId === ancestorId) return true;
  const ancestor = doc.nodes[ancestorId];
  if (!ancestor) return false;
  const visited = new Set<string>();
  const stack = [...ancestor.childrenIds];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === candidateId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const n = doc.nodes[cur];
    if (n) stack.push(...n.childrenIds);
  }
  return false;
}

export function countHiddenDescendants(doc: MindmapDocumentV1, nodeId: string): number {
  const start = doc.nodes[nodeId];
  if (!start) return 0;
  let count = 0;
  const visited = new Set<string>([nodeId]);
  const stack = [...start.childrenIds];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const n = doc.nodes[id];
    if (!n) continue;
    count += 1;
    stack.push(...n.childrenIds);
  }
  return count;
}

export function addChildNode(
  doc: MindmapDocumentV1,
  parentId: string,
  text = '新节点'
): { doc: MindmapDocumentV1; newNodeId: string } {
  const parent = doc.nodes[parentId];
  if (!parent) return { doc, newNodeId: parentId };
  const newNodeId = createMindmapId('n');
  const nextNodes: Record<string, MindmapNode> = {
    ...doc.nodes,
    [parentId]: {
      ...parent,
      collapsed: false,
      childrenIds: [...parent.childrenIds, newNodeId],
    },
    [newNodeId]: {
      id: newNodeId,
      text,
      childrenIds: [],
      collapsed: false,
    },
  };
  return { doc: { ...doc, nodes: nextNodes }, newNodeId };
}

export function addSiblingNode(
  doc: MindmapDocumentV1,
  nodeId: string,
  text = '同级节点'
): { doc: MindmapDocumentV1; newNodeId: string } {
  if (nodeId === doc.rootId) {
    return addChildNode(doc, doc.rootId, text);
  }
  const parentId = findParentId(doc, nodeId);
  if (!parentId) return { doc, newNodeId: nodeId };
  const parent = doc.nodes[parentId]!;
  const idx = parent.childrenIds.indexOf(nodeId);
  const newNodeId = createMindmapId('n');
  const nextChildren = [...parent.childrenIds];
  nextChildren.splice(idx + 1, 0, newNodeId);

  return {
    doc: {
      ...doc,
      nodes: {
        ...doc.nodes,
        [parentId]: { ...parent, childrenIds: nextChildren },
        [newNodeId]: { id: newNodeId, text, childrenIds: [], collapsed: false },
      },
    },
    newNodeId,
  };
}

export function updateNode(
  doc: MindmapDocumentV1,
  nodeId: string,
  patch: Partial<Omit<MindmapNode, 'id' | 'childrenIds'>>
): MindmapDocumentV1 {
  const cur = doc.nodes[nodeId];
  if (!cur) return doc;
  const nextNode = { ...cur, ...patch };
  return {
    ...doc,
    title: nodeId === doc.rootId && typeof patch.text === 'string' && patch.text.trim()
      ? patch.text.trim()
      : doc.title,
    nodes: { ...doc.nodes, [nodeId]: nextNode },
  };
}

export function toggleCollapse(doc: MindmapDocumentV1, nodeId: string): MindmapDocumentV1 {
  const cur = doc.nodes[nodeId];
  if (!cur || cur.childrenIds.length === 0) return doc;
  return updateNode(doc, nodeId, { collapsed: !cur.collapsed });
}

export function deleteSubtree(
  doc: MindmapDocumentV1,
  nodeId: string
): { doc: MindmapDocumentV1; nextFocusId: string } {
  if (nodeId === doc.rootId) {
    return { doc, nextFocusId: doc.rootId };
  }
  const parentId = findParentId(doc, nodeId);
  if (!parentId) return { doc, nextFocusId: doc.rootId };

  const parent = doc.nodes[parentId]!;
  const oldIdx = parent.childrenIds.indexOf(nodeId);
  const toRemove = new Set<string>();
  const stack = [nodeId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (toRemove.has(id)) continue;
    toRemove.add(id);
    const n = doc.nodes[id];
    if (n) stack.push(...n.childrenIds);
  }

  const nextNodes: Record<string, MindmapNode> = {};
  for (const [id, n] of Object.entries(doc.nodes)) {
    if (!toRemove.has(id)) {
      nextNodes[id] =
        id === parentId
          ? { ...n, childrenIds: n.childrenIds.filter((c) => c !== nodeId) }
          : n;
    }
  }

  const remainingSiblings = nextNodes[parentId]!.childrenIds;
  const nextFocusId =
    remainingSiblings[Math.max(0, Math.min(oldIdx, remainingSiblings.length - 1))] ?? parentId;

  const nextRelations = doc.relations.filter(
    (r) => !toRemove.has(r.fromNodeId) && !toRemove.has(r.toNodeId)
  );

  return {
    doc: { ...doc, nodes: nextNodes, relations: nextRelations },
    nextFocusId,
  };
}

/**
 * 拖拽重挂载子树至新父节点（内置环路防护，禁止挂载到自身或后代节点）
 */
export function reparentNode(
  doc: MindmapDocumentV1,
  nodeId: string,
  newParentId: string,
  insertIndex?: number
): MindmapDocumentV1 {
  if (nodeId === doc.rootId || nodeId === newParentId) return doc;
  if (!doc.nodes[nodeId] || !doc.nodes[newParentId]) return doc;
  if (isDescendantOf(doc, newParentId, nodeId)) return doc;

  const oldParentId = findParentId(doc, nodeId);
  if (!oldParentId) return doc;

  const nextNodes = { ...doc.nodes };
  const oldParent = nextNodes[oldParentId]!;
  const filteredOldChildren = oldParent.childrenIds.filter((id) => id !== nodeId);
  nextNodes[oldParentId] = { ...oldParent, childrenIds: filteredOldChildren };

  const targetParent = nextNodes[newParentId]!;
  const nextTargetChildren = [...targetParent.childrenIds];
  if (typeof insertIndex === 'number' && insertIndex >= 0 && insertIndex <= nextTargetChildren.length) {
    nextTargetChildren.splice(insertIndex, 0, nodeId);
  } else {
    nextTargetChildren.push(nodeId);
  }
  nextNodes[newParentId] = {
    ...targetParent,
    collapsed: false,
    childrenIds: nextTargetChildren,
  };

  return { ...doc, nodes: nextNodes };
}
