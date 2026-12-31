# 免費切換清單（照順序打勾）

原則：商店還在賣付費版時，production config 維持 pure=true，不要先上線新 config / terms。

## 切換前（內部測試先驗完）
- [ ] 新帳號流程：免費下載、體力、提示、世界鎖、商店購買全走一遍
- [ ] 鑽石包 300/1000/3600 可重複購買（consume 成功，不卡「已擁有」）
- [ ] receipt 驗簽：後端 OCTILE_PLAY_PUBLIC_KEY 已設定，假 receipt 被拒
- [ ] 老玩家 grandfather：舊付費安裝更新後拿到 3600 鑽，只給一次
- [ ] world_all 補償：已擁有世界每個補 1500 鑽
- [ ] 主題價格顯示 150/250/300/450（不是舊價 1500 起）
- [ ] 體力：沒放塊退出不扣、放第一塊扣 1、重進同一關不重扣、解完清除
- [ ] quit confirm 文案依狀態：未放塊 / 已扣體力
- [ ] 鑽石流水帳 reason 正常（無 stack trace）

## 切換當天（順序重要）
- [ ] 設定 grandfather.cutoff 為切換時間（避免新安裝被當老玩家）
- [ ] iap-test 合併回 main
- [ ] 部署 production config：pure=false、features 全開、themeCosts 新價
- [ ] 驗證線上 config：curl https://app.octile.eu.cc/config.json 看 pure 與 themeCosts
- [ ] 發布新版 terms / privacy（退役 terms_pure / privacy_pure）
- [ ] Play Console 改免費（不可逆，改了不能再收費）
- [ ] 商店文案 / 截圖更新為免費 + IAP 版本
- [ ] Data safety / 內容分級更新（IAP、廣告若有）
- [ ] 分階段發布，不要一次全量

## 切換後
- [ ] 用全新帳號從商店下載驗證一次完整流程
- [ ] 用舊付費安裝更新驗證 grandfather 入帳
- [ ] 盯後端 log：invalid receipt、購買失敗
- [ ] 客訴補償走 promo code 發鑽石，不退款；feedback 表單加退款申訴類別

## 功能分批上線（不要一次全開）
- 第一批（免費當天）：diamonds, energy, hints, world_lock, paid_themes,
  daily_challenge, daily_challenge_rewards, scoreboard, score_submission, blockUnsolved
    - daily_challenge_rewards 必須開，否則鑽石只有花沒有賺
- 第二批（日常）：daily_checkin, daily_tasks, today_goal
- 第三批（成就）：achievements, win_meta, elo_profile, rating_leaderboard
- 第四批（社交，等 auth 穩定）：league, messages, diamond_multiplier
- auth 目前關閉，league/messages 相依 auth，不要搶先開

## 分批時程（每批間隔 2 週到 1 個月，依當時狀況調整）
- 第 0 天：第一批，免費上架
- +2~4 週：第二批（日常），發文主打每日任務/簽到
- +4~8 週：第三批（成就），發文主打成就/段位/排行榜升級
    - scoreboard 原本就開，win_meta 開後經驗值等欄位才出現
- +8~12 週：第四批（社交），前提 auth 穩定
- 文案注意：不講「世界鎖定方式」，講「新世界」；不提主題價格調整
- 每批上線前：只測該批功能 + 鑽石收支有沒有被影響

## 重點檢查（功能相依/衝突）
- ELO 後端一直在累積但前端隱藏（elo_profile / rating_leaderboard 關閉中）
    - 第三批開啟前先查現有玩家 ELO 分布，確認不是全 0 或異常高
    - rating 分頁門檻 elo>=2000，確認有人達得到，否則開了也看不到
    - 雷達圖在 10-profile.js，跟 elo_profile 一起開
    - profile 關閉時是簡版（頭像+世界進度），開啟是完整版，兩種都要看過
- scoreboard 已開但經驗值欄位等 win_meta，第三批開後欄位變化要檢查
- daily_challenge 開、rewards 關時文案是 steam 版字串，開 rewards 後換字串要檢查
- energy.restoreCost 是死設定（沒人用），清掉避免誤會賣體力
- 體力恢復 30 分鐘/點（20 點 10 小時全滿），註解 1 per 2h 已過時
- checkin 3 鑽太小，第二批開啟前調高，否則亮點弱
- storeLinks 為空，web 版補商店連結（推廣導流）
- hints 每天免費 1 次、之後 30 鑽，確認是想要的節奏

## 排程
- 2027-01-05：轉免費，iap-test 上 production，老玩家補鑽石
- auth 首登合併：本機 vs 雲端取進度大者，禁止空雲端覆蓋本機
- auth 程式已完成，僅 feature flag 未開；開 auth 後排行榜（league/rating）順勢開
- TODO 最後批次：獎勵廣告（玩家自選換提示/體力），禁止插頁廣告；等免費後有量再評估
- batch 2 加開 auth（magic email link）；Google auth 已做但 key/token 被 Google 擋，解鎖後再開
- auth 上線前測：信進不進垃圾桶、連結點開回不回 app、token 過期時間
