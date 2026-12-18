import { currentNodeId } from '../cluster/node-url'
import type { OverviewItem } from '../../session-overview'
export type { OverviewItem } from '../../session-overview'

const MAX_NODES = 4
const overviewByNode = new Map<string, OverviewItem[]>()

function nodeSlot(node: string | null): string {
  return JSON.stringify(node ?? null)
}

export function readMobileOverview(node = currentNodeId()): OverviewItem[] | null {
  return overviewByNode.get(nodeSlot(node)) ?? null
}

export function writeMobileOverview(items: OverviewItem[], node = currentNodeId()): OverviewItem[] {
  const key = nodeSlot(node)
  overviewByNode.delete(key)
  overviewByNode.set(key, items)
  while (overviewByNode.size > MAX_NODES) {
    const oldest = overviewByNode.keys().next().value
    if (oldest === undefined) break
    overviewByNode.delete(oldest)
  }
  return items
}
