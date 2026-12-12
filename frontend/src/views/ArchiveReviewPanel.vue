<template>
  <section class="review-panel" data-testid="archive-review-panel">
    <header class="review-head">
      <div>
        <h3>归档复核</h3>
        <p class="review-desc">
          按原签发人和签发日期办结历史核对，并给出该刊本能否作为现行发布依据的查用决定。
          一个刊本一份决定，换渠道重新发布后需另行复核。
        </p>
      </div>
      <label class="reviewer-field">
        <span>档案员</span>
        <input v-model="reviewer" data-testid="reviewer" placeholder="填写档案员" />
      </label>
    </header>

    <p class="review-message" role="status" data-testid="review-message">{{ message }}</p>
    <p v-if="error" class="error-text" data-testid="review-error">{{ error }}</p>

    <article
      v-for="group in groups"
      :key="group.code"
      class="review-group"
      :data-testid="`review-group-${group.code}`"
    >
      <h4>
        <span class="review-code">{{ group.code }}</span>
        <span v-if="group.archive" class="review-archive">
          归档 {{ group.archive['归档日期'] }} · {{ group.archive['保存份数'] }} 份 · {{ group.archive['档案位置'] }}
        </span>
      </h4>
      <p class="review-basis" :data-testid="`basis-${group.code}`">
        原签发依据：签发人
        <strong>{{ group.basis.signer || '—' }}</strong>，签发日期
        <strong>{{ group.basis.signDate || '—' }}</strong>
        <span v-if="group.basis.approvalCode">（{{ group.basis.approvalCode }}）</span>
        <span v-if="!group.basis.approved" class="basis-pending">· 该审签尚未核准，需补签后才能核准现行查用</span>
        <span v-else class="basis-ready">· 审签已核准</span>
      </p>

      <ul class="review-editions">
        <li
          v-for="edition in group.editions"
          :key="edition.publishId"
          class="review-edition"
          :data-testid="`edition-${edition.publishId}`"
        >
          <div class="edition-line">
            <span class="edition-mark">{{ edition.publishMark }}</span>
            <span class="edition-channel">{{ edition.channel || '—' }}</span>
            <span class="edition-publish" :class="edition.effective ? 'is-effective' : 'is-retracted'">
              {{ edition.effective ? '有效发布渠道' : '原发布渠道已撤回' }}
            </span>
            <span
              class="edition-state"
              :class="stateClass(edition.state)"
              :data-testid="`state-${edition.publishId}`"
            >{{ edition.state }}</span>
          </div>
          <p v-if="edition.review" class="edition-review">
            决定：{{ edition.review['复核结论'] }} · 渠道 {{ edition.review['发布渠道'] || '—' }}
            · 档案员 {{ edition.review['档案员'] }} · {{ edition.review['复核日期'] }}
            · 核对依据 {{ edition.review['核对依据'] }}
          </p>
          <div class="edition-actions">
            <button
              class="btn"
              type="button"
              :data-testid="`approve-${edition.publishId}`"
              :disabled="approveDisabled(group, edition)"
              @click="decide(edition, APPROVE)"
            >核准现行查用</button>
            <button
              class="btn ghost"
              type="button"
              :data-testid="`stop-${edition.publishId}`"
              :disabled="stopDisabled(edition)"
              @click="decide(edition, STOP)"
            >停止现行查用</button>
          </div>
        </li>
        <li v-if="!group.editions.length" class="review-empty">暂无该公报的发布登记</li>
      </ul>
    </article>

    <p v-if="!groups.length" class="review-empty">暂无已核准的归档记录可复核</p>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

import { onDataChanged, refreshFromStorage } from '@/data/local-store'
import {
  APPROVE,
  STOP,
  listArchiveReviewGroups,
  reviewDecision,
  saveArchiveReview,
  type ArchiveReviewGroup,
  type EditionView,
  type ReviewState,
} from '@/domain/archive-review'

const emit = defineEmits<{ (event: 'changed'): void }>()

const REVIEWER_KEY = 'gazette-edit-desk:reviewer'
const groups = ref<ArchiveReviewGroup[]>([])
const reviewer = ref(readReviewer())
const message = ref('')
const error = ref('')

