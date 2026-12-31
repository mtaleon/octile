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
