// 归档复核：档案员办结历史核对，并给出该刊本能否作为现行发布依据的查用决定。
//
// 一条查用决定绑定「某一刊本」（发布登记行），而不是只绑公报编号：
// 公报换渠道重新发布后，新刊本必须单独复核，不能沿用原渠道的决定。

import type { ActionResult, EntryRow } from '@/data/types'
import { listRows, refreshFromStorage, updateRows } from '@/data/local-store'

/** 查用决定数据独立存放，不占用工作台通用模块的增删改入口。 */
export const REVIEW_STORE = 'archive-review'

export const APPROVE = '核准现行查用'
export const STOP = '停止现行查用'
export type ReviewDecision = typeof APPROVE | typeof STOP

export type ReviewState =
  | '未复核'
  | '已核准现行查用'
  | '已停止现行查用'
  | '已失效（原发布渠道已撤回）'

export interface SignBasis {
  approval: EntryRow | null
  signer: string
  signDate: string
  approvalCode: string
  approved: boolean
}

export interface EditionView {
  publish: EntryRow
  publishId: number
  code: string
  channel: string
  publishMark: string
  effective: boolean
  review: EntryRow | null
  state: ReviewState
}

export interface ArchiveReviewGroup {
  code: string
  archive: EntryRow | null
  basis: SignBasis
  editions: EditionView[]
  effectiveChannels: string[]
}

export interface AccessListRow {
  code: string
  publishId: number
  publishMark: string
  channel: string
  signer: string
  signDate: string
  reviewer: string
  reviewDate: string
  editionRole: string
}

export interface AccessListSnapshot {
  generatedAt: string
  revision: string
  rows: AccessListRow[]
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

function simpleHash(input: string): string {
  let hash = 0
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) - hash) + input.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash).toString(16).padStart(8, '0')
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function publishCode(row: EntryRow): string {
  return text(row['公报编号'])
}

function publishId(row: EntryRow): number {
  return Number(row.id)
}

/** 发布登记行是否仍是有效发布渠道。 */
export function isEffectivePublish(row: EntryRow | undefined | null): boolean {
  return Boolean(row) && row!.status === '已核准' && !row!.abnormal
}

export function allPublishes(code: string): EntryRow[] {
  return listRows('publish')
    .filter((row) => publishCode(row) === code)
    .sort((a, b) => Number(a.id) - Number(b.id))
}

export function effectivePublishes(code: string): EntryRow[] {
  return allPublishes(code).filter(isEffectivePublish)
}

/** 归档记录按档案标识里的公报编号匹配，兼容「公报-编号」「ARCH-编号」两种写法。 */
export function archiveForCode(code: string): EntryRow | null {
  if (!code) return null
  const rows = listRows('archive').filter((row) => row.status !== '已撤回')
  return rows.find((row) => text(row['档案标识']) === `公报-${code}`)
    ?? rows.find((row) => text(row['档案标识']) === `ARCH-${code}`)
    ?? rows.find((row) => text(row['档案标识']).includes(code))
    ?? null
}

/** 从全量数据里反推归档记录对应的公报编号：取最长的匹配，避免短编号误配长编号。 */
function codeForArchive(archive: EntryRow): string {
  const mark = text(archive['档案标识'])
  const known = new Set<string>()
  for (const row of listRows('publish')) {
    const code = publishCode(row)
    if (code) known.add(code)
  }
  for (const row of listRows('article')) {
    const code = text(row['公报编号'])
    if (code) known.add(code)
  }
  const matched = [...known]
    .filter((code) => mark.includes(code))
    .sort((a, b) => b.length - a.length)[0]
  return matched ?? mark.replace(/^公报-/, '').replace(/^ARCH-/, '')
}

/**
 * 原签发依据：优先取已核准且未标异常的审签记录；
 * 补签完成后才会出现这样的记录，补签前只能做停止查用的历史核对。
 */
