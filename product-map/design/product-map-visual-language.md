# 藍圖視覺規範

清單、詳情與畫布卡片用同一組文字、邊界和狀態。以下把 Linear 公開文件可辨識的畫面模式轉為藍圖的規格。尺寸、色碼與圖案是藍圖自己的設定。對照[資訊架構](product-map-information-architecture.md)及[既有畫面規則](product-map-screen-rules.md)。

| 元素 | 藍圖規格 | Linear 對照 |
| --- | --- | --- |
| 字級 | 23/31 詳情標題，14/20 畫布卡名，14/20 正文，13/18 列標題，12/16 屬性與群組輔助資訊。卡名 600，正文 400，使用系統中文字型；驗收數用等寬數字。 | Project overview 的主標題、右欄欄名、屬性值三層，以及 Issues 的條列密度。[Projects](https://linear.app/docs/projects) |
| 顏色 | 淺色與深色各一組，值在 `product-map.css` 的 `--ia-*`；跟隨系統，除非使用者選過。藍色是唯一互動色，用於選取、連結、焦點、前置路徑、作用中工具與有效落點；琥珀色只用於等你確認，紅色只用於受阻，其餘為灰。告警附可讀文字，不用紅色。驗收狀態維持文字標示。 | Issue 詳情中內容、弱化欄名、焦點分工，以及 project timeline 的可辨識連線。[Issues](https://linear.app/docs/creating-issues#editing-issues) · [Project dependencies](https://linear.app/docs/project-dependencies#dependency-line-color) |
| 邊界、圓角與密度 | 面板以 1px 線分隔；控制 6px、卡片 11px、框 13px。基準 4、8、12、16、24px，桌面列至少 38px，手機可點控制至少 44×44px。選取不改列高，插入線與目標框用疊層。只在覆蓋層或卡片投輕影。 | Project details sidebar 是相鄰面板，milestone group 有分節與細邊界。 [Projects](https://linear.app/docs/projects#project-details-sidebar) · [Project milestones](https://linear.app/docs/project-milestones#filter-and-group-by-milestones) |
| 類型 | 用 ◎ Initiative、▣ Project、◇ 里程碑、○ Issue、↳ Sub-issue，第一次出現帶文字。類型靠符號及欄位識別。里程碑共用標題、日期和驗收數，未指定用同詞。 | Initiative、Project 與 Milestone 各以位置和圖標辨識；◇ 對照 Issue 的里程碑選擇。[Initiatives](https://linear.app/docs/initiatives) · [Project milestones](https://linear.app/docs/project-milestones#add-milestones-to-issues) |
| 操作可見性 | 「搜尋」「新增」等主要入口常在。列、卡片與里程碑次要動作在滑入、鍵盤聚焦或已有選取時顯示，手機「⋯」常在。所有圖標都有可讀名稱。只顯示可用的拖曳把手。 | Issue 選擇在滑入時揭露，選取後共享情境操作；milestone 在滑入時露出排序把手。[Issues](https://linear.app/docs/creating-issues#select-one-or-more-issues) · [Project milestones](https://linear.app/docs/project-milestones#reorder-milestones) |
| 控制 | 文字與日期使用可鍵盤輸入的本地樣式欄位，日期格式提供臺北日期與錯誤提示。選項以同一套面板和表列按鈕呈現，選中有明確標記。移除原生下拉選單、數字轉鈕和日期彈層的瀏覽器外觀。保留鍵盤操作、焦點返回、Esc、載入與錯誤提示。 | 同畫面的欄位操作與命令選單，與 Project 屬性及可訂製篩選選擇相呼應。 [Projects](https://linear.app/docs/projects#project-details-sidebar) · [Filters](https://linear.app/docs/filters#apply-filters) |
| 畫布卡與框 | 同一欄的卡片一樣大、緊靠排列。類型由欄名說，順位由位置說，卡片上是名稱、狀態與日期，有設工作量才寫分鐘；類型、順位、子卡狀態與工作量在詳情都有。字被截斷時，滑入就向下展開全文。畫布底為中性灰，框帶細邊界和題名，卡片靠白底與輕影突出。第 2 步只有相依線帶箭頭。 | Milestone 在 timeline 中帶標籤與進度，dependency 用方向線。畫布卡片與框是藍圖的組合。[Project milestones](https://linear.app/docs/project-milestones) · [Project dependencies](https://linear.app/docs/project-dependencies#view-project-dependencies) |

2026-12-03 查閱公開文件。文件內有產品畫面的標註與說明。獨立圖片端點在這次工具無法開啟，表中的數值與配色依本地探針設定。
