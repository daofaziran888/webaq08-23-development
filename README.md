# 公报编辑管理台

编辑政务公报，管理栏目编排、审签流程与发布登记，保存后可追溯发布历史。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 公报文稿 | `article` | 公报文稿 | 文稿标题、发文单位、公报编号 |
| 栏目划分 | `column` | 栏目划分 | 栏目名称、刊登类别、审批人 |
| 审签记录 | `approval` | 审签记录 | 文稿编号、签发人、签发日期 |
| 校对记录 | `proofing` | 校对记录 | 文稿编号、校对人、校对意见 |
| 发布登记 | `publish` | 发布登记 | 公报编号、发布日期、发布渠道 |
| 归档管理 | `archive` | 归档管理 | 归档日期、保存份数、档案位置 |
| 撤回更正 | `retract` | 撤回更正 | 撤回理由、更正事项、更正日期 |
| 附件清单 | `annex` | 附件清单 | 附件名称、附件形式、附件页码 |
| 引用登记 | `reference` | 引用登记 | 引用文号、被引用公报、引用条款 |
| 分发记录 | `distribution` | 分发记录 | 公报编号、接收单位、分发日期 |
| 格式审查 | `format` | 格式审查 | 格式项目、审查结论、审查人 |
| 索引目录 | `index` | 索引目录 | 公报年度、期号、收录条目 |
| 编务通知 | `notice` | 编务通知 | 通知标题、通知对象、完成时限 |
| 刊期排期 | `schedule` | 刊期排期 | 预计出版日、截稿日期、主编姓名 |
| 印鉴使用 | `seal` | 印鉴使用 | 印鉴类型、用印日期、用印事由 |
| 编务交接 | `handover` | 编务交接 | 交出编辑、接手编辑、交接文稿 |
| 编务月报 | `monthly` | 编务月报 | 统计月份、刊发数量、退稿率 |
| 质量检查 | `audit` | 质量检查 | 检查项目、检查结论、检查日期 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `gazette-edit-desk:entries` 这一项，或调用 `resetModule(模块)`。

## 归档复核与现行查用

归档管理页在归档台账上方提供「归档复核」和「本期现行查用清单」：

- **归档复核**：档案员按原签发人、签发日期办结历史核对，并对**某一刊本**（发布登记行）
  给出「核准现行查用」或「停止现行查用」。审签未核准时只能停止查用，补签后才能核准。
  决定按刊本保存，换渠道重新发布后新刊本需另行复核，不能沿用原渠道决定。
- **本期现行查用清单**：只收录「仍有效发布的刊本」且「该刊本已核准现行查用」的记录。
  从归档管理的导出入口下载，采用「准备 → 交付」两阶段：准备后文件不立即交出，
  期间若原渠道被撤回或复核被改写，交付的文件会标为「已失效（仅用于历史核对）」，
  并给出可当场按当前数据重办的失效回执。交付后再次下载的清单与最新有效渠道决定一致。

复核决定存放在 `gazette-edit-desk:entries` 的 `archive-review` 键下，与通用模块数据一起持久化。
