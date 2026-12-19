import type { MessageKey } from '../i18n/core'
import type {
  CatalogDevice,
  CatalogGroup,
  CatalogGroupIcon,
  CatalogSnapshot,
  DeviceShowcaseItem,
} from '@shared/contracts'

export const UNGROUPED_ID = '__ungrouped__'
/** 「未分组」标签的字典键（界面用 t(UNGROUPED_LABEL_KEY) 展示）。 */
export const UNGROUPED_LABEL_KEY: MessageKey = 'devices.ungrouped'
export const GROUP_NAME_MAX = 16
export const DEVICE_NAME_MAX = 24

export const GROUP_ICON_OPTIONS: { id: CatalogGroupIcon; labelKey: MessageKey }[] = [
  { id: 'folder', labelKey: 'devices.groupIcons.folder' },
  { id: 'star', labelKey: 'devices.groupIcons.star' },
  { id: 'gamepad', labelKey: 'devices.groupIcons.gamepad' },
  { id: 'briefcase', labelKey: 'devices.groupIcons.briefcase' },
  { id: 'home', labelKey: 'devices.groupIcons.home' },
  { id: 'mouse', labelKey: 'devices.groupIcons.mouse' },
  { id: 'keyboard', labelKey: 'devices.groupIcons.keyboard' },
  { id: 'headphones', labelKey: 'devices.groupIcons.headphones' },
  { id: 'zap', labelKey: 'devices.groupIcons.zap' },
  { id: 'layers', labelKey: 'devices.groupIcons.layers' },
]

export const GROUP_COLOR_OPTIONS = [
  '#ff5a1f',
  '#f59e0b',
  '#10b981',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#64748b',
] as const

export const DEFAULT_GROUP_ICON: CatalogGroupIcon = 'folder'
export const DEFAULT_GROUP_COLOR = '#64748b'

export function catalogDeviceFor(catalog: CatalogSnapshot | null, modelId: string | null | undefined): CatalogDevice | undefined {
  if (!catalog || !modelId) return undefined
  return catalog.devices.find((device) => device.modelId === modelId)
}

export function customNameFor(catalog: CatalogSnapshot | null, modelId: string | null | undefined): string | null {
  return catalogDeviceFor(catalog, modelId)?.customName ?? null
}

/** 用户自定义名称优先；否则保留官方名称。 */
export function displayNameFor(catalog: CatalogSnapshot | null, modelId: string | null | undefined, officialName: string): string {
  return customNameFor(catalog, modelId) ?? officialName
}

export function catalogGroupFor(catalog: CatalogSnapshot | null, modelId: string | null | undefined): CatalogGroup | null {
  const groupId = catalogDeviceFor(catalog, modelId)?.groupId
  if (!catalog || !groupId) return null
  return catalog.groups.find((group) => group.id === groupId) ?? null
}

/** 设备实际所属分组 id：分组存在时返回其 id，否则视为未分组（null）。 */
export function groupIdFor(catalog: CatalogSnapshot | null, modelId: string | null | undefined): string | null {
  return catalogGroupFor(catalog, modelId)?.id ?? null
}

/** 设备所属分组名（未分组时返回传入的本地化未分组标签）。 */
export function groupNameFor(catalog: CatalogSnapshot | null, modelId: string | null | undefined, ungroupedLabel = '未分组'): string {
  return catalogGroupFor(catalog, modelId)?.name ?? ungroupedLabel
}

/** 某分组下按目录顺序排列的设备；groupId 为 null 表示未分组。 */
export function sortGroupDevices(
  items: DeviceShowcaseItem[],
  catalog: CatalogSnapshot | null,
  groupId: string | null,
): DeviceShowcaseItem[] {
  return items
    .map((item, index) => ({
      item,
      index,
      order: catalogDeviceFor(catalog, item.modelId)?.order ?? 100000 + index,
      inGroup: groupIdFor(catalog, item.modelId) === groupId,
    }))
    .filter((entry) => entry.inGroup)
    .sort((a, b) => a.order - b.order || a.index - b.index)
    .map((entry) => entry.item)
}

export function groupCount(items: DeviceShowcaseItem[], catalog: CatalogSnapshot | null, groupId: string | null): number {
  return sortGroupDevices(items, catalog, groupId).length
}

/** 折叠状态：用户手动覆盖优先；否则空分组折叠、非空分组展开。 */
export function effectiveCollapsed(
  catalog: CatalogSnapshot | null,
  groupId: string,
  count: number,
): boolean {
  if (groupId === UNGROUPED_ID) return catalog?.ungroupedCollapsed ?? count === 0
  const group = catalog?.groups.find((item) => item.id === groupId)
  return group?.collapsed ?? count === 0
}

export type CatalogSearchResult =
  | { kind: 'device'; item: DeviceShowcaseItem; groupId: string | null; groupName: string }
  | { kind: 'group'; groupId: string; name: string; count: number }

/**
 * 设备搜索：匹配设备名称（自定义/官方）、品牌、型号、分组名称；
 * 分组名命中时同时列出该分组及组内设备，便于定位。
 * ungroupedLabel 为当前语言的「未分组」标签（用于匹配与结果显示）。
 */
export function searchCatalog(
  items: DeviceShowcaseItem[],
  catalog: CatalogSnapshot | null,
  query: string,
  ungroupedLabel = '未分组',
): CatalogSearchResult[] {
  const keyword = query.trim().toLowerCase()
  if (keyword.length === 0) return []
  const groups = catalog?.groups ?? []
  const matchedGroups = groups.filter((group) => group.name.toLowerCase().includes(keyword))
  const groupResults: CatalogSearchResult[] = matchedGroups.map((group) => ({
    kind: 'group',
    groupId: group.id,
    name: group.name,
    count: groupCount(items, catalog, group.id),
  }))
  const ungroupedCount = groupCount(items, catalog, null)
  if (ungroupedLabel.toLowerCase().includes(keyword) && ungroupedCount > 0) {
    groupResults.push({ kind: 'group', groupId: UNGROUPED_ID, name: ungroupedLabel, count: ungroupedCount })
  }
  const matchedGroupIds = new Set(matchedGroups.map((group) => group.id))
  const deviceResults: CatalogSearchResult[] = []
  for (const item of items) {
    const customName = customNameFor(catalog, item.modelId) ?? ''
    const groupId = groupIdFor(catalog, item.modelId)
    const groupName = groupId ? catalog?.groups.find((group) => group.id === groupId)?.name ?? ungroupedLabel : ungroupedLabel
    const haystack = [item.displayName, customName, item.brand, item.modelId ?? '', groupName].join(' ').toLowerCase()
    if (haystack.includes(keyword) || (groupId !== null && matchedGroupIds.has(groupId))) {
      deviceResults.push({ kind: 'device', item, groupId, groupName })
    }
  }
  return [...groupResults, ...deviceResults]
}
