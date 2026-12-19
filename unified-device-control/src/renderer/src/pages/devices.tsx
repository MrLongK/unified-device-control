import { useMemo, useRef, useState } from 'react'
import {
  Briefcase,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderPlus,
  Gamepad2,
  GripVertical,
  Headphones,
  Home,
  Keyboard,
  Layers,
  Mouse,
  Pencil,
  Search,
  Star,
  Trash2,
  X,
  Zap,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { CatalogActionResult, CatalogGroup, CatalogGroupIcon, DeviceShowcaseItem } from '@shared/contracts'
import { DeviceCard } from '../components/app/device-card'
import { Badge, StatusDot } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { IconButton } from '../components/ui/icon-button'
import { Input } from '../components/ui/input'
import {
  DEFAULT_GROUP_COLOR,
  DEFAULT_GROUP_ICON,
  DEVICE_NAME_MAX,
  GROUP_COLOR_OPTIONS,
  GROUP_ICON_OPTIONS,
  GROUP_NAME_MAX,
  UNGROUPED_ID,
  catalogGroupFor,
  customNameFor,
  displayNameFor,
  effectiveCollapsed,
  groupCount,
  searchCatalog,
  sortGroupDevices,
  type CatalogSearchResult,
} from '../lib/device-catalog'
import { DEVICE_CONNECTION_META } from '../lib/hub-view'
import { cn } from '../lib/utils'
import { useHubStore } from '../state/hub-store'
import { useI18n, translateMessage } from '../i18n'

const GROUP_ICONS: Record<CatalogGroupIcon, LucideIcon> = {
  folder: Folder,
  star: Star,
  gamepad: Gamepad2,
  briefcase: Briefcase,
  home: Home,
  mouse: Mouse,
  keyboard: Keyboard,
  headphones: Headphones,
  zap: Zap,
  layers: Layers,
}

interface GroupDialogState {
  mode: 'create' | 'edit'
  id?: string
  name: string
  icon: CatalogGroupIcon
  color: string
}

interface RenameDialogState {
  modelId: string
  deviceKey: string | null
  officialName: string
  value: string
}

interface MoveDialogState {
  modelId: string
  deviceKey: string | null
  name: string
  groupId: string | null
}

export function DevicesPage({ onOpenDevice }: { onOpenDevice: (deviceKey: string) => void }): React.JSX.Element {
  const {
    showcase,
    catalog,
    applyCatalog,
    setActiveDeviceKey,
    loading,
    error,
    actionError,
    busyHubId,
    openHub,
    openHubExternal,
  } = useHubStore()
  const { t } = useI18n()
  const api = window.deviceAPI
  const devices = useMemo(
    () => showcase.filter((item) => item.kind === 'mouse' || item.kind === 'keyboard'),
    [showcase],
  )
  const [keyword, setKeyword] = useState('')
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [groupDialog, setGroupDialog] = useState<GroupDialogState | null>(null)
  const [renameDialog, setRenameDialog] = useState<RenameDialogState | null>(null)
  const [moveDialog, setMoveDialog] = useState<MoveDialogState | null>(null)
  const [deleteGroup, setDeleteGroup] = useState<CatalogGroup | null>(null)
  const [dragGroup, setDragGroup] = useState<string | null>(null)
  const [dragDevice, setDragDevice] = useState<string | null>(null)
  const [highlight, setHighlight] = useState<{ modelId?: string; groupId?: string } | null>(null)
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({})
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({})

  const run = async (
    action: () => Promise<CatalogActionResult>,
    options: { silent?: boolean; success?: string } = {},
  ): Promise<CatalogActionResult | null> => {
    setBusy(true)
    try {
      const result = await action()
      applyCatalog(result.snapshot)
      if (!result.ok) setNotice({ ok: false, text: translateMessage(t, result.message) })
      else if (!options.silent) setNotice({ ok: true, text: options.success ?? translateMessage(t, result.message) })
      return result
    } catch (cause) {
      setNotice({ ok: false, text: translateMessage(t, cause instanceof Error ? cause.message : String(cause)) })
      return null
    } finally {
      setBusy(false)
    }
  }

  const trimmed = keyword.trim()
  const ungroupedLabel = t('devices.ungrouped')
  const results = useMemo(() => searchCatalog(devices, catalog, keyword, ungroupedLabel), [devices, catalog, keyword, ungroupedLabel])
  const ungroupedDevices = useMemo(() => sortGroupDevices(devices, catalog, null), [devices, catalog])
  const ungroupedCount = ungroupedDevices.length
  const groups = catalog?.groups ?? []
  const showUngrouped = ungroupedCount > 0 || groups.length === 0

  const openHubFor = (item: DeviceShowcaseItem): void => {
    if (!item.hubId) return
    setActiveDeviceKey(item.key)
    if (item.hubEmbedState === 'verified') void openHub(item.hubId)
    else void openHubExternal(item.hubId)
  }
  const toggleCollapse = (groupId: string, count: number): void => {
    const next = !effectiveCollapsed(catalog, groupId, count)
    void run(() => api.setCatalogGroupCollapsed({ id: groupId, collapsed: next }), { silent: true })
  }

  const locate = async (result: CatalogSearchResult): Promise<void> => {
    setKeyword('')
    const targetGroupId = result.kind === 'group' ? result.groupId : result.groupId ?? UNGROUPED_ID
    const count = targetGroupId === UNGROUPED_ID ? ungroupedCount : groupCount(devices, catalog, targetGroupId)
    if (catalog?.search.autoExpand && effectiveCollapsed(catalog, targetGroupId, count)) {
      const expanded = await run(
        () => api.setCatalogGroupCollapsed({ id: targetGroupId, collapsed: false }),
        { silent: true },
      )
      if (!expanded?.ok) return
    }
    if (result.kind === 'device') {
      const modelId = result.item.modelId
      setActiveDeviceKey(result.item.key)
      setHighlight({ modelId: modelId ?? undefined, groupId: targetGroupId })
      if (catalog?.search.autoOpen) {
        onOpenDevice(result.item.key)
        return
      }
      window.setTimeout(() => {
        const target = (modelId ? cardRefs.current[modelId] : null) ?? sectionRefs.current[targetGroupId]
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }, 80)
    } else {
      setHighlight({ groupId: targetGroupId })
      window.setTimeout(() => {
        sectionRefs.current[targetGroupId]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 80)
    }
    window.setTimeout(() => setHighlight(null), 2600)
  }

  /* ---------------- 拖拽：分组排序 / 设备移动与排序 ---------------- */

  const onGroupDragStart = (event: React.DragEvent, groupId: string): void => {
    event.stopPropagation()
    setDragGroup(groupId)
    setDragDevice(null)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', `group:${groupId}`)
  }

  const onDeviceDragStart = (event: React.DragEvent, modelId: string): void => {
    if (!modelId) return
    event.stopPropagation()
    setDragDevice(modelId)
    setDragGroup(null)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', `device:${modelId}`)
  }

  const draggedDevice = (event: React.DragEvent): string | null => {
    if (dragDevice) return dragDevice
    const raw = event.dataTransfer.getData('text/plain')
    return raw.startsWith('device:') ? raw.slice('device:'.length) : null
  }

  const draggedGroup = (event: React.DragEvent): string | null => {
    if (dragGroup) return dragGroup
    const raw = event.dataTransfer.getData('text/plain')
    return raw.startsWith('group:') ? raw.slice('group:'.length) : null
  }

  const dropOnGroup = (event: React.DragEvent, targetGroupId: string): void => {
    event.preventDefault()
    const deviceId = draggedDevice(event)
    if (deviceId) {
      const item = devices.find((entry) => entry.modelId === deviceId)
      setDragDevice(null)
      setDragGroup(null)
      if (!item) return
      const currentGroupId = catalogGroupFor(catalog, item.modelId)?.id ?? null
      const targetGid = targetGroupId === UNGROUPED_ID ? null : targetGroupId
      if (currentGroupId !== targetGid) {
        void run(
          () =>
            api.moveCatalogDevice({
              modelId: deviceId,
              deviceKey: item.deviceKey ?? null,
              groupId: targetGid,
            }),
          { success: t('message.catalog.deviceMoved') },
        )
      }
      return
    }
    const groupId = draggedGroup(event)
    setDragGroup(null)
    setDragDevice(null)
    if (!groupId || groupId === targetGroupId || targetGroupId === UNGROUPED_ID) return
    const ids = groups.map((group) => group.id)
    const from = ids.indexOf(groupId)
    const to = ids.indexOf(targetGroupId)
    if (from < 0 || to < 0) return
    const next = [...ids]
    next.splice(from, 1)
    next.splice(to, 0, groupId)
    void run(() => api.reorderCatalogGroups(next), { silent: true })
  }

  const dropOnCard = (event: React.DragEvent, targetModelId: string, targetGroupId: string): void => {
    event.preventDefault()
    event.stopPropagation()
    const deviceId = draggedDevice(event)
    setDragDevice(null)
    setDragGroup(null)
    if (!deviceId || !targetModelId || deviceId === targetModelId) return
    const dragged = devices.find((entry) => entry.modelId === deviceId)
    if (!dragged) return
    const currentGroupId = catalogGroupFor(catalog, dragged.modelId)?.id ?? null
    const targetGid = targetGroupId === UNGROUPED_ID ? null : targetGroupId
    if (currentGroupId === targetGid) {
      const list = sortGroupDevices(devices, catalog, targetGid)
        .map((entry) => entry.modelId)
        .filter((value): value is string => typeof value === 'string' && value.length > 0)
      const next = list.filter((modelId) => modelId !== deviceId)
      const at = next.indexOf(targetModelId)
      next.splice(at >= 0 ? at : next.length, 0, deviceId)
      void run(() => api.reorderCatalogDevices({ groupId: targetGid, orderedModelIds: next }), { silent: true })
    } else {
      void run(
        () =>
          api.moveCatalogDevice({
            modelId: deviceId,
            deviceKey: dragged.deviceKey ?? null,
            groupId: targetGid,
            beforeModelId: targetModelId,
          }),
        { success: t('message.catalog.deviceMoved') },
      )
    }
  }

  /* ---------------- 对话框提交 ---------------- */

  const submitGroup = async (): Promise<void> => {
    if (!groupDialog) return
    const name = groupDialog.name.trim()
    if (!name) return
    const result =
      groupDialog.mode === 'create'
        ? await run(() =>
            api.createCatalogGroup({ name, icon: groupDialog.icon, color: groupDialog.color }),
          )
        : await run(() =>
            api.updateCatalogGroup({
              id: groupDialog.id ?? '',
              name,
              icon: groupDialog.icon,
              color: groupDialog.color,
            }),
          )
    if (result?.ok) setGroupDialog(null)
  }

  const submitRename = async (): Promise<void> => {
    if (!renameDialog) return
    const name = renameDialog.value.trim()
    const result = await run(
      () =>
        api.setCatalogDeviceName({
          modelId: renameDialog.modelId,
          deviceKey: renameDialog.deviceKey,
          name,
        }),
      { success: name ? t('message.catalog.deviceRenamed') : t('message.catalog.deviceNameCleared') },
    )
    if (result?.ok) setRenameDialog(null)
  }

  const moveDeviceTo = async (groupId: string | null): Promise<void> => {
    if (!moveDialog) return
    const result = await run(
      () =>
        api.moveCatalogDevice({
          modelId: moveDialog.modelId,
          deviceKey: moveDialog.deviceKey,
          groupId,
        }),
      { success: t('message.catalog.deviceMoved') },
    )
    if (result?.ok) setMoveDialog(null)
  }

  const confirmDeleteGroup = async (): Promise<void> => {
    if (!deleteGroup) return
    const result = await run(() => api.deleteCatalogGroup(deleteGroup.id), {
      success: t('message.catalog.groupDeleted'),
    })
    if (result?.ok) setDeleteGroup(null)
  }

  /* ---------------- 渲染 ---------------- */

  const renderCards = (list: DeviceShowcaseItem[], groupId: string | null): React.JSX.Element => {
    const targetGroupKey = groupId ?? UNGROUPED_ID
    if (list.length === 0) {
      return (
        <div className="rounded-[16px] border border-dashed border-line bg-surface/30 px-4 py-8 text-center text-caption text-ink-3">
          {t('devices.emptyGroupHint')}
        </div>
      )
    }
    return (
      <div className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
        {list.map((item) => {
          const modelId = item.modelId ?? ''
          const officialName = item.displayName
          const customName = customNameFor(catalog, item.modelId)
          return (
            <div
              key={item.key}
              ref={(element) => {
                if (modelId) cardRefs.current[modelId] = element
              }}
              draggable={Boolean(modelId)}
              data-testid="device-card-wrapper"
              data-model-id={modelId}
              onDragStart={(event) => onDeviceDragStart(event, modelId)}
              onDragEnd={() => {
                setDragDevice(null)
                setDragGroup(null)
              }}
              onDragOver={(event) => {
                if (dragDevice && dragDevice !== modelId) event.preventDefault()
              }}
              onDrop={(event) => dropOnCard(event, modelId, targetGroupKey)}
              className={cn('min-w-0', dragDevice === modelId && 'opacity-50')}
            >
              <DeviceCard
                item={item}
                busy={Boolean(item.hubId && busyHubId === item.hubId)}
                displayName={displayNameFor(catalog, item.modelId, officialName)}
                officialName={officialName}
                highlighted={highlight?.modelId === modelId}
                onOpenCard={() => {
                  setActiveDeviceKey(item.key)
                  onOpenDevice(item.key)
                }}
                onOpenHub={() => openHubFor(item)}
                onRename={() =>
                  setRenameDialog({
                    modelId,
                    deviceKey: item.deviceKey,
                    officialName,
                    value: customName ?? '',
                  })
                }
                onMove={() =>
                  setMoveDialog({
                    modelId,
                    deviceKey: item.deviceKey,
                    name: displayNameFor(catalog, item.modelId, officialName),
                    groupId: catalogGroupFor(catalog, item.modelId)?.id ?? null,
                  })
                }
              />
            </div>
          )
        })}
      </div>
    )
  }

  const groupTone = (color: string): React.CSSProperties => ({
    backgroundColor: `${color}1a`,
    color,
  })

  return (
    <div className="mx-auto w-full max-w-[1360px] px-6 py-7 lg:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-ink-3">
            <span className="h-px w-5 bg-accent" />
            {t('devices.eyebrow')}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <h1 className="text-[30px] font-semibold tracking-[-0.035em] text-ink">{t('devices.title')}</h1>
            <span className="inline-flex items-center rounded-pill border border-line/80 bg-surface/60 px-2.5 py-1 text-[11px] text-ink-3">
              {t('devices.count', { count: devices.length })}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-[220px]">
            <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
            <Input
              className="h-[32px] pl-8 pr-8"
              placeholder={t('devices.searchPlaceholder')}
              aria-label={t('devices.searchLabel')}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
            {keyword.length > 0 && (
              <button
                type="button"
                aria-label={t('devices.clearSearch')}
                onClick={() => setKeyword('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-[6px] p-0.5 text-ink-3 hover:bg-surface-2 hover:text-ink"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() =>
              setGroupDialog({
                mode: 'create',
                name: '',
                icon: DEFAULT_GROUP_ICON,
                color: DEFAULT_GROUP_COLOR,
              })
            }
          >
            <FolderPlus className="size-3.5" aria-hidden />
            {t('devices.newGroup')}
          </Button>
        </div>
      </div>

      {(error || actionError || notice) && (
        <div
          className={cn(
            'mb-5 flex items-center justify-between gap-3 rounded-[14px] border px-4 py-2.5 text-caption',
            (error || actionError || !notice?.ok) && 'border-danger/25 bg-danger-soft text-danger',
            !error && !actionError && notice?.ok && 'border-success/25 bg-success-soft text-success',
          )}
        >
          <span>{translateMessage(t, error ?? actionError ?? notice?.text)}</span>
          {notice && (
            <button type="button" aria-label={t('devices.dismiss')} onClick={() => setNotice(null)} className="opacity-70 hover:opacity-100">
              <X className="size-3.5" />
            </button>
          )}
        </div>
      )}

      {trimmed.length > 0 ? (
        <div className="rounded-[16px] border border-line bg-surface p-2 shadow-card" data-testid="catalog-search-results">
          {results.length === 0 ? (
            <p className="px-3 py-3 text-caption text-ink-3">{t('devices.noMatch')}</p>
          ) : (
            <ul className="divide-y divide-line/60">
              {results.map((result) =>
                result.kind === 'group' ? (
                  <li key={`group-${result.groupId}`}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left hover:bg-surface-2"
                      onClick={() => {
                        void locate(result)
                      }}
                    >
                      <Folder className="size-4 shrink-0 text-ink-3" aria-hidden />
                      <span className="truncate text-caption font-medium text-ink">{result.name}</span>
                      <Badge tone="outline">{t('devices.groupBadge')}</Badge>
                      <span className="ml-auto shrink-0 text-[11px] text-ink-3">{t('devices.groupCount', { count: result.count })}</span>
                    </button>
                  </li>
                ) : (
                  <li key={`device-${result.item.key}`}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left hover:bg-surface-2"
                      onClick={() => {
                        void locate(result)
                      }}
                    >
                      <StatusDot tone={DEVICE_CONNECTION_META[result.item.connection].tone} />
                      <span className="truncate text-caption font-medium text-ink">
                        {displayNameFor(catalog, result.item.modelId, result.item.displayName)}
                      </span>
                      <span className="truncate text-[11px] text-ink-3">{result.item.brand}</span>
                      <span className="ml-auto shrink-0 text-[11px] text-ink-3">{result.groupName}</span>
                    </button>
                  </li>
                ),
              )}
            </ul>
          )}
        </div>
      ) : loading && devices.length === 0 ? (
        <div className="grid gap-5 md:grid-cols-2">
          {[0, 1].map((index) => (
            <div
              key={index}
              className="h-[430px] animate-pulse rounded-[22px] border border-line bg-surface-2/60 motion-reduce:animate-none"
            />
          ))}
        </div>
      ) : devices.length === 0 ? (
        <div className="rounded-[22px] border border-dashed border-line bg-surface/50 px-6 py-16 text-center">
          <p className="text-body font-medium text-ink">{t('devices.noDevicesTitle')}</p>
          <p className="mx-auto mt-2 max-w-[420px] text-caption leading-5 text-ink-3">
            {t('devices.noDevicesHint')}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {groups.map((group) => {
            const list = sortGroupDevices(devices, catalog, group.id)
            const collapsed = effectiveCollapsed(catalog, group.id, list.length)
            const Icon = GROUP_ICONS[group.icon]
            const isHighlighted = highlight?.groupId === group.id
            return (
              <section
                key={group.id}
                ref={(element) => {
                  sectionRefs.current[group.id] = element
                }}
                data-testid="device-group"
                data-group-id={group.id}
                data-group-name={group.name}
                onDragOver={(event) => {
                  if (dragDevice || dragGroup) event.preventDefault()
                }}
                onDrop={(event) => dropOnGroup(event, group.id)}
                className={cn(
                  'rounded-[18px] border border-line/60 bg-surface/30 p-3',
                  isHighlighted && 'border-accent/50 ring-2 ring-accent/30',
                  dragGroup === group.id && 'opacity-60',
                )}
              >
                <div
                  draggable
                  onDragStart={(event) => onGroupDragStart(event, group.id)}
                  onDragEnd={() => {
                    setDragGroup(null)
                    setDragDevice(null)
                  }}
                  className="flex items-center gap-2 rounded-[12px] px-2 py-1.5"
                >
                  <span className="cursor-grab text-ink-3" title={t('devices.dragGroupTitle')} aria-hidden>
                    <GripVertical className="size-4" />
                  </span>
                  <button
                    type="button"
                    aria-expanded={!collapsed}
                    aria-label={collapsed ? t('devices.groupExpandAria', { name: group.name }) : t('devices.groupCollapseAria', { name: group.name })}
                    onClick={() => toggleCollapse(group.id, list.length)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    {collapsed ? (
                      <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />
                    ) : (
                      <ChevronDown className="size-4 shrink-0 text-ink-3" aria-hidden />
                    )}
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-[8px]" style={groupTone(group.color)}>
                      <Icon className="size-3.5" aria-hidden />
                    </span>
                    <span className="truncate text-body font-medium text-ink">{group.name}</span>
                    <span className="tabular shrink-0 text-[11px] text-ink-3">{list.length}</span>
                  </button>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <IconButton
                      aria-label={t('devices.groupEditAria', { name: group.name })}
                      title={t('devices.editGroupTitle')}
                      onClick={() =>
                        setGroupDialog({
                          mode: 'edit',
                          id: group.id,
                          name: group.name,
                          icon: group.icon,
                          color: group.color,
                        })
                      }
                    >
                      <Pencil className="size-3.5" />
                    </IconButton>
                    <IconButton
                      aria-label={t('devices.groupDeleteAria', { name: group.name })}
                      title={t('devices.deleteGroupTitle')}
                      tone="danger"
                      onClick={() => setDeleteGroup(group)}
                    >
                      <Trash2 className="size-3.5" />
                    </IconButton>
                  </div>
                </div>
                {!collapsed && <div className="mt-3">{renderCards(list, group.id)}</div>}
              </section>
            )
          })}

          {showUngrouped && (
            <section
              ref={(element) => {
                sectionRefs.current[UNGROUPED_ID] = element
              }}
              data-testid="device-group-ungrouped"
              data-group-name={ungroupedLabel}
              onDragOver={(event) => {
                if (dragDevice || dragGroup) event.preventDefault()
              }}
              onDrop={(event) => dropOnGroup(event, UNGROUPED_ID)}
              className={cn(
                'rounded-[18px] border border-line/60 bg-surface/30 p-3',
                highlight?.groupId === UNGROUPED_ID && 'border-accent/50 ring-2 ring-accent/30',
              )}
            >
              <div className="flex items-center gap-2 rounded-[12px] px-2 py-1.5">
                <span className="w-4" aria-hidden />
                <button
                  type="button"
                  aria-expanded={!effectiveCollapsed(catalog, UNGROUPED_ID, ungroupedCount)}
                  aria-label={t('devices.ungroupedToggle')}
                  onClick={() => toggleCollapse(UNGROUPED_ID, ungroupedCount)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  {effectiveCollapsed(catalog, UNGROUPED_ID, ungroupedCount) ? (
                    <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />
                  ) : (
                    <ChevronDown className="size-4 shrink-0 text-ink-3" aria-hidden />
                  )}
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-[8px]" style={groupTone(DEFAULT_GROUP_COLOR)}>
                    <Folder className="size-3.5" aria-hidden />
                  </span>
                  <span className="truncate text-body font-medium text-ink">{ungroupedLabel}</span>
                  <span className="tabular shrink-0 text-[11px] text-ink-3">{ungroupedCount}</span>
                </button>
              </div>
              {!effectiveCollapsed(catalog, UNGROUPED_ID, ungroupedCount) && (
                <div className="mt-3">{renderCards(ungroupedDevices, null)}</div>
              )}
            </section>
          )}
        </div>
      )}

      {/* 新建/编辑分组 */}
      <Dialog open={groupDialog !== null} onOpenChange={(open) => !open && setGroupDialog(null)}>
        <DialogContent>
          <DialogTitle>{groupDialog?.mode === 'create' ? t('devices.newGroupTitle') : t('devices.editGroupTitle')}</DialogTitle>
          <DialogDescription>
            {groupDialog?.mode === 'create' ? t('devices.newGroupDesc') : t('devices.editGroupDesc')}
          </DialogDescription>
          <Input
            className="mt-4"
            autoFocus
            maxLength={GROUP_NAME_MAX}
            placeholder={t('devices.groupNamePlaceholder')}
            value={groupDialog?.name ?? ''}
            onChange={(event) =>
              setGroupDialog((current) => (current ? { ...current, name: event.target.value } : current))
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void submitGroup()
              }
            }}
          />
          <p className="mt-4 text-caption text-ink-3">{t('devices.iconLabel')}</p>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={t('devices.groupIconGroup')}>
            {GROUP_ICON_OPTIONS.map((option) => {
              const OptionIcon = GROUP_ICONS[option.id]
              const selected = groupDialog?.icon === option.id
              return (
                <button
                  key={option.id}
                  type="button"
                  title={t(option.labelKey)}
                  aria-label={t(option.labelKey)}
                  aria-pressed={selected}
                  onClick={() =>
                    setGroupDialog((current) => (current ? { ...current, icon: option.id } : current))
                  }
                  className={cn(
                    'flex size-9 items-center justify-center rounded-[10px] border transition-colors',
                    selected ? 'border-accent/50 bg-accent-soft text-accent-ink' : 'border-line bg-surface-2/60 text-ink-2 hover:border-line-strong',
                  )}
                >
                  <OptionIcon className="size-4" aria-hidden />
                </button>
              )
            })}
          </div>
          <p className="mt-4 text-caption text-ink-3">{t('devices.colorLabel')}</p>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={t('devices.groupColorGroup')}>
            {GROUP_COLOR_OPTIONS.map((color) => {
              const selected = groupDialog?.color === color
              return (
                <button
                  key={color}
                  type="button"
                  aria-label={t('devices.colorAria', { color })}
                  aria-pressed={selected}
                  onClick={() =>
                    setGroupDialog((current) => (current ? { ...current, color } : current))
                  }
                  className={cn(
                    'size-7 rounded-full border-2 transition-transform',
                    selected ? 'scale-110 border-ink' : 'border-transparent hover:scale-105',
                  )}
                  style={{ backgroundColor: color }}
                />
              )
            })}
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setGroupDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={busy || !groupDialog?.name.trim()}
              onClick={() => {
                void submitGroup()
              }}
            >
              {t('common.save')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* 重命名设备 */}
      <Dialog open={renameDialog !== null} onOpenChange={(open) => !open && setRenameDialog(null)}>
        <DialogContent>
          <DialogTitle>{t('devices.renameDeviceTitle')}</DialogTitle>
          <DialogDescription>
            {t('devices.renameDeviceDesc', { official: renameDialog?.officialName ?? '' })}
          </DialogDescription>
          <Input
            className="mt-4"
            autoFocus
            maxLength={DEVICE_NAME_MAX}
            placeholder={renameDialog?.officialName ?? t('devices.deviceNamePlaceholder')}
            value={renameDialog?.value ?? ''}
            onChange={(event) =>
              setRenameDialog((current) => (current ? { ...current, value: event.target.value } : current))
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void submitRename()
              }
            }}
          />
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setRenameDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button type="button" size="sm" variant="primary" disabled={busy} onClick={() => { void submitRename() }}>
              {t('common.save')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* 移动到分组 */}
      <Dialog open={moveDialog !== null} onOpenChange={(open) => !open && setMoveDialog(null)}>
        <DialogContent>
          <DialogTitle>{t('devices.moveToGroupTitle')}</DialogTitle>
          <DialogDescription>{moveDialog?.name}</DialogDescription>
          <div className="mt-4 space-y-1.5">
            {[...groups, { id: UNGROUPED_ID, name: ungroupedLabel, icon: 'folder' as const, color: DEFAULT_GROUP_COLOR, collapsed: null, createdAt: '', updatedAt: '' }].map((group) => {
              const Icon = GROUP_ICONS[group.icon]
              const targetId = group.id === UNGROUPED_ID ? null : group.id
              const active = (moveDialog?.groupId ?? null) === targetId
              return (
                <button
                  key={group.id}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void moveDeviceTo(targetId)
                  }}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-[10px] border px-3 py-2 text-left text-caption transition-colors',
                    active ? 'border-accent/50 bg-accent-soft text-accent-ink' : 'border-line bg-surface-2/50 text-ink-2 hover:border-line-strong',
                  )}
                >
                  <span className="flex size-6 items-center justify-center rounded-[8px]" style={groupTone(group.color)}>
                    <Icon className="size-3.5" aria-hidden />
                  </span>
                  <span className="truncate">{group.name}</span>
                  {active && <Badge tone="success" className="ml-auto">{t('devices.currentBadge')}</Badge>}
                </button>
              )
            })}
          </div>
          <div className="mt-4 flex justify-end">
            <Button type="button" size="sm" variant="ghost" onClick={() => setMoveDialog(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* 删除分组确认 */}
      <Dialog open={deleteGroup !== null} onOpenChange={(open) => !open && setDeleteGroup(null)}>
        <DialogContent>
          <DialogTitle>{t('devices.deleteGroupTitle')}</DialogTitle>
          <DialogDescription>
            {t('devices.deleteGroupDesc', { name: deleteGroup?.name ?? '', group: ungroupedLabel })}
          </DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setDeleteGroup(null)}>
              {t('common.cancel')}
            </Button>
            <Button type="button" size="sm" variant="danger" disabled={busy} onClick={() => { void confirmDeleteGroup() }}>
              {t('common.delete')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
