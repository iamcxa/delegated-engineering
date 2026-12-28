# 藍圖共用元件

從[桌面與手機實景](pictures.md)開始。排版沿用核准的 `product-map-visual-language.md`。桌面列 38px 起、手機觸控 44×44px 起，1px 細線、6px 控制圓角、11px 卡、13px 框，4/8/12/16/24px 間距，文字、面板與畫布顏色依 `product-map.css` 的 `--ia-*`，淺色與深色各一組。藍色搭淡藍表示操作及選取；琥珀色只用於等你確認，紅色只用於受阻，其餘為灰。使用同一套選取、一般、停用和焦點狀態。

### 放在哪裡

在 `product-map/server/client/ProductMapUI.tsx` 集中呈現元件與同一份樣式，由既有的 `product-map.css` 提供色彩與佈局。`ProductMapOutline`、`ProductMapDetail`、`ProductMapBoard`、`ProductMapControls`、`ProductMapMilestoneFrames`、`ProductMapNoteShapeUtil.component` 保留流程與資料，改用下列元件。以具名對應為計數單位，每項計一次既有的局部外觀家族，排除純佈局及同一家族的 hover/media 重複規則。下表列出擬收斂的 **44 組**，數字為設計盤點，實作時以差異核對。

| 元件與現有外觀 | 滑入 | 鍵盤焦點 | 已選或目前 | 停用 | 手機 |
| --- | --- | --- | --- | --- | --- |
| `MapRow` · 4 · `probe-row`、`product-map-outline-row`、`product-map-detail-milestone-row`、`ia-parent-toggle` | 淡灰底，列操作顯現 | 藍框，Tab 可至次操作 | 淡藍與 aria-current 或選項語義 | 文字仍可讀，停用操作 | 44px 起，長名可到兩行，長按進既有列選單 |
| `MapTypeIcon` · 5 · `probe-type`、`product-map-detail-type`、`ia-canvas-type`、`product-map-milestone-icon`、`ia-frame-icon` | 隨觸發元件 | 隨父控制，不加 tab stop | 對比不變，靠列底辨認 | 被動資訊仍可讀 | ◎ ▣ ◇ ○ ↳，提供可讀類型，圖例首見帶字 |
| `MapTag` · 2 · `product-map-card-state`、`ia-legend-pill` | 靜態 | 不進 Tab | 同字同色，選取由所在卡片表示 | 靜態 | 內容可讀，狀態帶字 |
| `MapPill` · 3 · `product-map-detail-pills`、`product-map-filter-chips`、`product-map-shared-trigger` | 有命令才變底 | 有命令才藍框 | 展開淡藍，篩選有移除名稱 | 不送出，高對比文字 | 有命令時 44px 高，適度換行 |
| `MapCount` · 5 · `ia-row-count`、`product-map-card-children`、`product-map-badge`、`product-map-milestone-progress`、`ia-frame-count` | 靜態，隨觸發元件 | 隨觸發元件 | 不換色 | 被動資訊仍可讀 | 等寬數字，含可讀單位，列的零子卡數省略 |
| `MapPopover` · 5 · `product-map-shared-popover`、`product-map-filter-fields`、`ia-sort-popover`、`ia-legend-body`、`journey-save-panel` | 共享父卡支援滑入與點開，滑入本體仍可閱讀 | 互動內容可進入，Esc 返還觸發，純說明無新增停駐點 | 觸發表示展開，內容用同一浮層 | 停用觸發不開 | 實底、細邊、輕影，翻轉及限位，長內容捲動 |
| `MapMenu` · 3 · `product-map-menu`、`product-map-menu-away`、`journey-room-menu` | 行高亮 | ↑↓、Home/End、Esc，結束返還焦點 | 若適用，用文字或勾，再以淡藍標示 | 露出原因時保留文字，禁止執行 | 44px 選項，長按與「⋯」同內容，無橫向溢出 |
| `MapPanel` · 3 · `probe-outline`、`product-map-detail`、`product-map-switch-guard` | 靜態，內部控制有回饋 | 焦點進入，關閉返還 | 區域語義維持 | 內部依操作停用 | 清單與詳情全頁，保留其返回點及捲動位置 |
| `MapButton` · 8 · `product-map-row-action`、`probe-chevron`、`product-map-drag-grip`、`ia-btn-primary`、`product-map-board-action`、`product-map-add`、`product-map-open-list`、`ia-legend-toggle` | 邊界不移動，淡灰 | 藍框 | aria-pressed/expanded 加淡藍；主按鈕實藍 | 弱化、禁止執行 | 44×44px，收進選單的操作仍可點 |
| `MapInput` · 3 · `ia-search-box`、`ia-search-clear`、`product-map-create-row input` | 邊線微深 | 藍框及可見標籤 | 選字用系統選取，觸發清除用通用按鈕 | 禁止輸入，保留內容 | 44px、文字欄 16px、支援中文輸入，行內錯誤 |
| `MapSlider` · 5 · 工作量、胃口、批次設定三欄位 | 滑過加深滑桿拇指 | 藍框，方向鍵依步進調整，PageUp／PageDown ×5 | 並排可編輯數字輸入框（超出上限或非步進之既有值原樣呈現），開面板不寫檔 | 停用保持可讀，拖曳儲存中不鎖定滑桿 | 44px 觸控軌高與數字輸入 |
| `MapSelect` · 2 · `ia-select-trigger`、`ia-assignment-options` | 觸發／選項淡灰 | 同一選單鍵盤模式，Esc 返回 | 顯示目前值與勾選 | 不開啟或跳過停用項 | 44px 列與捲動，專案同名里程碑帶父名 |
| `MapEmpty` · 1 · `product-map-outline-empty` | 僅操作有回饋 | 可聚焦重設、回上一層等實際操作 | 靜態 | 靜態 | 可換行，保留明確離開入口 |
| `MapLoading` · 1 · `product-map-loading` | 靜態 | 原焦點保留 | 靜態，role=status 且按情境 aria-busy | 寫入操作依現有狀態停用 | 同容器短句，保留可用返回鍵 |

