// «Дерево плана» as an outline, top to bottom: the plan, its situations,
// their techniques in play order, and the plan a technique leads to
// («Дальше»). Everything under the plan starts folded; `open` holds the keys
// of the nodes opened. A plan opens in place one step from the root only —
// deeper the rows get too narrow to read. A plan already on the way from the
// root is a leaf («↩»), so A ↔ B can't loop. Pure: the screen feeds it the
// plans loaded so far and the nodes opened.

import { groupPlanItems } from "./plan-tree"

export type TreeItemInput = {
  id: string
  title: string
  branch: string | null
  practicedAt: string | null
  accessible: boolean
  nextPlan: { id: string; title: string } | null
}

export type TreePlanInput = { id: string; title: string; items: readonly TreeItemInput[] }

export type PlanNodeState =
  // The tree's own plan, always open.
  | "root"
  | "collapsed"
  | "open"
  // Opened, its items still loading.
  | "loading"
  // Already on the way from the root: a leaf.
  | "repeat"
  // Linked from an opened plan: a leaf, opened on its own.
  | "far"

export type TreeNode =
  | {
      kind: "plan"
      key: string
      planId: string
      title: string
      state: PlanNodeState
      children: TreeNode[]
    }
  | {
      kind: "branch"
      key: string
      title: string
      // Techniques under it.
      count: number
      open: boolean
      children: TreeNode[]
    }
  | {
      kind: "item"
      key: string
      // The plan it belongs to and its index there (playback).
      planId: string
      index: number
      title: string
      accessible: boolean
      // Its linked plan, if any (one node, folded until opened).
      children: TreeNode[]
    }

/**
 * The tree from `rootId`. A situation or a plan linked from the root is open
 * when its key is in `open`. A key is the path to the node, so the same plan
 * opens separately in two places. null until the root plan is loaded.
 */
export const buildPlanTree = (
  rootId: string,
  plans: ReadonlyMap<string, TreePlanInput>,
  open: ReadonlySet<string>,
): TreeNode | null => {
  const root = plans.get(rootId)
  if (!root) return null
  const planChildren = (plan: TreePlanInput, key: string, path: Set<string>): TreeNode[] => {
    const item = ({ item, index }: { item: TreeItemInput; index: number }): TreeNode => {
      const itemKey = `${key}/${item.id}`
      const next = item.nextPlan
      return {
        kind: "item",
        key: itemKey,
        planId: plan.id,
        index,
        title: item.title,
        accessible: item.accessible,
        children: next ? [planNode(next.id, next.title, `${itemKey}>`, path)] : [],
      }
    }
    const groups = groupPlanItems(plan.items) ?? [
      { branch: null, items: plan.items.map((i, index) => ({ item: i, index })) },
    ]
    return groups.flatMap((g): TreeNode[] => {
      if (g.branch === null) return g.items.map(item)
      const branchKey = `${key}#${g.branch}`
      const isOpen = open.has(branchKey)
      return [
        {
          kind: "branch",
          key: branchKey,
          title: g.branch,
          count: g.items.length,
          open: isOpen,
          children: isOpen ? g.items.map(item) : [],
        },
      ]
    })
  }
  const planNode = (
    planId: string,
    fallbackTitle: string,
    key: string,
    path: Set<string>,
  ): TreeNode => {
    const plan = plans.get(planId)
    const title = plan?.title ?? fallbackTitle
    if (path.has(planId)) return { kind: "plan", key, planId, title, state: "repeat", children: [] }
    if (path.size > 1) return { kind: "plan", key, planId, title, state: "far", children: [] }
    if (!open.has(key)) return { kind: "plan", key, planId, title, state: "collapsed", children: [] }
    if (!plan) return { kind: "plan", key, planId, title, state: "loading", children: [] }
    return {
      kind: "plan",
      key,
      planId,
      title,
      state: "open",
      children: planChildren(plan, key, new Set([...path, planId])),
    }
  }
  return {
    kind: "plan",
    key: rootId,
    planId: rootId,
    title: root.title,
    state: "root",
    children: planChildren(root, rootId, new Set([rootId])),
  }
}

/** A technique's linked plan, as its row shows it. */
export type PlanLink = { key: string; planId: string; title: string; state: PlanNodeState }

export type OutlineRow = {
  node: TreeNode
  depth: number
  // One per column left of the elbow (depth − 1): true where an ancestor's
  // line runs on through this row to a later sibling.
  rails: readonly boolean[]
  // Last of its siblings: the elbow ends here (└), else it runs on (├).
  last: boolean
  // Has rows under it: a line runs down from its marker.
  expanded: boolean
  // The node its siblings share; null for the root.
  parentKey: string | null
  // A technique's linked plan; the plan's own row follows once it's opened.
  link: PlanLink | null
}

/** The tree as rows top to bottom, a parent before its children. */
export const flattenPlanTree = (root: TreeNode): OutlineRow[] => {
  const rows: OutlineRow[] = []
  const visit = (
    node: TreeNode,
    depth: number,
    rails: readonly boolean[],
    last: boolean,
    parentKey: string | null,
  ) => {
    // A technique's linked plan gets a row only once opened; folded or «↩»
    // it is a mark on the technique.
    const children =
      node.kind === "item"
        ? node.children.filter((c) => c.kind === "plan" && (c.state === "open" || c.state === "loading"))
        : node.children
    const linked = node.kind === "item" ? node.children[0] : undefined
    rows.push({
      node,
      depth,
      rails,
      last,
      expanded: children.length > 0,
      parentKey,
      link:
        linked?.kind === "plan"
          ? { key: linked.key, planId: linked.planId, title: linked.title, state: linked.state }
          : null,
    })
    const childRails = depth === 0 ? rails : [...rails, !last]
    children.forEach((child, i) =>
      visit(child, depth + 1, childRails, i === children.length - 1, node.key),
    )
  }
  visit(root, 0, [], true, null)
  return rows
}

/**
 * `open` with `key` flipped. Opening folds `siblings` (the other situations
 * of the same plan), so one situation is open at a time.
 */
export const toggleOpen = (
  open: ReadonlySet<string>,
  key: string,
  siblings: readonly string[] = [],
): Set<string> => {
  const next = new Set(open)
  if (next.delete(key)) return next
  for (const sibling of siblings) next.delete(sibling)
  next.add(key)
  return next
}

/** Rows under `rows[index]` (its open subtree): indexes `index + 1` up to the result. */
export const subtreeEnd = (rows: readonly OutlineRow[], index: number): number => {
  let end = index + 1
  while (end < rows.length && rows[end].depth > rows[index].depth) end++
  return end
}
