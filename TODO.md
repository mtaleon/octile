# Octile TODO - Future Releases

## Bugs to Fix

### 1. Normal Puzzle Keyboard Hint Invisible
**Issue:** Normal (non-DC) puzzles have `<kbd>N</kbd>` hint invisible after recent changes
**Context:**
- DC correctly hides Next button + kbd hint ✅
- But normal puzzles should show kbd hint ❌ currently invisible
**Root Cause:** Likely CSS or display style regression from today's fix
**Priority:** Medium (functional but UX degraded)
**Files to check:**
- `src/js/07-game.js:977-981` - Show logic
- `src/web/style.css` - kbd hint styles
**Created:** 2026-04-11

### 2. `<kbd>N</kbd>` Key Behavior After Win
**Issue:** After solving a puzzle, pressing `N` should move to next puzzle, but the keyboard hint needs fixing
**Context:** Related to bug #1 above - keyboard hint visibility/behavior regression
**Priority:** Medium
**Created:** 2026-04-11

---

## Verified Fixes (2026-04-11)

1. ✅ DC "N" key blocked, kbd hint hidden in DC
2. ✅ 23008 bug fixed (shows 2876 for puzzleSet 11378)
3. ✅ Score submission enabled in pure mode
4. ✅ DC puzzle number mismatch fixed (backend API authoritative)
5. ✅ Multiplier events no longer trigger in pure mode
6. ✅ All notifications disabled in D1/pure/demo mode (no meta-game interruptions)

- [ ] 中國新年風 theme（紅金、燈籠、祥雲），農曆年前上架應景
- [ ] frozen 等淺色 theme：提示黃字對比不足、塊色太接近
- [ ] 上 rewarded ads 時：拿掉 feature graphic 的 No Ads Ever、Contains ads 改 Yes、Data safety 補廣告 ID