**列的縮排。** 延續 `e94451c4` 的 `Node` 深度，位置層 = 路徑距星的長度減一。根列為 0，每往下一層以同一間距增加，手機用較短的固定層距。類型仍沿用卡片可到達的最短層推導，共享卡在兩條路徑可以有不同位置層。層距不讀子卡數、里程碑、共享或拖曳資格。同畫面每列預留一致折疊槽，手動模式再全域保留一致把手槽。里程碑表頭佔一個群組標籤位置，切片（Slice）圖示與同位置層的其他切片齊平。大深度限制標題被擠出，詳情與可讀名稱保留全文。滑過、列內聚焦或選取時露出「＋」「⋯」，不改列高或文字寬。手機長按或點「⋯」開同一選單，新增子卡在該選單。長按隨滑動與指標取消，不搶垂直捲動。

**浮層與面板殼層。** 左側槽位（`--probe-pane`）由「清單」與「批次」互斥共用，由左上角「清單」「批次」按鈕切換；「詳情」固定停靠右側（`--detail-pane`），絕不出現在畫布與清單之間。左側面板與右側詳情同時開啟會令畫布寬度小於 480px 時，開詳情先暫收左側面板、關詳情時自動還原。所有面板共用同一 `MapPanelHeader`（左側類型或標題、右側 `✕`，固定 48px 高）；沒有浮層開啟時按 `Esc` 關閉目前聚焦的面板。頂欄跨越畫布寬度，右側為固定寬度 `搜尋或指令 ⌘K` 按鈕，點擊或於任何位置按 `⌘K`／`Ctrl+K` 開啟置中指令面板。畫布上的導覽、工具及圖例位於里程碑框之外，檢查真正的框邊界而非只有卡片位置。手機版本一次只全頁開啟一個面板，標題只佔目前麵包屑，縮放移入 `⋯`，`✕` 返回開啟前的位置。房間切換器維持於 `⋯`。

