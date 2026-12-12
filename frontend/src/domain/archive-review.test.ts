import { beforeAll, describe, expect, it } from 'vitest'

import { SEED_ROWS } from '@/data/seed'
import { listRows, resetRows, saveRows } from '@/data/local-store'
import { runAction } from '@/api/local-service'
import { updatePublishAfterRetract } from './cross-module'
import { runPublicationOperation } from './publication-workflow'
import {
  APPROVE,
  REVIEW_STORE,
  STOP,
  accessListRevision,
  archiveConfirmationsFor,
  buildAccessList,
  deliverPreparedAccessList,
  effectivePublishes,
  listArchiveReviewGroups,
  saveArchiveReview,
  signBasisFor,
} from './archive-review'

const FIRST = 'GB-2026-09-01'
const SECOND = 'GB-2026-09-02'

function publishRow(code: string, mark: string): ReturnType<typeof listRows>[number] {
  const row = listRows('publish').find(
    (item) => String(item['公报编号']) === code && String(item['发布标识']) === mark,
  )
  if (!row) throw new Error(`找不到 ${code} / ${mark}`)
  return row
}

function resetAll() {
  for (const key of Object.keys(SEED_ROWS)) resetRows(key)
  saveRows(REVIEW_STORE, [])
}

function review(publishId: number, decision: typeof APPROVE | typeof STOP) {
  return saveArchiveReview({ publishId, decision, reviewer: '档案员' })
}

describe('归档复核 / 现行查用', () => {
  beforeAll(() => {
    resetAll()
  })

  it('归档台账能看到两份当期公报和各自的原签发依据', () => {
    const groups = listArchiveReviewGroups()
    const codes = groups.map((group) => group.code)
    expect(codes).toContain(FIRST)
    expect(codes).toContain(SECOND)
    expect(signBasisFor(FIRST)).toMatchObject({ signer: '刘局长', signDate: '2026-09-05', approved: true })
    expect(signBasisFor(SECOND)).toMatchObject({ signer: '陈局长', signDate: '2026-09-06', approved: false })
  })

  it('未补签前只能停止现行查用，且记录原签发人和签发日期', () => {
    const published = publishRow(SECOND, 'PUB-2026-09-02-WEB')
    expect(review(Number(published.id), APPROVE).ok).toBe(false)
    const result = review(Number(published.id), STOP)
    expect(result.ok).toBe(true)
    const decision = listRows(REVIEW_STORE).find((row) => Number(row['发布登记ID']) === Number(published.id))
    expect(decision).toMatchObject({
      '复核结论': STOP,
      '发布渠道': '市政务服务中心公告栏',
      '签发人': '陈局长',
      '签发日期': '2026-09-06',
    })
    expect(buildAccessList().rows.map((row) => row.code)).not.toContain(SECOND)
  })

  it('归档后补签，再复核即可核准现行查用', () => {
    const pending = listRows('approval').find((row) => String(row['文稿编号']) === SECOND)
    expect(pending?.status).toBe('待审读')
    const signed = runPublicationOperation(SECOND, 'sign', Number(pending?.id))
    expect(signed.ok).toBe(true)
    const published = publishRow(SECOND, 'PUB-2026-09-02-WEB')
    expect(review(Number(published.id), APPROVE).ok).toBe(true)
    const listed = buildAccessList().rows.find((row) => row.code === SECOND)
    expect(listed).toMatchObject({ channel: '市政务服务中心公告栏', signer: '陈局长', signDate: '2026-09-06' })
  })

  it('发布登记能查到「哪一条刊本获得了档案员确认」', () => {
    const confirmations = archiveConfirmationsFor(SECOND)
    expect(confirmations).toHaveLength(1)
    expect(confirmations[0]).toMatchObject({
      publishMark: 'PUB-2026-09-02-WEB',
      channel: '市政务服务中心公告栏',
      state: '已核准现行查用',
    })
  })

  it('保存决定前的清单不含未核准的公报，保存后才列出获准渠道', () => {
    const before = buildAccessList().rows.map((row) => row.code)
    expect(before).not.toContain(FIRST)
    const published = publishRow(FIRST, 'PUB-2026-09-01-WEB')
    expect(review(Number(published.id), APPROVE).ok).toBe(true)
    const after = buildAccessList().rows.find((row) => row.code === FIRST)
    expect(after).toMatchObject({ channel: '市政府公报官网', publishMark: 'PUB-2026-09-01-WEB' })
  })
})