export function signBasisFor(code: string): SignBasis {
  const approvals = listRows('approval')
    .filter((row) => text(row['文稿编号']) === code && row.status !== '已撤回')
    .sort((a, b) => {
      const da = text(a['签发日期'])
      const db = text(b['签发日期'])
      if (da !== db) return da.localeCompare(db)
      return Number(a.id) - Number(b.id)
    })
  const approved = approvals.find((row) => row.status === '已核准' && !row.abnormal)
  const chosen = approved ?? approvals[0] ?? null
  return {
    approval: chosen,
    signer: text(chosen?.['签发人']),
    signDate: text(chosen?.['签发日期']),
    approvalCode: text(chosen?.['审签标识']),
    approved: Boolean(approved),
  }
}

export function listReviews(): EntryRow[] {
  return listRows(REVIEW_STORE)
    .slice()
    .sort((a, b) => Number(a.id) - Number(b.id))
}

export function reviewForPublish(publishIdValue: number): EntryRow | null {
  const rows = listRows(REVIEW_STORE).filter(
    (row) => Number(row['发布登记ID']) === publishIdValue,
  )
  // 同一刊本只保留最近一次复核；旧记录仍留在数据里，但状态以最新一次为准
  return rows.length ? rows[rows.length - 1] : null
}

export function reviewDecision(review: EntryRow | null): string {
  return text(review?.['复核结论'])
}

/**
 * 决定当前是否还能作为现行查用依据。
 * 已记录「停止现行查用」的，即使渠道随后被撤回也保留停止结论；
 * 已核准的刊本一旦原渠道被撤回，则显示为失效，不能继续作为现行依据。
 */
export function reviewState(review: EntryRow | null, publish: EntryRow | null): ReviewState {
  if (review && reviewDecision(review) === STOP) return '已停止现行查用'
  if (!publish || !isEffectivePublish(publish)) return '已失效（原发布渠道已撤回）'
  if (!review) return '未复核'
  return '已核准现行查用'
}

function editionView(publish: EntryRow): EditionView {
  const review = reviewForPublish(publishId(publish))
  return {
    publish,
    publishId: publishId(publish),
    code: publishCode(publish),
    channel: text(publish['发布渠道']),
    publishMark: text(publish['发布标识']) || `PUB-${publish.id}`,
    effective: isEffectivePublish(publish),
    review,
    state: reviewState(review, publish),
  }
}

/** 归档台账里每条归档记录对应的复核视图：原签发依据 + 各刊本的决定。 */
export function listArchiveReviewGroups(): ArchiveReviewGroup[] {
  refreshFromStorage()
  const archives = listRows('archive').filter((row) => row.status === '已核准')
  const codes: string[] = []
  const archiveByCode = new Map<string, EntryRow>()
  for (const archive of archives) {
    const code = codeForArchive(archive)
    if (!code || archiveByCode.has(code)) continue
    // 只复核已发布并归档的公报；没有发布登记的归档记录不进复核台账
    if (!allPublishes(code).length) continue
    archiveByCode.set(code, archive)
    codes.push(code)
  }
  // 没有归档记录的公报不进入台账
  return codes.map((code) => {
    const editions = allPublishes(code)
      .map(editionView)
      .sort((a, b) => {
        if (a.effective !== b.effective) return a.effective ? -1 : 1
        return b.publishId - a.publishId
      })
    return {
      code,
      archive: archiveByCode.get(code) ?? null,
      basis: signBasisFor(code),
      editions,
      effectiveChannels: editions.filter((item) => item.effective).map((item) => item.channel),
    }
  })
}

export interface SaveReviewInput {
  publishId: number
  decision: ReviewDecision
  reviewer: string
  note?: string
}

/**
 * 归档复核决定按刊本保存：发布的刊本改变（如原渠道被撤回）后，原决定仍留在台账里，
 * 但状态会显示为「已失效」。再次复核写新记录，旧记录保留，便于追溯原签发依据。
 */
