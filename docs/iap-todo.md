# Octile 內購 Todo（2026-12-30）

## 已定決策
- 模式：免費 + 內購。草原全開免費；天空/熔岩/虛空付費解鎖
- 不給免費解鎖（打完前一世界不解下一世界），對付費公平
- 解鎖兩條路：直接買（單包 0.99 / 全解鎖 1.99，非消耗品可 restore）
  或鑽石 1,500（免費攢的盼頭，故意比直接買貴）
- 舊付費玩家（<20）全開
- 鑽石只買消耗品：hint 30、跳關 100、主題 1,500/2,400/4,500
- 體力不賣（防沉迷原意，上限 20、恢復縮短、不可用鑽石買）
- 防君子不防小人：本地餘額為準、離線可花、後台只記帳不守門
  例外：買鑽石的 purchaseToken 要送後台驗證才入帳（擋假收據）
- 引流：每日挑戰當引子（免費玩家嚐高難度），不做 demo caps、不主動彈推銷
  點鎖定世界 → 試玩一關 → 解鎖畫面（直接買 / 鑽石兩按鈕）
- Pack 不拆四包、人人下載（68KB，ordering 主控權+防大陸克隆，簽名驗證）
  UI 鎖未買世界；MiniPack 88 關離線底庫
- 鑽石包：300/0.99、1,000/2.99、3,600/6.99

## 經濟數字（錨：1 hint = 30 鑽）
- 首通收入：草原3 / 天空6 / 熔岩10 / 虛空15（重玩 0）
- 章節獎勵：完成一章 +chSize（公式不改，約 +33%）
- 每日挑戰獎勵 15；每日任務單項 5-25、全完成 bonus 30
- 簽到 base 3 × 連續天數（上限7）；成就已砍至舊值/3

## 已改（皆已 commit）
- [x] 成就鑽石 /3（06-economy.js）
- [x] 主題價 x3（11-init.js + config.json themeCosts）
- [x] 每日任務獎勵砍半（09-auth.js）、bonus 50→30（config）
- [x] 簽到 baseDiamonds 5→3（config）
- [x] 07-game.js 首通判定+難度表、結算顯示 _diamondsEarned

## 待掃：前後台不一致
- [x] A grade test 舊紅：寫死舊 par，已對齊 config（Playwright 16 分鐘/11 條，慎跑）
- [x] 新手村無經濟價值：已確認 checkWin 提前 return，不發鑽/EXP/體力
### 前台
- [x] ENERGY_RESTORE_COST=50 入口移除（體力不賣）
- [x] Hint 免費 1 次/天（config maxPerDay=1），之後 30 鑽
- [x] 鑽石同步 MAX 合併（09-auth 1044/1145/1175）花掉會復活
- [x] 07-game 獎勵顯示統一 _diamondsEarned（92e8a79）
- [x] blockUnsolved 世界內順序鎖、world_lock 管購買，兩層分工；flag 讀取層修好（abd0278）
- [ ] Steam 上架前全掃 demo（DEMO_LEVEL_CAPS/_isDemoMode 只影響 Electron，Android 世界鎖另計）
- [x] paid_themes：關=藏付費主題、開=顯示鎖+鑽石買，邏輯通
- [x] diamond_multiplier 先關（現況即關）；happy hours 定時 FOMO 與體力善意反向，上線前改適當獎勵
- [x] isLevelUnlocked 讀 entitlement（world_lock 時）；每日任務池同步改
- [x] DC 的 FullPack guard 拿掉（bc9ba76）
- [x] FullPack 盤點：01-data 全 fallback 無門；06-economy DC 卡門拿掉（7c0689f）；pack 人人下載（5b6b663）
- 設計註記：pack 目的是 ordering 主控權 + 防大陸克隆，簽名驗證是重點；world_lock 只鎖 UI
### 後台（xsw/octile_api.py）
- [x] 獎勵計算自己發 diamonds=1（:2042），與前台新表對齊或停發
- [x] sync MAX 合併（test 明寫 higher updates）改掉
- [x] score_diamonds 是舊紀錄 SUM、前台沒讀，已拔（xsw 4a0925a）
- [x] /level/{level}/puzzle 不驗解鎖（防君子不防小人，接受）
- [x] 後台無經濟 config 副本；EXP 對齊，PAR_TIMES 後台漏跟已對齊 30/60/90/150（xsw）
- [x] pack 簽名 key 遺失→生新鑰匙重簽（bc9ba76/d2c7fee）；待上傳 /tmp/packs 到 GitLab 機，先上傳再部署 config
- [ ] private key 備份位置：____（octile/keys/ 只存本機，gitignore）

## 內購實作（掃完再做）
- [ ] Play Console 建商品（ID 已定，config shop）：
      非消耗品 world_medium/world_hard/world_hell 0.99、world_all 1.99
      消耗品 diamonds_300 0.99、diamonds_1000 2.99、diamonds_3600 6.99
- [x] 後台收據 endpoint（token 唯一鍵防重放，xsw 2ac8378）；Google 真驗證未接（verified=0）
- [x] Worker guard 漏斗事件 shop_view/click、purchase_success/fail（待部署 worker）
- [x] Android Billing 7.1.1 + JS bridge（89ab675，本機 gradle SSL 編不了，待 CI）
- [x] 解鎖畫面 UI（買世界/買全部/鑽石解鎖/還原，餘額不足顯示差額）；試玩一關未做
- [x] web 無收費：88 關 cap（50/20/10/8）+ Play Store CTA，每日挑戰不砍；
      config webCap 預設關，免費化當天開；unlock_all 不受 cap
- [x] ~~購買後觸發 FullPack 下載~~ pack 人人下載，作廢
- [x] 舊付費玩家送全開+3600鑽，三層判定（xsw 42bcc00 + 前端）：
      1. 自動：octile_first_seen 蓋章 < config grandfather.cutoff
      2. email magic link：/auth/me grandfather_eligible（帳號註冊 < cutoff）
      3. 自助領按鈕：不驗證，後台上限 100 + 截止日（預設 cutoff+180天）
      免費化時設定：config grandfather.cutoff + 後台 OCTILE_GRANDFATHER_CUTOFF 同日
      注意：first_seen 蓋章版要先上架一陣子，舊玩家更新到才有章
- [ ] 驗證 game_octile 事件進後台（handoff todo #1）
- [x] /level total=23008 是預設 transforms=8 的 easy 數；前台改跟 puzzleSet，DC 保持 8（176e2d5）

## 以後
- [ ] 節日主題包（halloween 已在 themeCosts，低成本應景更新）
- [ ] 主題捲動定位用 THEMES 索引非 visibleThemes，pure 下付費主題為當前時捲錯位（不傷功能）
