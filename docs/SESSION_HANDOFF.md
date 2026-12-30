# Octile 交接文件（2026-12-30）

新 session 先讀這份，再看 git log。

## 現況
- 已上架 【entity-Google Play¦canonical_name=Google Play】，付費買斷 1.99 USD，付費下載 <20，實拿約 1.39/套
- 58 位玩家，一半是作者自己；90 天內活躍的 3 個 uuid 全是作者本人裝置
- 一位印度 Android 玩家打穿全遊戲：後台 10,602 個 distinct base puzzle，
  2026-05-07 到 07-16，198.6 小時，中位數 32 秒/關。缺的紀錄疑似後台斷線期
- 後台與 Worker 曾躺平約 4-5 個月，2026-12-29/30 才重新部署

## 遊戲內容
- 總關數 11,378（商店文案的 91,024 是舊數字，勿用）
- easy 2,876 / medium 2,815 / hard 3,981 / hell 1,706
- 世界名已統一取代難度名（中英）：草原 Grasslands / 天空之海 Sky Ocean /
  熔岩山脈 Magma Peaks / 虛空 Void；achievements/tasks 亦同
- 機制：11 塊，3 塊灰色固定（1+2+3 格），8 塊彩色由玩家放
- 作者本人卡在 357 關數月未過

## 架構 / Host
- app.octile.eu.cc：web app（GitLab Pages）
- api.octile.eu.cc：Cloudflare Worker（proxy、HMAC、event guard）
- opc.octile.eu.cc：後台 origin（FastAPI + SQLite 在 opc）
- Analytics dashboard：https://opc.octile.eu.cc/octile/analytics/dashboard
- 後台 docker-compose.yml 只在 opc 機器上，不在 repo，不要貼出（含明文密碼）
- Worker 原始碼唯一來源：xsw/workers/octile-worker.js
  （octile repo 的 workers/octile-proxy 是重複副本，待刪）
- 部署順序：先後台、再貼 Worker，否則新 game_id 被 validator 擋

## Telemetry（2026-12-29/30 新建）
- level_start / level_abandon 事件，client 立即送 /events，不搭 submitScore
- level 含 village（新手村 1-5 關，slot=村莊關號），與四級分開統計
- 事件 game_id 已由 tpwa_octile 改名 game_octile
  （tpwa_ 是 transport PWA 程序類，octile 是遊戲類）
  Worker 已貼上（fe656a2），後台部署後需驗證事件有進 game_octile
- 測試事件 id<=11803 排除在分析外
- platform/ota_version/app_version_code 已由 client 帶、Worker 收；
  舊 client 欄位為空 = 未更新，dashboard 顯示 web (legacy?)
- Dashboard 已加：Reported Platform、OTA Version、Abandon Funnel、
  玩家表 platform/ota/app_version 欄（xsw e1194e6）
- 已知小污染：Total Scores/Players 把事件列也算進去，待排除 game_octile
- Abandon 統計目前全撈事件在 Python 算，量大後改 SQL 聚合

## Meta 系統（原有，多數關閉）
- 體力/經驗值/金幣/鑽石/提示/成就/分享都已存在，是從舊遊戲模板抄來的
- 作者覺得俗、干擾核心玩法而關閉；原計劃分階段打開讓玩家覺得被照顧
- 分享系統一直是廢的
- 體力原意是防沉迷不是付費；新設計方向：上限 20、恢復縮短、
  且體力不可用鑽石買（切開付費嫌疑）；鑽石只換提示/復原/跳關
- 提示免費取得管道要留（每日/成就/廣告），付費買的是時間不是特權

## 商業決策（2026-12-30 討論結論）
- 買斷模式廣告打不平：1.39 實拿攤不掉買量成本，結構性不可能
- 發行商買斷不成立：他們缺流量不缺內容，Octile 缺流量多內容
- 方向：改免費 + 內購。鑽石系統現成，接 【entity-Google Play Billing¦canonical_name=Google Play】 賣鑽石包
- 既有付費玩家改版後自動全解鎖
- 賣兩種東西：提示/復原/跳關給想過關的人；
  成就稀有度/零提示徽章/分享給想證明的人（後台已有 solution verification）
- 內購記錄三層：購買事件（收據送後台跟 Google 驗證才發鑽石）、
  鑽石流水（來源/用途/餘額）、漏斗事件（商店曝光/點擊/成敗）
  走既有 events 通道，Worker guard allowlist 需擴 event_name

## Todo（依槓桿排序）
1. 驗證 game_octile 事件正常進後台（後台部署 fe656a2 後）
2. 免費版 + 內購（【entity-Google Play Billing¦canonical_name=Google Play】 + 後台收據驗證 + 鑽石打開）
3. 提示/復原/跳關打開（次數限制 + 鑽石兌換）
4. 成就稀有度 + 分享修復（有人了再做）
5. Dashboard total 排除事件列；刪 octile repo 重複 Worker 副本
6. 輪替曾曝光的 secret（xsw Worker 內 FMP key、opc compose 明文密碼）

## 作者偏好
- 一次做一件事，其他排隊不掛心
-  assignment 式的小利也吃；但 Octile 這邊品味優先於商業化速度
- 不喜歡 meta 干擾核心玩法，功能藏起來、需要的人找得到