export function saveArchiveReview(input: SaveReviewInput): ActionResult {
  refreshFromStorage()
  const reviewer = text(input.reviewer)
  if (!reviewer) {
    return { ok: false, message: '请填写档案员' }
  }
  const publish = listRows('publish').find((row) => Number(row.id) === Number(input.publishId))
  if (!publish) {
    return { ok: false, message: `没有找到编号为 ${input.publishId} 的发布登记` }
  }
  const code = publishCode(publish)
  const archive = archiveForCode(code)
  if (!archive || archive.status !== '已核准') {
    return { ok: false, message: `公报 ${code} 尚无已核准的归档记录，不能办理归档复核` }
  }
  const basis = signBasisFor(code)
  if (!basis.approval || !basis.signer || !basis.signDate) {
    return { ok: false, message: `公报 ${code} 缺少原签发人和签发日期，无法完成历史核对` }
  }
  const decision: ReviewDecision = input.decision === STOP ? STOP : APPROVE
  // 保存的「发布渠道」取自该刊本自身，渠道变更后旧决定不能套到新刊本上。
  const channel = text(publish['发布渠道'])
  if (decision === APPROVE) {
    if (!basis.approved) {
      return { ok: false, message: `公报 ${code} 尚无已核准的签发依据，请先补签后再核准现行查用` }
    }
    if (!isEffectivePublish(publish)) {
      return { ok: false, message: `刊本 ${text(publish['发布标识']) || input.publishId} 的发布渠道已失效，不能核准现行查用` }
    }
    if (!channel) {
      return { ok: false, message: '该刊本缺少发布渠道，不能保存查用决定' }
    }
  }

  const rows = listRows(REVIEW_STORE)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const record: EntryRow = {
    id,
    status: decision,
    pending: false,
    abnormal: decision === STOP,
    '公报编号': code,
    '发布登记ID': Number(input.publishId),
    '发布标识': text(publish['发布标识']),
    '发布渠道': channel,
    '签发人': basis.signer,
    '签发日期': basis.signDate,
    '审签标识': basis.approvalCode,
    '复核结论': decision,
    '核对依据': `原签发人 ${basis.signer}，签发日期 ${basis.signDate}`,
    '档案员': reviewer,
    '复核日期': today(),
    '备注': text(input.note),
  }
  // 只追加，不覆盖历史复核记录：原渠道的决定要留给台账追溯。
  // 用 updateRows 在最新数据上追加，避免覆盖别的标签页刚写入的记录。
  updateRows(REVIEW_STORE, (current) => [...current, record])
  return {
    ok: true,
    message: `已办结 ${code} 的历史核对：${decision}（渠道：${channel || '—'}）`,
  }
}

/** 单条发布登记行的档案员确认状态，供发布登记台账标出。 */
export function archiveReviewStateFor(publish: EntryRow): { state: ReviewState; reviewer: string; reviewDate: string } {
  const review = reviewForPublish(publishId(publish))
  return {
    state: reviewState(review, publish),
    reviewer: text(review?.['档案员']),
    reviewDate: text(review?.['复核日期']),
  }
}

/** 刊本已获得的档案员确认，供发布登记/签发人查询。 */
export function archiveConfirmationsFor(code: string): {
  publishId: number
  publishMark: string
  channel: string
  state: ReviewState
  reviewer: string
  reviewDate: string
}[] {
  return allPublishes(code).map((publish) => {
    const view = editionView(publish)
    return {
      publishId: view.publishId,
      publishMark: view.publishMark,
      channel: view.channel,
      state: view.state,
      reviewer: text(view.review?.['档案员']),
      reviewDate: text(view.review?.['复核日期']),
    }
  })
}

// ===== 本期现行查用清单 =====

