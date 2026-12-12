// 现行查用清单的「准备 → 交付」两阶段流程。
//
// 第一次点导出：按当前数据准备清单，文件先不交到档案员手上。
// 准备期间档案员可以切到别的台账办结撤回、登记新渠道；回到本页再点导出（或「继续交付」）
// 时才真正落盘。交付瞬间重新比对数据指纹：若准备后被撤回/复核操作改变，
// 就只能作为「已失效、仅用于历史核对」交付，并给出一张可当场按当前数据重办的失效回执。

import { computed, ref } from 'vue'

import { downloadCsv } from './local-service'
import { onDataChanged, refreshFromStorage } from '@/data/local-store'
import {
  accessListRevision,
  buildAccessList,
  deliverPreparedAccessList,
  type AccessListSnapshot,
} from '@/domain/archive-review'

export type DeliveryPhase = 'idle' | 'prepared' | 'delivered'

const prepared = ref<AccessListSnapshot | null>(null)
const phase = ref<DeliveryPhase>('idle')
const message = ref('')
const receipt = ref<{ invalidated: boolean; rowCount: number; filename: string } | null>(null)
const liveCount = ref(0)
const changedSincePrepared = ref(false)
let bound = false

function refreshLive() {
  refreshFromStorage()
  liveCount.value = buildAccessList().rows.length
}

function bindLifecycle() {
  if (bound || typeof window === 'undefined') return
  bound = true
  onDataChanged(() => {
    refreshLive()
    if (phase.value === 'prepared' && prepared.value && accessListRevision() !== prepared.value.revision) {
      changedSincePrepared.value = true
      message.value = '清单准备后数据有变动，继续交付时会重新核对并标明是否仍现行'
    }
  })
}

/** 归档管理的导出入口：未准备先准备，已准备即交付。 */
export function exportCurrentAccessList(): void {
  bindLifecycle()
  refreshFromStorage()
  if (phase.value === 'prepared') {
    deliverPreparedList()
    return
  }
  receipt.value = null
  changedSincePrepared.value = false
  prepared.value = buildAccessList()
  phase.value = 'prepared'
  liveCount.value = prepared.value.rows.length
  message.value = `清单已准备完成（${prepared.value.rows.length} 行），文件尚未交付；可继续办理其他台账后再交付`
}

export function deliverPreparedList(): void {
  const snapshot = prepared.value
  if (!snapshot) {
    message.value = '请先准备清单'
    return
  }
  refreshFromStorage()
  const file = deliverPreparedAccessList(snapshot)
  downloadCsv(file.filename, file.content)
  prepared.value = null
  phase.value = 'delivered'
  changedSincePrepared.value = false
  receipt.value = { invalidated: file.invalidated, rowCount: file.rowCount, filename: file.filename }
  message.value = file.invalidated
    ? '清单在准备期间被撤回/复核操作改变，本次交付的是标明已失效、仅用于历史核对的原清单'
    : `本期现行查用清单已交付，共 ${file.rowCount} 行`
  refreshLive()
}

/** 失效回执上的「按当前数据重办」：用当前数据重新准备并立即交付。 */
export function redoAccessList(): void {
  bindLifecycle()
  refreshFromStorage()
  receipt.value = null
  prepared.value = buildAccessList()
  changedSincePrepared.value = false
  message.value = `已按当前数据重新准备（${prepared.value.rows.length} 行），正在交付…`
  deliverPreparedList()
}

/** 重新打开归档管理时清掉上一次的中间态。 */
export function resetAccessListDelivery(): void {
  prepared.value = null
  phase.value = 'idle'
  message.value = ''
  receipt.value = null
  changedSincePrepared.value = false
  refreshLive()
}

export function useAccessListDelivery() {
  bindLifecycle()
  refreshLive()
  return {
    prepared: computed(() => prepared.value),
    phase: computed(() => phase.value),
    message: computed(() => message.value),
    receipt: computed(() => receipt.value),
    liveCount: computed(() => liveCount.value),
    changedSincePrepared: computed(() => changedSincePrepared.value),
    exportCurrentAccessList,
    deliverPreparedList,
    redoAccessList,
  }
}