describe('清单交接期间原渠道被撤回', () => {
  beforeAll(() => {
    resetAll()
    const pending = listRows('approval').find((row) => String(row['文稿编号']) === SECOND)
    expect(runPublicationOperation(SECOND, 'sign', Number(pending?.id)).ok).toBe(true)
    const published = publishRow(FIRST, 'PUB-2026-09-01-WEB')
    expect(review(Number(published.id), APPROVE).ok).toBe(true)
    const second = publishRow(SECOND, 'PUB-2026-09-02-WEB')
    expect(review(Number(second.id), APPROVE).ok).toBe(true)
  })

  it('准备后撤回原渠道，交付时清单标为已失效仅用于历史核对', () => {
    const snapshot = buildAccessList()
    expect(snapshot.rows.map((row) => row.code)).toContain(FIRST)

    // 另一位编辑从已就绪的撤回更正台账办结撤回，并登记了新渠道
    const retractId = Number(listRows('retract').find((row) => String(row['更正事项']) === FIRST)?.id)
    expect(retractId).toBeTruthy()
    expect(runAction('retract', retractId, '提交更正').ok).toBe(true)
    expect(updatePublishAfterRetract(retractId).ok).toBe(true)

    const file = deliverPreparedAccessList(snapshot)
    expect(file.invalidated).toBe(true)
    expect(file.filename).toContain('已失效')
    expect(file.content).toContain(FIRST)
    expect(file.content).toContain('仅用于历史核对')
  })

  it('原渠道撤回后，原查用决定退出清单；重新准备后清单不含该公报', () => {
    const codes = buildAccessList().rows.map((row) => row.code)
    expect(codes).not.toContain(FIRST)
    expect(codes).toContain(SECOND)
  })

  it('新渠道虽有效，也不能沿用原渠道的查用决定', () => {
    const original = publishRow(FIRST, 'PUB-2026-09-01-WEB')
    expect(original.status).toBe('已撤回')

    // 编辑登记替代刊本并核准
    const publishMetaStatuses = '已核准'
    const rows = listRows('publish')
    const newId = Math.max(0, ...rows.map((row) => Number(row.id))) + 1
    saveRows('publish', [
      ...rows,
      {
        id: newId,
        status: '拟稿',
        pending: true,
        abnormal: false,
        '公报编号': FIRST,
        '发布日期': '2026-09-20',
        '发布渠道': '市政府公报移动端',
        '发布标识': 'PUB-2026-09-01-APP',
        '经手编辑': '周编辑',
        '登记日期': '2026-09-20',
        '备注': '替代刊本',
      },
    ])
    expect(runAction('publish', newId, '登记发布').ok).toBe(true)
    expect(listRows('publish').find((row) => Number(row.id) === newId)?.status).toBe(publishMetaStatuses)

    // 新渠道有效，但没有自己的复核决定
    expect(effectivePublishes(FIRST).map((row) => Number(row.id))).toContain(newId)
    expect(buildAccessList().rows.map((row) => row.code)).not.toContain(FIRST)

    // 核准新渠道后才纳入替代刊本
    expect(review(newId, APPROVE).ok).toBe(true)
    const listed = buildAccessList().rows.find((row) => row.code === FIRST)
    expect(listed).toMatchObject({
      channel: '市政府公报移动端',
      publishMark: 'PUB-2026-09-01-APP',
      editionRole: '替代刊本',
    })
  })

  it('台账保留原渠道决定与历史签发依据，另有新渠道决定', () => {
    const group = listArchiveReviewGroups().find((item) => item.code === FIRST)
    expect(group?.basis).toMatchObject({ signer: '刘局长', signDate: '2026-09-05' })
    const original = group?.editions.find((item) => item.channel === '市政府公报官网')
    const replacement = group?.editions.find((item) => item.channel === '市政府公报移动端')
    expect(original?.state).toBe('已失效（原发布渠道已撤回）')
    expect(original?.review?.['发布渠道']).toBe('市政府公报官网')
    expect(replacement?.state).toBe('已核准现行查用')
    expect(replacement?.review?.['复核结论']).toBe(APPROVE)
  })

  it('清单指纹随发布/复核变化，刷新后与最新有效渠道决定一致', () => {
    const revision = accessListRevision()
    const snapshot = buildAccessList()
    const again = buildAccessList()
    expect(deliverPreparedAccessList(snapshot).invalidated).toBe(false)
    expect(again.revision).toBe(revision)
    expect(again.rows.find((row) => row.code === FIRST)?.channel).toBe('市政府公报移动端')
  })
})
