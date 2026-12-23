import type { BoardNode, Edit } from "./model.ts";
import { withCompanions } from "./label-companion.ts";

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
  // A shape's movable label always goes where the shape goes.
  const members = groupCandidates(nodes, withCompanions(nodes, selection));
  if (!members.length) return [];
  const groupId = crypto.randomUUID();
  return members.map(node => ({ type: "updateNode", id: node.id, patch: { groupId } }));
}

/** The shape a grouped node belongs to as a movable label pair: the shape itself, or the shape it labels. */
const pairKey = (nodes: BoardNode[], node: BoardNode) =>
  node.labelFor ?? (nodes.some(other => other.labelFor === node.id) ? node.id : undefined);

/**
 * Ungroup frees every member, except that a shape and its movable label stay a two-member group of their own.
 * A group that is only such a pair has nothing to ungroup. Fix the label instead.
 */
export function ungroupEdits(nodes: BoardNode[], selection: ReadonlySet<string>): Edit[] {
  const pairs = new Map<string, string>();
  return nodes.filter(node => node.groupId && selection.has(node.id)).flatMap((node): Edit[] => {
    const key = pairKey(nodes, node);
    if (key === undefined) return [{ type: "updateNode", id: node.id, patch: { groupId: undefined } }];
    if (nodes.filter(other => other.groupId === node.groupId).length === 2) return [];
    if (!pairs.has(key)) pairs.set(key, crypto.randomUUID());
    return [{ type: "updateNode", id: node.id, patch: { groupId: pairs.get(key) } }];
  });
}

/** Transient UI state, never stored: one member of a group is selected alone, and the group stays its context. */
export type Drill = { group: string; member: string };

/** The drill-in still in force: that member alone is selected and still belongs to the group. */
export function activeDrill(nodes: BoardNode[], selection: ReadonlySet<string>, drill?: Drill) {
  if (!drill || selection.size !== 1 || !selection.has(drill.member)) return;
  return nodes.find(node => node.id === drill.member)?.groupId === drill.group ? drill : undefined;
}

/** Group commands act on the whole group, even while one member is selected alone. */
export function groupScope(nodes: BoardNode[], selection: ReadonlySet<string>, drill?: Drill) {
  return activeDrill(nodes, selection, drill) ? withGroups(nodes, selection) : selection;
}

/** The group a selection is exactly, if it is one. Enter drills into it from the keyboard. */
export function selectedGroup(nodes: BoardNode[], selection: ReadonlySet<string>) {
  const members = nodes.filter(node => selection.has(node.id));
  const group = members[0]?.groupId;
  return group && members.length > 1 && members.length === selection.size && members.every(node => node.groupId === group) &&
    withGroups(nodes, selection).size === selection.size ? group : undefined;
}