function readReviewer(): string {
  if (typeof window === 'undefined' || !window.localStorage) return '档案员'
  return window.localStorage.getItem(REVIEWER_KEY) ?? '档案员'
}

function rememberReviewer(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(REVIEWER_KEY, reviewer.value)
  }
}

function load() {
  refreshFromStorage()
  groups.value = listArchiveReviewGroups()
}

function stateClass(state: ReviewState) {
  if (state === '已核准现行查用') return 'state-approved'
  if (state === '已停止现行查用') return 'state-stopped'
  if (state.startsWith('已失效')) return 'state-invalid'
  return 'state-none'
}

function approveDisabled(group: ArchiveReviewGroup, edition: EditionView) {
  return !group.basis.approved || !edition.effective || edition.state === '已核准现行查用'
}

function stopDisabled(edition: EditionView) {
  return Boolean(edition.review) && reviewDecision(edition.review) === STOP
}

function decide(edition: EditionView, decision: typeof APPROVE | typeof STOP) {
  error.value = ''
  message.value = ''
  rememberReviewer()
  // 办理前重新读盘，避免用本页缓存的旧状态做判断
  load()
  const result = saveArchiveReview({
    publishId: edition.publishId,
    decision,
    reviewer: reviewer.value,
  })
  if (!result.ok) {
    error.value = result.message
    load()
    return
  }
  message.value = result.message
  // 保留本次复核过的刊本高亮：重新载入后按 id 找得到即可
  load()
  emit('changed')
}

function onWake() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
  load()
}

onMounted(() => {
  load()
  unstash = onDataChanged(load)
  window.addEventListener('focus', onWake)
  document.addEventListener('visibilitychange', onWake)
})

let unstash = () => {}

onBeforeUnmount(() => {
  unstash()
  window.removeEventListener('focus', onWake)
  document.removeEventListener('visibilitychange', onWake)
})
</script>

<style scoped>
.review-panel {
  margin: 14px 0;
  padding: 16px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
}
.review-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
}
.review-head h3 {
  margin: 0;
  font-size: 16px;
}
.review-desc {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: 12px;
  max-width: 46rem;
}
.reviewer-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--muted);
}
.reviewer-field input {
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 6px 8px;
  font: inherit;
}
.review-message {
  min-height: 1.4em;
  margin: 8px 0 0;
  color: #175849;
  font-size: 13px;
}
.review-group {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--border);
}
.review-group h4 {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  align-items: baseline;
  margin: 0 0 6px;
  font-size: 14px;
}
.review-code {
  font-weight: 700;
}
.review-archive {
  color: var(--muted);
  font-weight: 400;
  font-size: 12px;
}
.review-basis {
  margin: 0 0 10px;
  font-size: 13px;
  color: #344e40;
}
.basis-pending {
  color: #ab6e29;
}
.basis-ready {
  color: #1f7a5a;
}
.review-editions {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.review-edition {
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: #fbfcfb;
}
.edition-line {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  align-items: center;
  font-size: 13px;
}
.edition-mark {
  font-weight: 600;
}
.edition-channel {
  color: #344e40;
}
.edition-publish {
  border-radius: 999px;
  padding: 1px 8px;
  font-size: 12px;
}
.edition-publish.is-effective {
  background: #e3f1e8;
  color: #1f7a5a;
}
.edition-publish.is-retracted {
  background: #f6e8e6;
  color: #9a3b2e;
}
.edition-state {
  margin-left: auto;
  border-radius: 999px;
  padding: 1px 10px;
  font-size: 12px;
  background: #eef2f7;
}
.state-approved {
  background: #dff0e6;
  color: #1f7a5a;
}
.state-stopped {
  background: #f6e8e6;
  color: #9a3b2e;
}
.state-invalid {
  background: #f3efe3;
  color: #8a6a1f;
}
.state-none {
  color: var(--muted);
}
.edition-review {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--muted);
}
.edition-actions {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}
.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.review-empty {
  color: var(--muted);
  font-size: 13px;
  margin: 6px 0 0;
}
</style>
