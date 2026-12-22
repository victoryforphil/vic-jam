import type { BoardNode, Edit } from "./model.ts";

/** Selecting one member selects its whole group. */
export function withGroups(nodes: BoardNode[], ids: ReadonlySet<string>) {
  const groups = new Set(nodes.filter(node => node.groupId && ids.has(node.id)).map(node => node.groupId));
  return new Set([...ids, ...nodes.filter(node => node.groupId && groups.has(node.groupId)).map(node => node.id)]);
}

export function toggleGroup(nodes: BoardNode[], selection: ReadonlySet<string>, id: string) {
  const next = new Set(selection), members = withGroups(nodes, new Set([id]));
  for (const member of members) selection.has(id) ? next.delete(member) : next.add(member);
  return next;
}

export function groupCandidates(nodes: BoardNode[], selection: ReadonlySet<string>) {
  const members = nodes.filter(node => selection.has(node.id));
  return members.length > 1 && (!members[0].groupId || members.some(node => node.groupId !== members[0].groupId)) ? members : [];
}

/** Membership only. Order, geometry, sections and connectors do not change. */
export function groupEdits(nodes: BoardNode[], selection: ReadonlySet<string>): Edit[] {
  const members = groupCandidates(nodes, selection);
  if (!members.length) return [];
  const groupId = crypto.randomUUID();
  return members.map(node => ({ type: "updateNode", id: node.id, patch: { groupId } }));
}

export function ungroupEdits(nodes: BoardNode[], selection: ReadonlySet<string>): Edit[] {
  return nodes.filter(node => node.groupId && selection.has(node.id))
    .map(node => ({ type: "updateNode", id: node.id, patch: { groupId: undefined } }));
}
