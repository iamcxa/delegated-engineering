# 白板介面盤點 · tldraw 5.4.0

依現行 `e94451c4` 的 `App.tsx: RoomCanvas`、已裝的 tldraw 5.4.0 原始碼及[畫面](pictures.md)。以下「替換」指換觸發位置或套上共用元件，重用原本命令與可用性條件。「隱藏」針對指名入口。未顯示的選項也註明條件，避免把原本沒有的功能帶回來。A/B 只有畫布底部工具列不同。

| 目前入口與符號 | A 的處理 | 理由 |
| --- | --- | --- |
| `ProductMapToolbar` → `DefaultToolbar`，下方新增卡片 | **替換** · 主 `MapButton` | 用現有 add 回呼、容量與讀取限制；清單及畫布都叫新增 |
| `DefaultToolbarContent: SelectToolbarItem`、`HandToolbarItem` | **替換** · 兩個 `MapButton` | 選取、移動常在，作用狀態可見 |
| `DrawToolbarItem`、`EraserToolbarItem`、`ArrowToolbarItem`、`TextToolbarItem` | **替換** · 註記 `MapMenu` | 動作保留，箭頭清楚叫註記箭頭；相依箭頭屬後續工作 |
| `AssetToolbarItem` | **替換** · 註記選單「附件」 | 用同一 asset 指令及檔案選擇，移除版寬造成的顯隱差異 |
| `NoteToolbarItem` | **隱藏** · 沿用已被 `productMapToolOverrides` 移除 | 卡片由藍圖建立，`preventCanvasNoteCreation` 與 `productMapClipboard` 原接法保留 |
| `RectangleToolbarItem`、`EllipseToolbarItem`、`TriangleToolbarItem`、`DiamondToolbarItem` | **替換** · 註記 > 圖形 | 用既有工具 ID 和目前樣式 |
| `HexagonToolbarItem`、`OvalToolbarItem`、`RhombusToolbarItem`、`StarToolbarItem`、`CloudToolbarItem`、`HeartToolbarItem`、`XBoxToolbarItem`、`CheckBoxToolbarItem` | **替換** · 註記 > 圖形 | 同上；讓常用控制保持固定 |
| `ArrowLeftToolbarItem`、`ArrowUpToolbarItem`、`ArrowDownToolbarItem`、`ArrowRightToolbarItem` | **替換** · 註記 > 圖形 | 用原有圖形 ID，命名指出非相依 |
| `LineToolbarItem`、`HighlightToolbarItem`、`LaserToolbarItem`、`FrameToolbarItem` | **替換** · 註記 `MapMenu` | 保留線段、螢光筆、雷射及一般圖框；一般圖框不同於 Project 里程碑框 |
| `OverflowingToolbar` 的更多 `tools.more-button`，及 `ToggleToolLockedButton` | **替換** · 註記 `MapMenu` 和同選單內的工具鎖選項 | 一個明確入口，保留原有鎖定命令及鍵盤捷徑 |
| `NativeMainMenu` → `DefaultMainMenuContent: EditSubmenu` | **替換** · 畫布選項 > 編輯註記 | 復原、重做、剪下、複製、貼上、複製形狀、刪除、複製為／匯出為、下載原檔、群組、取消群組、編輯連結、自動調整大小、移除／貼合圖框、嵌入／書籤轉換、平面化、鎖定、全部解鎖、全選沿用現行 tldraw 條件。包含卡片的選取繼續走產品保護，不增可寫入口 |
| `DefaultMainMenuContent: ViewSubmenu` | **替換** · 頂端縮放 `MapMenu` | 放大、縮小、100%、適合內容、僅選取聚至同一處 |
| `ExportFileContentSubMenu`、`ExtrasGroup` | **替換** · 畫布選項 > 匯出、註記 > 媒體 | SVG、PNG 與透明背景保留；插入媒體／嵌入保留當前端或權限允許 |
| `PreferencesGroup`、`AccessibilityMenu`、`InputModeMenu`、`ColorSchemeMenu`、`LanguageMenu`、`KeyboardShortcutsMenuItem` | **替換** · 畫布選項 > 白板設定 | 保留貼齊、工具鎖、格線、換行、專注模式、邊緣捲動、動態大小、游標處貼上及條件式除錯，以及既有無障礙、輸入、配色、語言、鍵盤捷徑；利用現有選項內容而非自行維護第二套 |
| `NativeMainMenu: AccountDialog` | **保留** · 有登入設定才出現，移入畫布選項 | 既有帳號、配對及登出安全流程 |
| `RoomPageMenu` 的房間選擇、搜尋、重新整理、連線回報 | **替換** · 畫布選項內的 `MapSelect` 和狀態 | 保留房間權限、切換及凍結；與產品卡片白板導覽分開 |
| `RoomPageMenu → DefaultPageMenu → PageItemSubmenu`，頁清單、拖曳／上移下移、改名、另建、刪除、複製 | **隱藏** · 藍圖模式只從導覽、清單與「開啟白板」切換 | 投影頁由卡片和既有模型管理，原複製已由 CSS 隱藏。通用頁管理留在其他房間，避免給產品投影第二個入口 |
| `SharePanel → SaveButton`：匯出房間、下載房間、輸入檔名、覆寫／取消、結果 | **替換** · 畫布選項、`MapInput`、`MapPopover` | 沿用匯出 API、凍結及唯讀檢查；顯出是房間檔 |
| `ProductMapNavigationPanel / ProductMapZoomMenu`：返回、清單、未歸屬、查看全圖、卡片視圖、縮放百分比及動作 | **替換** · 單一頂欄，未歸屬放選項，縮放放共用選單 | 保留返回路徑與既有清單同步，百分比不重複，適應 390 寬。路徑名稱只在開了第四欄或窄螢幕時出現，其餘由選中的卡片說 |
| `DefaultNavigationPanel` 的 minimap、展開／收合、小地圖放大縮小 | **隱藏** · 縮放和清單定位保留 | 空間留給卡片，保有同樣定位出口 |
| `ProductMapStylePanel → DefaultStylePanel`、`MobileStylePanel` | **替換** · 註記樣式 `MapPopover`，只對選取的非卡片註記顯示 | 桌面常駐外觀現被 CSS 隱藏，手機可在合適狀態見到。現有顏色、不透明度、填色、線型、大小、字型、文字／標籤對齊、圖形、箭頭類別／端點／線條保留其條件，以同一組按鈕及 select 呈現 |
| `ProductMapQuickActions → DefaultQuickActions`：復原、重做、刪除、複製 | **替換** · 復原／重做在註記，刪除／複製進非卡片情境選單 | 既有歷史與選取條件，降低手機工具擁擠 |
| `ProductMapActionsMenu → DefaultActionsMenuContent`：左右／上下對齊與置中、伸展、分散、堆疊、前後排序、縮放或旋轉、編輯連結、群組／取消 | **替換** · 註記情境 `MapMenu` | 與同功能的安排子選單合併入口，保留選取與唯讀條件 |
| `ProductMapContextMenu` 卡片分支與 `ProductMapCardSelection`：開啟白板、編輯文字、排程、指派里程碑、所屬 Initiative、管理里程碑、調整清單順序、新增子卡、只有可用時的縮放 | **替換** · 調用 `buildMenuActions` 的同一 `MapMenu`，選取列用共用按鈕 | 清單右鍵／「⋯」、畫布右鍵／長按、選中卡片操作一致。混合選取留原保護及縮放出口 |
| `DefaultContextMenuContent` 註記或空白：游標聊天（協作條件）、編輯（群組、平面化、選取成框、連結、框尺寸、移除框、嵌入／書籤、自動大小、鎖定）；安排（對齊、分散、伸展、翻轉、打包／堆疊）；圖層順序前後；移到頁面／新頁；剪下、複製、貼上、複製形狀、刪除、複製為 SVG/PNG/條件式 JSON、匯出 SVG/PNG、透明背景、下載原檔、全選 | **替換** · 原命令透過 `MapMenu`，**隱藏**「移到新頁」產品投影的入口 | 保留原空白／註記區別、唯讀與協作條件。既有頁只容許其既有非卡片註記移動，不能越過卡片保護 |
| `TldrawUi` 的 `HelpMenu`、地圖圖例 `ProductMapCanvasLegend` | **替換** · 說明移至畫布選項，圖例用 `MapPopover` | 保留快捷鍵及類型／狀態語義，不搶主要空間 |
| `TldrawEditor → Watermark/UnlicensedWatermark/LicenseStyles`，`third-party/tldraw/*LICENSE*`，`<Tldraw licenseKey={import.meta.env.VITE_TLDRAW_LICENSE_KEY}>` | **保留** · vendor 原樣 | 範圍僅本機開發；無改動授權元件、樣式、定位、資產、文件或 key 綁定。5.4.0 隨窄度套用自己的手機顯示，未授權文字按鈕在手機按原 CSS 不顯示。產品控制不覆蓋其位置 |

**設計對照。** A 用產品的共用主按鈕、主工具和可滾動的註記選單，形狀及樣式沿用命令；B 讓 `DefaultToolbar/DefaultToolbarContent` 繼續決定可見的工具與更多選單，套相同色彩。B 減少替換工時，但版寬驅動的排序和手機樣式入口仍由外部工具列決定。推薦 A，使手機和桌面找得到同名同位的主操作。畫面探針保留舊選項內容作為轉接占位，驗收仍要逐項走這張表，尤其是一般註記命令、房間切換及工具快捷鍵。
