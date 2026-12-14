# 薑餅人對戰卡牌 Braverse

以 React、TypeScript 與 Vite 建置的 CookieRun: Braverse 網頁遊戲原型。

> **非官方聲明**：本專案為 CookieRun: Braverse 的**非官方粉絲研究 / 學習型實作**，與 Devsisters Corporation 沒有任何合作、授權或背書關係。CookieRun: Braverse 及其卡牌、插畫、標誌之著作權與商標權均屬 Devsisters 及其授權方所有。本專案不商用、不收費；素材使用政策見 [docs/ip-and-asset-policy.md](docs/ip-and-asset-policy.md)。

<!-- ai-starter-current-start -->
> 專案近期里程碑與最新驗證摘要見「[目前進度](#目前進度)」；2026-11 以前的完整逐批驗收與歷史快照已歸檔至 [docs/audit-history/readme-history-2026-10.md](docs/audit-history/readme-history-2026-10.md)。

## 開發背景

2026-12-14 TCG 新手留存閉環（零規則引擎異動）：新增 3 關真實官卡互動教學（`tutorial-meta.ts` 純 metadata、動態載入之 `tutorial-scenarios.ts` 與懶載入 `@layer components` `TutorialMissionBanner.tsx`），並於主選單導入賽制分級與難度星等篩選（`deckFormatTiers.ts`：新手經典 ★☆☆／進階標準 ★★☆／競技開放 ★★★，預設「全部」維持既有選單與 Smoke 100% 相容）。

2026-12-14 完成 `src/game/effects/execute.ts` 完整模組化（PR #148）：繼 PR #146 建立 `TurnTrackers` 與 `EffectHandlerMap` 後，將剩餘 56 種效果進一步拆分為 `damage-and-hp.ts`、`zone-moves.ts`、`support-and-position.ts`、`play-and-summon.ts` 四個領域模組，使 `execute.ts` 成為 54 行純編排器（100% 維持既有規則行為與編譯期窮盡檢查）。

2026-12-14 對戰選取狀態統合與 `GameModals.tsx` 模組化拆分（PR #147，零行為變更）：抽離 `src/hooks/useBattleSelectionState.ts` 以單一 `useReducer` 統一離線／線上 35 組重複選取狀態（`useMatchController` 37→2、`useOnlineMatchController` 36→1 個 `useState`）；同步將 `GameModals.tsx`（3,239→2,339 行）拆出 8 個獨立 Modal 檔案並保留既有匯出介面，讓 `OfflineBattleScreen` 的 4 個 `React.lazy` Modal 獨立切塊載入。

2026-12-14 規則引擎核心重構（PR #146，100% 維持既有規則行為）：建立單一真實來源 `src/game/turn-trackers.ts` 統一管理 23 個回合欄位與 12 個期限修飾 map 的初始化、重置與過期修剪；並將 `src/game/effects/execute.ts` 拆解為編譯期窮盡的 `EffectHandlerMap`（`src/game/effects/handlers/`），徹底消除 `executeCardEffectCore` 結尾的靜默 fallthrough。

2026-12-11 依 TCG 玩家體驗評審落地四項純 UI／UX 降噪與防呆強化（零規則引擎異動）：新增巢狀結算麵包屑（`ResolutionBreadcrumb`）、`EffectPanel` 零目標空付代價警示、換回合自動重置之防禦回應自動略過開關（`useAutoPassDefense`），以及 `BattleRow` 牌庫 Refresh（`<= 6`）與 Break LV.10（`>= 7`）警戒徽章。

2026-12-10 首頁延遲載入與 CSS `@layer` 層級隔離（PR #144）：從 `src/App.tsx` 抽離並以 `React.lazy()` 延遲載入 `OfflineBattleScreen` 與 `EffectPanel`（並抽離 `OptionalCostAttackModal.tsx`、條件掛載各 Modal Host），同時將全專案 CSS 檔統一納入 `@layer tokens, base, components, overrides;` 保護響應式與平板覆寫順序。

2026-12-10 實作線上對戰 **45 秒斷線重連寬限期** 與伺服器連線生命週期加固：建房／加房簽發高熵 `reconnectToken` 並以 `timingSafeEqual` 驗密，非預期斷線保留房間與快照、用戶端指數退避自動重連並顯示非阻塞狀態提示；同步修補 `destroyRoom` 雙方 socket 清理、`pruneIdleRooms` `'room-expired'` 原因、`setPublicIntent` 注入時鐘與 `shutdown` 強制退出逾時。

2026-12-10 規則引擎架構稽核發現 `src/game/turn.ts` 四項狀態不變量缺口：`assertPlaying` 僅檢查 6 個 `pending*` 欄位而遺漏 11+ 個阻塞決策，`costRecord`、`effectDamagePreventedUntilTurn` 過期條目與 `cookiesPlacedFromBattleToDeckBottomThisTurn` 未於回合切換時清理或重置；先行執行低風險止血修復與回歸測試（PR #142）。

2026-12-04 專案文件、跨平台腳本與元件命名衛生整理：將 `README.md` 早期批次歷史歸檔至 `docs/audit-history/`、消除 `package.json` 6 處 Windows CMD 專屬語法，並解決 `src/components/battle/` 與 `src/components/modals/` 下 `PendingDecisionModals.tsx` 同名衝突。

2026-12-04 相依套件安全修補與工具鏈升級：`npm audit` 檢出 23 項 `devDependencies`（含 `cross-spawn`、`shell-quote` Critical 及 `vite`、`undici`、`postcss`、`vitest` 等）與 1 項正式環境 `ws` High 弱點；升級工具鏈與 `ws` 並同步調整 Vite 8.4 Rolldown `codeSplitting` 以維持首頁載入預算。

2026-12-03 匯出最佳化分色路由表 `DEFAULT_COLOR_VALUE_MODELS`（紅／黃／紫／藍採 `DEFAULT_LV5_VALUE_MODEL`，綠／黑維持 `null` 純啟發式上限，零額外模型體積）；新增依公開 `PlayerView` 主色路由的分色 Value Net（`color-value-router.ts`）、84 維藍／黑／綠控制特徵（`encodeBraverseValueState`）、限定藍牌的支援區主力餅乾保留、`pending` 補位 Value Net 評分、ISMCTS 輕量跨回合推進（opt-in `multiTurnRollout`），以及支援純殘差目標與多輪自我對弈的 `scripts/train-ai-value-net.ts --iterations`（PR #138）。

2026-12-02 分離 Value Net（`valueModel`／`valueModelByPlayer`）與 PPO Policy Head（`ppoModel`），新增全階段多色自對弈訓練腳本 `scripts/train-ai-value-net.ts` 與預訓練模型 `DEFAULT_LV5_VALUE_MODEL`（PR #137）。

2026-12-01 首頁載入瘦身與三波架構效能優化（PR #133、PR #134）：切離首頁 `demo`／`test-state-runtime`／`ai`／`tournament` 預載，無損壓縮預編譯 runtime 卡池並消除重複 JSON 匯入，同時補強線上伺服器防護、平行化 CI 分片並模組化拆分核心檔案。

## 目前進度

- **2026-12-14 TCG 新手互動教學（3 關）與主選單賽制難度星等**：新增 `src/game/tutorial-meta.ts`、`src/game/tutorial-scenarios.ts`（動態 `import()` 延遲載入，涵蓋支援能量與 Break LV.10、Trap／Blocker／FLIP 防禦反制、Refresh 警戒與 EXTRA `BS8-005` 展開）與懶載入 `TutorialMissionBanner.tsx/.css`（`@layer components`）；新增 `src/components/battle/deckFormatTiers.ts` 於主選單提供賽制篩選膠囊與玩家／AI 難度星等徽章（新手經典 ★☆☆／進階標準 ★★☆／競技開放 ★★★）。通過定向 Vitest 4 檔／16 項、ESLint（0 warnings）、`typecheck`、`build` 與 `check:bundle`（全站 27/27 CSS 零 unlayered）。
- **2026-12-14 `src/game/effects/execute.ts` 完整模組化（PR #148）**：抽離 `damage-and-hp.ts`（17 種）、`zone-moves.ts`（22 種）、`support-and-position.ts`（12 種）與 `play-and-summon.ts`（5 種）四個領域 handler 模組，將 `execute.ts` 由 3,502 行降至 54 行（-98.5%；較原始 5,327 行累計 -99.0%），保留全部 named exports 與 `beforeExecute`／`afterExecute` 守衛；通過定向 Vitest 19 檔／408 項、ESLint（0 warnings）、`typecheck`、`validate:cards`、`check:card-pool`、`build` 與 `check:bundle`。
- **2026-12-14 對戰選取狀態統合與 `GameModals.tsx` 模組化拆分（PR #147）**：新增 `src/hooks/useBattleSelectionState.ts` 統合離線／線上共 35 組重複 `useState` 為單一 `useReducer`（`useMatchController` 37→2、`useOnlineMatchController` 36→1）並提供 6 個原子重置 helper；將 `GameModals.tsx`（3,239→2,339 行，-27.8%）拆出 8 個獨立 Modal 檔案（保留原具名 re-export，`GameModals` chunk 85.32→73.50 kB）並讓 `OfflineBattleScreen` 4 個 `React.lazy` Modal 獨立切塊。通過定向 Vitest 8 檔／182 項、ESLint（0 warnings）、`typecheck`、`build` 與 `check:bundle`。
- **2026-12-14 規則引擎 `TurnTrackers` 與編譯期窮盡 `EffectHandlerMap` 重構（PR #146）**：新增 `src/game/turn-trackers.ts` 統一 `setup.ts` 與 `turn.ts`（-99 行）的回合重置與過期修剪（100% 維持 `GameState` 頂層欄位向後相容）；將 `src/game/effects/execute.ts`（5,327 → 3,497 行，-34.4%）拆出 `handlers/{registry,shared,draw-and-hand,extra-and-deck,modifiers}.ts`，以 `EffectHandlerMap` 強制編譯期覆蓋全部 `CardEffect['kind']` 並將原靜默 fallthrough 轉為顯式 `modify-damage-received` handler。通過定向 Vitest 19 檔／329 項、ESLint（0 warnings）、`typecheck`、`validate:cards`、`check:card-pool`、`build` 與 `check:bundle`。
- **2026-12-11 TCG 玩家體驗與防呆強化（PR #145）**：新增 `ResolutionBreadcrumb`（離線／線上共用巢狀結算進度條）、`EffectPanel` 零目標空付代價警示、`useAutoPassDefense` 本回合自動略過防禦回應開關（換回合自動關閉），以及 `BattleRow` 牌庫 `<= 6`（即將 Refresh）與休息區 `>= 7`（接近 LV.10）警戒徽章；通過定向 Vitest 7 檔／149 項、ESLint（0 warnings）、`typecheck`、`build` 與 `check:bundle`。
- **2026-12-10 `OfflineBattleScreen`／`EffectPanel` 延遲載入與 CSS `@layer` 隔離（PR #144）**：`src/App.tsx` 瘦身為 91 行主選單殼層，主選單零載入離線對戰 hooks 與戰場元件；全站 `src/**/*.css` 顯式歸入 `@layer tokens / base / components / overrides`。`Entry JS` 自 287.72 降至 44.50 KiB（-84.5%，gzip 74.31→15.09 KiB）、`Initial JS` 自 1,932.65 降至 1,394.44 KiB（-27.8%）、`Initial CSS` 自 159.27 降至 69.84 KiB（-56.2%）。
- **2026-12-10 線上對戰 45 秒斷線重連寬限期與伺服器加固（PR #143）**：協定擴充 `reconnect-room`／`session-issued`／`opponent-reconnecting`／`opponent-reconnected` 與 `'room-expired'`；伺服器以 `timingSafeEqual` 驗證 `reconnectToken`、回補開局／對局與 `publicIntent` 快照並以 `destroyRoom` 清除雙方連線與計時器；用戶端 `useOnlineMatch` 新增 `'reconnecting'` 指數退避自動重連與 10 秒 `syncing` 逾時自癒。通過定向 Vitest 13 檔／150 項、ESLint（0 warnings）、`typecheck`、`build` 與 `check:bundle`。
- **2026-12-10 `src/game/turn.ts` 阻塞檢查與回合清理止血修復（PR #142）**：`assertPlaying` 保留既有 6 組明確錯誤訊息並補上 `hasBlockingPending(state)` 與未決 `pendingEffectOrder` 兜底阻擋；`activateCurrentPlayer` 與 `case 'end'` 同步清除 `costRecord` 與重置 `cookiesPlacedFromBattleToDeckBottomThisTurn`，並於 `case 'end'` 依 `turn > state.turnNumber` 修剪過期 `effectDamagePreventedUntilTurn`。新增回歸測試並通過定向 Vitest 13 檔／218 項（`turn.test.ts` 13/13）、修改檔 ESLint（0 warnings）、`npm run typecheck` 與 `npm run build`。
- **2026-12-04 衛生整理與跨平台清理**：歸檔 `README.md` 歷史長文至 [docs/audit-history/readme-history-2026-10.md](docs/audit-history/readme-history-2026-10.md)；將 `package.json` 6 處 `set VAR=val&&` 腳本改為跨平台 CLI 參數；將 `src/components/battle/PendingDecisionModals.tsx` 重命名為 `PendingDecisionModalHost.tsx` 消除同名衝突。
- **2026-12-04 相依套件安全修補（PR #136）**：升級 `ws`（`^8.23.1`）、`concurrently`、`eslint`、`typescript-eslint`、`vite`（`^8.4.1`）、`vitest`（`^4.1.12`）與傳遞相依，達成 `npm audit` **0 vulnerabilities**；`vite.config.ts` 設定 Rolldown `codeSplitting` 維持 `Entry JS` 287.68 KiB／`Initial JS` 1,932.23 KiB。
- **2026-12-03 分色 Value Net 路由（PR #138）**：`DEFAULT_COLOR_VALUE_MODELS` 於 300 場獨立實測（`202640000`–`202640009`／`202640100`–`202640104`）取得總勝率 181/300（60.3%，對基準 `155/300` 淨增 +26 勝）：6 色鏡像對 Lv.4 達 82/120（68.3%，紅 14/20、黃 18/20、綠 13/20、藍 11/20、紫 13/20、黑 13/20）、對 Lv.3 達 69/120（57.5%）、跨色對 Lv.4 為 30/60（50.0%）；定向 Vitest 4 檔／26 項、`eslint` 與 `build` 通過。
- **2026-12-02 Value Net 葉節點整合（PR #137）**：分離 `valueModel` 與 PPO Policy Head，1,500 場全 75 副牌組自對弈訓練後於獨立 Holdout 6 色 120 場對戰 Lv.4 達 77/120（64.2%）、對戰 Lv.3 達 68/120（56.7%），採 opt-in 保留既有 Lv.5 基線。
- **2026-12-01 架構與效能優化（PR #133 + PR #134）**：首頁預載 JS 由 ~4,643 KiB 降至 1,934 KiB（-58.3%）；線上伺服器補齊 `/healthz`、`maxPayload`、心跳、房間上限／閒置 TTL、防洩漏與單連線頻率限制；CI 採並行 `quality` + 4 路分片 Vitest；`official-effect-adapter.ts` 與 `battle.ts` 完成第一輪模組化拆分。
- **卡池與測試現況**：`validate:cards` 涵蓋 99 個正式卡表檔、2,186 種卡號（2,130 張轉換）；線上／本機 AI、牌組編輯器與雙瀏覽器好友房核心流程以 CI 4 路分片 Vitest 與 Playwright Smoke 持續驗證。

## 下一步計畫

- **新手教學與體驗延續**：視玩家回饋補齊教學關卡進度保存（`localStorage` 完成標記）與針對教學流程的 Browser E2E 驗證。
- **持續模組化**：按領域續拆 `src/game/commands.ts`、`src/components/modals/GameModals.tsx` 與 `src/cards/effect-adapter/exact-starter-effects.ts`，評估移除規則引擎硬編碼卡號並收斂 `scripts/` 一次性系列驗證腳本。
- **AI 權重與跨色驗證**：依各色最佳權重（紅／黃／紫／藍採 `DEFAULT_LV5_VALUE_MODEL`，綠／黑維持純啟發式上限）持續整合測試並驗證跨色對局與全新獨立種子回歸表現。
- **部署與瀏覽器驗證**：確認部署環境 Chromium 驗證穩定通過。

## 開發指令

| 指令 | 用途 |
| --- | --- |
| `npm install` | 安裝相依套件 |
| `npm run dev` | 啟動開發伺服器（Vite HMR） |
| `npm run server:dev` | 啟動本機線上對戰 WebSocket 伺服器（watch 模式） |
| `npm run check:bundle` | 檢查 `dist/index.html` 首頁預載 JS/CSS 預算，執行前需先 `npm run build` |

## 驗證指令

```bash
npm run validate:cards
npm run validate:candidate
npm run cards:audit:contracts
npm run generate:card-pool
npm run check:card-pool
npm run benchmark:bs6-competitive:round-robin
npm test
npm run lint
npm run typecheck
npm run build
```

`validate:cards` 檢查 `data/cards/*.json` 的必填欄位、同檔重複卡號、全卡池可轉換為 `GameCard` 與效果文字未轉出偵測；CI 會在測試前先執行。`validate:candidate` 檢查 `data/candidates/*.json` 的候選卡牌資料，包含 `schemaVersion`、`source` 結構、欄位型別、卡牌轉換與正式卡池跨檔重複檢查。`generate:card-pool` 重新生成 `src/game/generated-card-pool.ts`（promote 後會自動執行）。`typecheck` 對 app、測試與 server 做全量型別檢查。

瀏覽器驗證（皆需先 `npm run build`）：

```bash
npm run test:ai:browser      # AI 對局多解析度 smoke test
npm run test:browser:smoke   # PR gate：AI＋牌組編輯器＋好友房核心 smoke
npm run test:deployment:browser # 外部 Preview／Production URL 與 Render WebSocket 驗收
npm run test:bs4:cards:browser # BS4 111 張 Chrome card-check 載入 gate
npm run test:bs4:interaction:browser # BS4 條件卡與一般 fixture 實際互動
npm run test:bs6:decks:browser # BS6 五色牌組主選單開局與每色 20 場 Browser AI 驗證
npm run test:bs6:competitive:decks:browser # BS6 五色競技環境牌組 Browser AI 驗證
npm run test:deck:browser    # 牌組編輯器正式 EXTRA、候選隔離、匯入／儲存與 RWD smoke test
npm run test:blue:browser    # 藍牌效果使用/付款/目標/決策流程
npm run test:online:browser  # 線上對戰 modal 桌機／窄視窗驗證
npm run test:online:match:browser # 本機雙瀏覽器好友房猜拳、順位、依序調度、起始餅乾揭示、對戰動態、階段同步、拒絕提示、斷線與連線失敗驗證
npm run test:bs8:effects:browser # 正式 BS8 主效果 146／146 正向 Browser gate
npm run test:bs8:effects:negative:browser # 正式 BS8 主效果 156／156 負向 Browser A/B
npm run test:bs8:abilities:browser # 正式 BS8：54 張能力的獨立技能表面 Browser A/B（含 14 個 Then）
npm run test:bs8-005:browser # BS8-005 EXTRA Avatar of Ruin staging 登場／On Play／攻擊後 Then A/B
npm run test:bs8:extra-deck:browser # BS8 五張 EXTRA 登場條件正向／負向 Browser A/B
npm run test:bs8:076:browser # BS8-076：對手 Active Phase 棄 0／恰好 2 張的 Browser A/B
npm run ai:audit:capabilities # 正式 runtime 卡池的 AI capability strict gate
npm run benchmark:ai:challenger -- --seeds=10 --seed-start=401 # Lv.5/Lv.4 五色雙邊換位 gate
npm run benchmark:ai:challenger -- --corpus=full --matchups=both --seeds=2 --seed-start=501 # 75 副全 corpus、mirror＋輪替跨牌組 gate
```

若 Playwright 安裝於外部目錄，可用 `PLAYWRIGHT_NODE_MODULES` 指定其 `node_modules` 路徑。測試報告與截圖會輸出到 `test-results/`，不得提交。詳細驗證分級見 [.agents/skills/braverse-workflow/references/verification-levels.md](.agents/skills/braverse-workflow/references/verification-levels.md)。

## 卡牌資料匯入

```bash
npm run cards:import:sample
npm run cards:import:red-sample
npm run cards:import:yellow-sample
npm run cards:import:green-sample
npm run cards:import:blue-sample
npm run cards:import:purple-sample
npm run cards:import:bs3-candidate
npm run cards:analyze:bs3-candidate
```

新卡牌／新彈的完整匯入與候選轉正流程見 [docs/card-update-process.md](docs/card-update-process.md) 與 [docs/card-data-import.md](docs/card-data-import.md)。

## 變更記錄

目前發布版本 **`0.10.0`**（2026-09-14，git tag `0.10.0`）。完整變更記錄見 [CHANGELOG.md](CHANGELOG.md#0100---2026-09-14)，早期批次紀錄見 [docs/audit-history/readme-history-2026-10.md](docs/audit-history/readme-history-2026-10.md)；發布與 PR 流程見 [docs/release-process.md](docs/release-process.md)。

| 日期 | 概要 |
| --- | --- |
| 2026-12-14 | 新增 3 關互動教學（`tutorial-meta.ts`、懶載入 `tutorial-scenarios.ts` 與 `TutorialMissionBanner.tsx`）與主選單賽制難度星等（`deckFormatTiers.ts`：新手經典 ★☆☆／進階標準 ★★☆／競技開放 ★★★；定向 Vitest 4 檔／16 項、ESLint、`typecheck`、`build`、`check:bundle` 通過，27/27 CSS 全數 `@layer`）；完成 `execute.ts` 完整模組化（3,502→54 行，PR #148）；統合對戰選取狀態並拆分 `GameModals.tsx`（PR #147）；完成 `TurnTrackers` 與 `EffectHandlerMap` 重構（PR #146）。 |
| 2026-12-11 | 新增 4 項 TCG 玩家體驗強化：巢狀結算麵包屑（`ResolutionBreadcrumb`）、`EffectPanel` 零目標空付代價警示、本回合自動略過防禦回應開關（`useAutoPassDefense`），以及 `BattleRow` Deck Refresh（`<= 6`）／Break LV.10（`>= 7`）警戒徽章；定向 Vitest 7 檔／149 項、ESLint、`typecheck`、`build`、`check:bundle` 通過（PR #145）。 |
| 2026-12-10 | 延遲載入 `OfflineBattleScreen`／`EffectPanel` 並完成全站 CSS `@layer` 隔離（`Entry JS` 287.72→44.50 KiB、`Initial JS` 1,932.65→1,394.44 KiB、`Initial CSS` 159.27→69.84 KiB，PR #144）；新增線上對戰 45 秒斷線重連寬限期與伺服器連線清理加固（PR #143）；完成 `src/game/turn.ts` `assertPlaying` 阻塞檢查與回合清理止血修復（PR #142）。 |
| 2026-12-04 | 歸檔 `README.md` 歷史紀錄至 `docs/audit-history/`、改寫 `package.json` 6 處 Windows-only 腳本為跨平台 CLI 參數，並將 `battle/PendingDecisionModals.tsx` 重命名為 `PendingDecisionModalHost.tsx` 消除同名衝突。 |
| 2026-12-04 | 修復 `npm audit` 全數 24 項相依弱點（含 23 項 `devDependencies` 與正式環境 `ws`），升級工具鏈並於 `vite.config.ts` 設定 Rolldown `codeSplitting` 維持首頁載入預算，另清理 `package.json` 縮排（PR #136）。 |
| 2026-12-03 | 新增分色 Value Net 路由（`color-value-router.ts`）、`DEFAULT_COLOR_VALUE_MODELS`（300 配對實測 181/300＝60.3%，對 Lv.4 達 82/120＝68.3%）、84 維藍／黑／綠控制特徵、藍牌支援主力餅乾保留、`pending` 補位 Value Net 評分、opt-in `multiTurnRollout` 與多輪殘差自我對弈訓練；定向 Vitest 4 檔／26 項、lint、build 通過（PR #138）。 |
| 2026-12-02 | 分離 `valueModel` 與 PPO Policy Head，新增全階段多色自對弈訓練腳本 `scripts/train-ai-value-net.ts` 與預訓練 `DEFAULT_LV5_VALUE_MODEL`（PR #137）。 |
| 2026-12-01 | 三波架構與效能優化（PR #133）＋首頁再瘦身（PR #134）：動態切離首頁 demo／AI／tournament 預載、無損壓縮預編譯 runtime 卡池並消除重複 JSON 匯入（首頁預載 JS 降至 1,934 KiB）、收緊 bundle 檢查、瘦身 `AGENTS.md`、補強線上伺服器防護、CI 並行分片與模組化拆分核心檔案。 |
| 2026-10-18 | PR #125 後續修正社群起始牌組名稱／EXTRA 遺漏與 BS12 預設牌組 storage 寫入例外；45 項定向回歸及完整 Vitest 1,067 檔／21,302 項、typecheck、lint、build 通過。 |
