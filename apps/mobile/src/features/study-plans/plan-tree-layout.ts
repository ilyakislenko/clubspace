// «Дерево плана»: one plan as a tree, left to right — the plan, its
// situations, their techniques in play order, and the plan a technique leads
// to («Дальше»), folded until opened. A plan already on the way from the root
// is a leaf («↩»), so A ↔ B can't loop. Pure: the screen feeds it the plans
// loaded so far and the opened nodes.

import { groupPlanItems } from "./plan-tree"

export const TREE_NODE_W = 176
export const TREE_NODE_H = 48
const COL_GAP = 36
const ROW_GAP = 10
const PAD = 16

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

export type TreeNode =
  | {
      kind: "plan"
      key: string
      planId: string
      title: string
      state: PlanNodeState
      children: TreeNode[]
    }
  | { kind: "branch"; key: string; title: string; children: TreeNode[] }
  | {
      kind: "item"
      key: string
      // The plan it belongs to and its index there (playback).
      planId: string
      index: number
      title: string
      accessible: boolean
      children: TreeNode[]
    }

/**
 * The tree from `rootId`. `opened` holds the keys of opened plan nodes (a key
 * is the path to the node, so the same plan opens separately in two places).
 * null until the root plan is loaded.
 */
export const buildPlanTree = (
  rootId: string,
  plans: ReadonlyMap<string, TreePlanInput>,
  opened: ReadonlySet<string>,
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
    return groups.flatMap((g) =>
      g.branch === null
        ? g.items.map(item)
        : [
            {
              kind: "branch" as const,
              key: `${key}#${g.branch}`,
              title: g.branch,
              children: g.items.map(item),
            },
          ],
    )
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
    if (!opened.has(key)) return { kind: "plan", key, planId, title, state: "collapsed", children: [] }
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

export type PlacedTreeNode = TreeNode & { depth: number; x: number; y: number }

export type TreeLayout = {
  // Depth first: a parent before its children, children in order.
  nodes: PlacedTreeNode[]
  // Parent → child connectors (SVG path data).
  links: { key: string; path: string }[]
  width: number
  height: number
}

const round = (n: number) => Math.round(n * 10) / 10

/**
 * Tidy left-to-right layout: a column per depth; leaves take consecutive
 * rows, a parent sits centred on its first and last child. A folded plan is
 * a leaf, so opening one only pushes the rows below it down.
 */
export const layoutPlanTree = (root: TreeNode): TreeLayout => {
  const rowStep = TREE_NODE_H + ROW_GAP
  const nodes: PlacedTreeNode[] = []
  const links: TreeLayout["links"] = []
  let rows = 0
  let depthMax = 0
  const place = (node: TreeNode, depth: number): PlacedTreeNode => {
    depthMax = Math.max(depthMax, depth)
    const placed = { ...node, depth, x: PAD + depth * (TREE_NODE_W + COL_GAP), y: 0 }
    nodes.push(placed)
    if (node.children.length === 0) {
      placed.y = PAD + rows++ * rowStep
      return placed
    }
    const children = node.children.map((c) => place(c, depth + 1))
    placed.y = (children[0].y + children[children.length - 1].y) / 2
    for (const child of children) {
      const x0 = placed.x + TREE_NODE_W
      const y0 = placed.y + TREE_NODE_H / 2
      const x1 = child.x
      const y1 = child.y + TREE_NODE_H / 2
      const mid = (x0 + x1) / 2
      links.push({
        key: child.key,
        path: `M${round(x0)},${round(y0)} C${round(mid)},${round(y0)} ${round(mid)},${round(y1)} ${round(x1)},${round(y1)}`,
      })
    }
    return placed
  }
  place(root, 0)
  return {
    nodes,
    links,
    width: PAD * 2 + (depthMax + 1) * TREE_NODE_W + depthMax * COL_GAP,
    height: PAD * 2 + rows * rowStep - ROW_GAP,
  }
}