/** 与现行清单相关的数据指纹：发布登记、归档、复核决定任一变化都应让已准备的清单失效。 */
export function accessListRevision(): string {
  refreshFromStorage()
  const publishes = listRows('publish')
    .map((row) => [
      Number(row.id),
      publishCode(row),
      text(row['发布标识']),
      text(row['发布渠道']),
      row.status,
      Boolean(row.abnormal),
    ])
    .sort((a, b) => Number(a[0]) - Number(b[0]))
  const reviews = listRows(REVIEW_STORE)
    .map((row) => [
      Number(row.id),
      Number(row['发布登记ID']),
      text(row['复核结论']),
      text(row['发布渠道']),
      text(row['档案员']),
      text(row['复核日期']),
    ])
    .sort((a, b) => Number(a[0]) - Number(b[0]))
  const archives = listRows('archive')
    .map((row) => [Number(row.id), text(row['档案标识']), row.status])
    .sort((a, b) => Number(a[0]) - Number(b[0]))
  return simpleHash(JSON.stringify([publishes, reviews, archives]))
}

/**
 * 构建现行查用清单：只收录「仍有效发布的刊本」且「该刊本自身已核准现行查用」。
 * 旧渠道被撤回后其决定自动退出清单；新渠道没单独复核也不会因编号相同而被收录。
 */
export function buildAccessList(): AccessListSnapshot {
  refreshFromStorage()
  const rows: AccessListRow[] = []
  const seenCodes = new Set<string>()
  for (const publish of listRows('publish')) {
    const code = publishCode(publish)
    if (!code || !isEffectivePublish(publish)) continue
    const archived = archiveForCode(code)
    if (!archived || archived.status !== '已核准') continue
    const review = reviewForPublish(publishId(publish))
    if (!review || reviewDecision(review) !== APPROVE) continue
    const basis = signBasisFor(code)
    seenCodes.add(code)
    const retractedBefore = listRows('publish').some(
      (other) => publishCode(other) === code && Number(other.id) < Number(publish.id) && !isEffectivePublish(other),
    )
    rows.push({
      code,
      publishId: publishId(publish),
      publishMark: text(publish['发布标识']) || `PUB-${publish.id}`,
      channel: text(publish['发布渠道']),
      signer: text(review['签发人']) || basis.signer,
      signDate: text(review['签发日期']) || basis.signDate,
      reviewer: text(review['档案员']),
      reviewDate: text(review['复核日期']),
      editionRole: retractedBefore ? '替代刊本' : '原刊本',
    })
  }
  rows.sort((a, b) => {
    if (a.code !== b.code) return a.code.localeCompare(b.code)
    return a.publishId - b.publishId
  })
  return {
    generatedAt: new Date().toISOString(),
    revision: accessListRevision(),
    rows,
  }
}

export interface AccessListCsv {
  filename: string
  content: string
  rowCount: number
  invalidated: boolean
}

function csvCell(value: unknown): string {
  let valueText = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(valueText)) valueText = `'${valueText}`
  return `"${valueText.replace(/"/g, '""')}"`
}

/** 清单交接前重新比对指纹；若期间发布/复核发生变化，则只能作为历史核对材料。 */
export function deliverPreparedAccessList(snapshot: AccessListSnapshot): AccessListCsv {
  const current = accessListRevision()
  const invalidated = current !== snapshot.revision
  const state = invalidated ? '已失效（仅用于历史核对）' : '现行'
  const header = ['清单状态', '公报编号', '发布标识', '发布渠道', '签发人', '签发日期', '刊本身份', '档案员', '复核日期']
  const lines = [header.map(csvCell).join(',')]
  for (const row of snapshot.rows) {
    lines.push([
      state,
      row.code,
      row.publishMark,
      row.channel,
      row.signer,
      row.signDate,
      row.editionRole,
      row.reviewer,
      row.reviewDate,
    ].map(csvCell).join(','))
  }
  const base = '本期现行查用清单'
  return {
    filename: invalidated ? `${base}-已失效.csv` : `${base}.csv`,
    content: `﻿${lines.join('\n')}`,
    rowCount: snapshot.rows.length,
    invalidated,
  }
}
