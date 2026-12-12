<template>
  <section class="current-list" data-testid="current-access-list">
    <header class="current-head">
      <div>
        <h3>本期现行查用清单</h3>
        <p class="current-desc">
          只收录「仍是有效发布渠道的刊本」且「该刊本已核准现行查用」的记录。原渠道撤回后旧决定自动退出，
          替代刊本需单独核准；请从归档管理页的导出入口下载。
        </p>
      </div>
      <div class="current-actions">
        <button class="btn" type="button" data-testid="download-current-list" @click="exportCurrentAccessList">
          {{ phase === 'prepared' ? '继续交付本期现行查用清单' : '下载本期现行查用清单' }}
        </button>
      </div>
    </header>

    <p class="current-message" role="status" data-testid="current-list-message">{{ message }}</p>
    <p class="current-meta" data-testid="current-list-meta">
      当前实时 {{ liveCount }} 行<template v-if="prepared"> · 已准备 {{ prepared.rows.length }} 行</template>
    </p>

    <div v-if="changedSincePrepared" class="receipt receipt-invalid" data-testid="current-list-changed">
      清单准备后数据已变动，继续交付会按最新数据核对：若已失效将只作为历史核对材料。
    </div>

    <div
      v-if="receipt"
      class="receipt"
      :class="receipt.invalidated ? 'receipt-invalid' : 'receipt-ok'"
      data-testid="current-list-receipt"
    >
      <p>
        <strong>{{ receipt.invalidated ? '清单已失效' : '清单已交付' }}</strong>
        {{ receipt.invalidated ? '：原清单仅用于历史核对，不能作为现行发布依据。' : `：共 ${receipt.rowCount} 行。` }}
      </p>
      <button v-if="receipt.invalidated" class="btn" type="button" data-testid="receipt-redo" @click="redoAccessList">
        按当前数据重办
      </button>
    </div>

    <table v-if="prepared" class="data-table current-table">
      <thead>
        <tr>
          <th>公报编号</th><th>发布标识</th><th>发布渠道</th><th>签发人</th><th>签发日期</th><th>刊本身份</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in prepared.rows" :key="row.publishId" :data-testid="`current-row-${row.code}`">
          <td>{{ row.code }}</td>
          <td>{{ row.publishMark }}</td>
          <td>{{ row.channel }}</td>
          <td>{{ row.signer }}</td>
          <td>{{ row.signDate }}</td>
          <td>{{ row.editionRole }}</td>
        </tr>
        <tr v-if="!prepared.rows.length">
          <td colspan="6" class="empty-state">本期没有可作为现行查用依据的刊本</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<script setup lang="ts">
import { useAccessListDelivery } from '@/api/access-list-delivery'

const {
  prepared, phase, message, receipt, liveCount, changedSincePrepared,
  exportCurrentAccessList, redoAccessList,
} = useAccessListDelivery()
</script>

<style scoped>
.current-list {
  margin: 14px 0;
  padding: 16px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
}
.current-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
}
.current-head h3 {
  margin: 0;
  font-size: 16px;
}
.current-desc {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: 12px;
  max-width: 46rem;
}
.current-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.current-message {
  min-height: 1.4em;
  margin: 8px 0 0;
  font-size: 13px;
  color: #175849;
}
.current-meta {
  margin: 0 0 10px;
  font-size: 12px;
  color: var(--muted);
}
.receipt {
  margin: 0 0 10px;
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 13px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.receipt p {
  margin: 0;
}
.receipt-ok {
  background: #e3f1e8;
  color: #1f7a5a;
}
.receipt-invalid {
  background: #f3efe3;
  color: #8a6a1f;
}
.current-table {
  width: 100%;
}
</style>