**行為。** 元件依單一提交規則直接對應現有回呼：手勢完成即儲存、失敗時保留草稿並於欄位下方顯示單行原因與「重試」、`Esc` 還原或關閉。打開或關閉清單、批次、詳情、屬性浮層或滑桿時絕不觸發寫檔。

### 圖示對照表

所有畫面（頂欄、底部工具列、選取列、清單列、詳情面板、白板卡片與所有選單）與藍圖（Blueprint）只使用下表對應的單一圖示與雙語名稱，由 `product-map/lib/product-map-labels.mjs` 集中提供文字，並由 `ProductMapUI.tsx` 的 `MapIcon` / `MapTypeIcon` 集中提供圖示（`data-map-icon`）。

| 概念 | 圖示鍵 | 樣式 | 繁體中文 | English |
| --- | --- | --- | --- | --- |
| 星／首頁 | `home` | 屋形線條圖示 | 星 | Star |
| 白板 | `board` | 白板外開線條圖示 | 開啟白板 | Open board |
| Outcome | `outcome` | `◎` | 目標 | Outcome |
| Bet | `bet` | `▣` | 賭注 | Bet |
| Slice | `slice` | `○` | 切片 | Slice |
| Sub-slice | `sub-slice` | `↳` | 子切片 | Sub-slice |
| 里程碑 | `milestone` | `◇` | 里程碑 | Milestone |
| 文字／編輯文字 | `text` | 鉛筆線條圖示 | 編輯文字 | Edit text |
| 排程 | `schedule` | 日曆線條圖示 | 編輯排程 | Edit schedule |
| 工作量（切片） | `workload` | 時鐘線條圖示 | 工作量 | Workload |
| 胃口（目標、賭注） | `workload` | 時鐘線條圖示 | 胃口 | Appetite |
| 批次 | `batch` | 雙向循環線條圖示 | 批次 | Batch |
| 所屬／屬於 | `parents` | 連結線條圖示 | 所屬目標 | Parent outcomes |
| 清單 | `list` | 條列線條圖示 | 清單 | List |
| 搜尋 | `search` | 放大鏡線條圖示 | 搜尋卡片 | Search cards |
| 圖例 | `legend` | 圖例圖卡線條圖示 | 圖例 | Legend |
| 選取 | `select` | 游標箭頭線條圖示 | 選取 | Select |
| 移動 | `move` | 手掌線條圖示 | 移動 | Move |
| 註記 | `annotation` | 畫筆線條圖示 | 註記 | Annotate |
| 新增 | `add` | 加號線條圖示 | 新增卡片 | Add card |
| 更多 | `more` | 橫向三點圖示 | 卡片操作／畫布選項 | Card actions / Canvas options |
| 返回 | `back` | 左箭頭線條圖示 | 返回 | Back |

次要選單與工具項目（`detail`、`zoom`、`style`、`unlinked`、`room`、`export`、`download`、`account`、`edit-notes`、`prefs`、`shortcuts`、`undo`、`redo`、`lock`、`cut`、`copy`、`paste`、`duplicate`、`delete`、`arrange`、`layers`、`move-page`、`select-all`、`shapes`、`media`、`filter`、`sort`、`check`、`close`）亦由 `product-map-labels.mjs` 提供中英文雙語標籤並由同一份 `MAP_ICONS` 對應表提供圖示。

### Status ring
In the detail panel, a 2 px ring uses rank-ordered child segments with 3 px gaps; a childless card has one full ring. Not started, in progress and done are greys of different lightness (`--ia-st-*`); waiting is amber (`--ia-amber`). Selection uses a shadow.
