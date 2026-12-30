// --- Energy System ---
var ENERGY_MAX = 5;
var ENERGY_RESTORE_COST = 50;
var ENERGY_RECOVERY_PERIOD = 10 * 60 * 60; // 10 hours full refill (1 per 2h)
var ENERGY_PER_SECOND = ENERGY_MAX / ENERGY_RECOVERY_PERIOD;

function getEnergyState() {
  try {
    const raw = localStorage.getItem('octile_energy');
    if (raw) {
      const state = JSON.parse(raw);
      const now = Date.now();
      const elapsedSec = Math.max(0, (now - state.ts) / 1000);
      const recovered = elapsedSec * ENERGY_PER_SECOND;
      const points = Math.min(ENERGY_MAX, state.points + recovered);
      return { points, ts: now };
    }
  } catch (e) {}
  return { points: ENERGY_MAX, ts: Date.now() };
}

function saveEnergyState(points) {
  localStorage.setItem('octile_energy', JSON.stringify({ points, ts: Date.now() }));
}

function deductEnergy(cost) {
  if (!_feature('energy')) return;
  if (_debugUnlimitedEnergy) return;
  const state = getEnergyState();
  const newPoints = Math.max(0, state.points - cost);
  saveEnergyState(newPoints);
  updateEnergyDisplay();
}

function hasEnoughEnergy(puzzleNumber) {
  // Already charged for this unsolved puzzle: re-entry is free
  if (puzzleNumber) {
    try {
      var _m = JSON.parse(localStorage.getItem('octile_energy_charged') || '{}');
      if (_m[puzzleNumber] !== undefined) return true;
    } catch (e) {}
  }
  if (!_feature('energy')) return true;
  if (_debugUnlimitedEnergy) return true;
  // First puzzle of the day is always free
  const stats = getDailyStats();
  if (stats.puzzles === 0) return true;
  return getEnergyState().points >= 1;
}

function energyCost(_elapsedSec) {
  // First puzzle of the day is free
  const stats = getDailyStats();
  if (stats.puzzles === 0) return 0;
  return 1; // flat cost
}

var _lastEnergyValue = -1;
function updateEnergyDisplay() {
  const display = document.getElementById('energy-display');
  if (!_feature('energy')) { display.style.display = 'none'; return; }
  display.style.display = '';
  const state = getEnergyState();
  const pts = state.points;
  const plays = Math.floor(pts);
  const valueEl = document.getElementById('energy-value');
  // Show as plays remaining; add +1 visual if first daily puzzle is free
  const stats = getDailyStats();
  const freePlay = stats.puzzles === 0 ? 1 : 0;
  var newVal = plays + freePlay;
  valueEl.textContent = newVal;
  display.classList.remove('low', 'empty');
  if (newVal <= 0) display.classList.add('empty');
  else if (newVal <= 2) display.classList.add('low');
  if (_lastEnergyValue >= 0 && newVal !== _lastEnergyValue && display.animate) {
    display.animate([
      { transform: 'scale(1)', offset: 0 },
      { transform: 'scale(1.4)', offset: 0.25 },
      { transform: 'scale(0.85)', offset: 0.55 },
      { transform: 'scale(1.1)', offset: 0.8 },
      { transform: 'scale(1)', offset: 1 }
    ], { duration: 600, easing: 'ease-out' });
  }
  _lastEnergyValue = newVal;
}

function getDailyStats() {
  const today = new Date().toISOString().slice(0, 10);
  try {
    const raw = localStorage.getItem('octile_energy_day');
    if (raw) {
      const data = JSON.parse(raw);
      if (data.date === today) return data;
    }
  } catch (e) {}
  return { date: today, puzzles: 0, spent: 0 };
}

function updateDailyStats(cost) {
  const stats = getDailyStats();
  stats.puzzles += 1;
  stats.spent += cost;
  localStorage.setItem('octile_energy_day', JSON.stringify(stats));
}

// Charge once per unsolved puzzle, on first placement. Re-entering the
// same puzzle is free until solved; solving clears the charge record.
function chargeEnergyForPuzzle() {
  if (!_feature('energy')) return;
  if (typeof _villageLevel !== 'undefined' && _villageLevel) return;
  if (typeof _isDailyChallenge !== 'undefined' && _isDailyChallenge) return;
  if (typeof currentPuzzleNumber === 'undefined' || !currentPuzzleNumber) return;
  var map = {};
  try { map = JSON.parse(localStorage.getItem('octile_energy_charged') || '{}'); } catch (e) {}
  if (map[currentPuzzleNumber] !== undefined) return;
  var cost = energyCost(0);
  deductEnergy(cost);
  updateDailyStats(cost);
  map[currentPuzzleNumber] = cost;
  localStorage.setItem('octile_energy_charged', JSON.stringify(map));
}
function clearEnergyCharge(puzzleNumber) {
  var map = {};
  try { map = JSON.parse(localStorage.getItem('octile_energy_charged') || '{}'); } catch (e) {}
  var cost = map[puzzleNumber];
  delete map[puzzleNumber];
  localStorage.setItem('octile_energy_charged', JSON.stringify(map));
  return cost;
}

function formatTimeHMS(totalSec) {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = Math.floor(totalSec % 60);
  return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function showEnergyModal(isOutOfEnergy) {
  const state = getEnergyState();
  const pts = state.points;
  const plays = Math.floor(pts);
  const stats = getDailyStats();
  const freePlay = stats.puzzles === 0 ? 1 : 0;
  const totalPlays = plays + freePlay;

  const titleEl = document.getElementById('energy-modal-title');
  titleEl.textContent = isOutOfEnergy ? t('energy_break_title') : t('energy_title');

  const bar = document.getElementById('energy-bar');
  const pct = (pts / ENERGY_MAX) * 100;
  bar.style.width = pct + '%';
  bar.classList.remove('low', 'empty');
  if (totalPlays <= 0) bar.classList.add('empty');
  else if (totalPlays <= 2) bar.classList.add('low');

  // Plays remaining
  document.getElementById('energy-points-display').textContent = t('energy_plays').replace('{n}', totalPlays);

  // Recovery info
  const recoveryEl = document.getElementById('energy-recovery-info');
  if (pts >= ENERGY_MAX) {
    recoveryEl.style.display = 'none';
  } else {
    const secsToNext = Math.ceil((Math.ceil(pts) + 1 - pts) / ENERGY_PER_SECOND);
    const secsToFull = Math.ceil((ENERGY_MAX - pts) / ENERGY_PER_SECOND);
    recoveryEl.style.display = '';
    recoveryEl.innerHTML = t('energy_next_play').replace('{time}', formatTimeHMS(secsToNext)) +
      '<br>' + t('energy_full_in').replace('{time}', formatTimeHMS(secsToFull));
  }

  // Daily stats
  document.getElementById('energy-daily-stats').textContent = t('energy_today').replace('{n}', stats.puzzles).replace('{cost}', stats.spent);

  // Tip area — context-sensitive messaging
  const tipEl = document.getElementById('energy-tip');
  tipEl.style.display = '';
  if (isOutOfEnergy) {
    // "Take a break" — caring, with time info
    const secsToNext = Math.ceil((1 - (pts % 1 || 0)) / ENERGY_PER_SECOND);
    tipEl.innerHTML = t('energy_break_msg').replace('{time}', formatTimeHMS(secsToNext)).replace(/\n/g, '<br>')
      + '<br><br><em>' + t('energy_break_quote') + '</em>';
  } else if (totalPlays === 1) {
    // Soft warning — "1 puzzle left, break might be nice"
    tipEl.innerHTML = t('energy_last_one');
  } else if (freePlay) {
    tipEl.innerHTML = t('energy_free_hint').replace(/\n/g, '<br>');
  } else {
    tipEl.textContent = t('energy_tip');
    tipEl.style.display = totalPlays <= 3 ? '' : 'none';
  }

  document.getElementById('energy-restore-btn').classList.remove('show');

  document.getElementById('energy-modal').classList.add('show');
}

// --- Achievement System ---
// --- EXP + Diamond System ---
var EXP_BASE = { easy: 100, medium: 250, hard: 750, hell: 2000 };
var PAR_TIMES = { easy: 60, medium: 90, hard: 120, hell: 180 };

// Migrate old coins to EXP on first load
(function _migrateCoinsToExp() {
  if (localStorage.getItem('octile_exp') === null && localStorage.getItem('octile_coins') !== null) {
    localStorage.setItem('octile_exp', localStorage.getItem('octile_coins'));
  }
})();

function getExp() {
  return parseInt(localStorage.getItem('octile_exp') || '0');
}

function addExp(amount) {
  const total = getExp() + amount;
  localStorage.setItem('octile_exp', total);
  updateExpDisplay();
  return total;
}

var _lastExpValue = 0;
function updateExpDisplay() {
  const el = document.getElementById('exp-value');
  if (!el) return;
  var newVal = getExp();
  el.textContent = newVal.toLocaleString();
  if (newVal > _lastExpValue && _lastExpValue > 0 && el.animate) {
    el.animate([
      { transform: 'scale(1)', color: '#f1c40f' },
      { transform: 'scale(2)', color: '#fff', offset: 0.25 },
      { transform: 'scale(0.85)', color: '#ffe066', offset: 0.6 },
      { transform: 'scale(1.1)', color: '#f1c40f', offset: 0.8 },
      { transform: 'scale(1)', color: '#f1c40f' }
    ], { duration: 800, easing: 'ease-out' });
  }
  _lastExpValue = newVal;
}

function getDiamonds() {
  return parseInt(localStorage.getItem('octile_diamonds') || '0');
}

function addDiamonds(amount, reason) {
  if (!amount && !reason) return getDiamonds();
  const total = Math.max(0, getDiamonds() + amount);
  localStorage.setItem('octile_diamonds', total);
  try {
    var log = JSON.parse(localStorage.getItem('octile_diamond_log') || '[]');
    log.push({ t: Date.now(), amount: amount, balance: total,
      reason: reason || ((new Error().stack || '').split('\n')[2] || '').trim().slice(0, 60) });
    if (log.length > 200) log = log.slice(-200);
    localStorage.setItem('octile_diamond_log', JSON.stringify(log));
  } catch (e) {}
  updateDiamondDisplay();
  if (amount > 0) fxDiamondSparkle(document.getElementById('diamond-display'));
  return total;
}

// --- Grandfathering old paid players (free conversion) ---
// Stamp first-seen now; installs stamped before config grandfather.cutoff
// are old paid players. Email layer: /auth/me grandfather_eligible.
// Self-claim layer: POST /grandfather/claim (cap 100 + deadline, backend).
if (!localStorage.getItem('octile_first_seen')) {
  localStorage.setItem('octile_first_seen', String(Date.now()));
}
function grantGrandfather() {
  if (localStorage.getItem('octile_grandfather') === '1') return false;
  localStorage.setItem('octile_grandfather', '1');
  localStorage.setItem('octile_unlock_all', '1');
  addDiamonds(_cfg('grandfather.diamonds', 3600), 'grandfather');
  if (typeof showSimpleToast === 'function') showSimpleToast('🎁', t('grandfather_granted'), 6000);
  return true;
}
function checkGrandfatherAuto() {
  var cutoff = _cfg('grandfather.cutoff', null);
  if (!cutoff) return;
  var seen = parseInt(localStorage.getItem('octile_first_seen') || '0');
  if (seen && seen < Date.parse(cutoff)) grantGrandfather();
}
function claimGrandfather() {
  var key = (typeof getBrowserUUID === 'function') ? getBrowserUUID() : '';
  fetch(WORKER_URL + '/grandfather/claim', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ claim_key: key, source: 'self' })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (d.status === 'granted') grantGrandfather();
    else if (typeof showSimpleToast === 'function') showSimpleToast('⏳', t('grandfather_closed'), 4000);
  }).catch(function() {});
}

// --- Shop / IAP (Android Play Billing via OctileBridge) ---
var _billingPrices = {};
window.onBillingPrices = function(prices) { _billingPrices = prices || {}; };
window.onBillingError = function(msg) { console.warn('[billing]', msg);
  if (typeof _sendFunnelEvent === 'function') _sendFunnelEvent('purchase_fail', {}); };
window.onBillingPurchase = function(productId, token, orderId, signedData, signature) {
  fetch(WORKER_URL + '/iap/receipt', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ product_id: productId, purchase_token: token,
      order_id: orderId || '', signed_data: signedData || '', signature: signature || '', browser_uuid: (typeof getBrowserUUID === 'function') ? getBrowserUUID() : '' })
  }).then(function(r) { return r.json(); }).then(function(d) {
    if (d.status !== 'granted' && d.status !== 'already') return;
    if (typeof _sendFunnelEvent === 'function') _sendFunnelEvent('purchase_success', { product_id: productId });
    var isNew = false;
    if (productId === 'world_all') {
      if (localStorage.getItem('octile_unlock_all') !== '1') {
        var owned = ['medium','hard','hell'].filter(function(w){
          return localStorage.getItem('octile_unlock_' + w) === '1'; }).length;
        isNew = true;
        addDiamonds(0, 'purchase:world_all');
        if (owned > 0) addDiamonds(owned * 1500, 'world_all_compensation');
      }
      localStorage.setItem('octile_unlock_all', '1');
    }
    else if (productId.indexOf('world_') === 0) {
      if (localStorage.getItem('octile_unlock_' + productId.slice(6)) !== '1') {
        isNew = true; addDiamonds(0, 'purchase:' + productId);
      }
      localStorage.setItem('octile_unlock_' + productId.slice(6), '1');
    }
    else if (d.status === 'granted' && d.diamonds > 0) { isNew = true; addDiamonds(d.diamonds, 'iap:' + productId); }
    if (productId.indexOf('diamonds_') === 0 && window.OctileBridge)
      OctileBridge.billingConsume(token);
    if (isNew && typeof showSimpleToast === 'function') showSimpleToast('🔓', t('unlock_done'), 3000);
    if (typeof renderWorldHub === 'function') renderWorldHub();
  }).catch(function() {});
};
function _shopPrice(productId, fallbackUsd) {
  return _billingPrices[productId] || ('$' + fallbackUsd.toFixed(2));
}
function buyProduct(productId) {
  if (typeof _sendFunnelEvent === 'function') _sendFunnelEvent('shop_click', { product_id: productId });
  if (window.OctileBridge && OctileBridge.billingBuy) OctileBridge.billingBuy(productId);
  else if (typeof showSimpleToast === 'function') showSimpleToast('📱', t('shop_unavailable'), 4000);
}
function showUnlockModal(level) {
  if (typeof _sendFunnelEvent === 'function') _sendFunnelEvent('shop_view', { level: level });
  var shop = _cfg('shop.worlds', {});
  var item = shop[level]; if (!item) return;
  var balance = getDiamonds(), cost = item.diamonds;
  var links = [{
    text: t('unlock_buy_all').replace('{price}', _shopPrice(shop.all.productId, shop.all.priceUsd)),
    action: function() { buyProduct(shop.all.productId); }
  }];
  if (balance >= cost) links.push({
    text: t('unlock_diamonds').replace('{cost}', cost).replace('{balance}', balance),
    action: function() {
      addDiamonds(-cost, 'unlock:' + level);
      localStorage.setItem('octile_unlock_' + level, '1');
      if (typeof renderWorldHub === 'function') renderWorldHub();
    }
  });
  links.push({ text: t('unlock_restore'), action: function() {
    if (window.OctileBridge && OctileBridge.billingRestore) OctileBridge.billingRestore();
  }});
  showRewardModal({
    title: t('unlock_world_title').replace('{level}', t('level_' + level)),
    reason: balance >= cost ? '' :
      t('unlock_diamonds_short').replace('{cost}', cost).replace('{short}', cost - balance),
    hideRewards: true,
    primary: {
      text: t('unlock_buy_world').replace('{level}', t('level_' + level))
        .replace('{price}', _shopPrice(item.productId, item.priceUsd)),
      action: function() { buyProduct(item.productId); }
    },
    links: links
  });
}

function showDiamondHistory() {
  var log = [];
  try { log = JSON.parse(localStorage.getItem('octile_diamond_log') || '[]'); } catch (e) {}
  var links = log.slice(-10).reverse().map(function(e) {
    var d = new Date(e.t);
    var when = (d.getMonth()+1) + '/' + d.getDate() + ' ' +
      String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
    return { text: when + '  ' + (e.amount > 0 ? '+' : '') + e.amount +
      ' 💎 → ' + e.balance + '  ' + e.reason, action: function() { showDiamondHistory(); } };
  });
  showRewardModal({ title: t('shop_history_title'),
    reason: links.length ? '' : t('shop_history_empty'), hideRewards: true,
    primary: { text: t('reward_continue') }, links: links });
}

function showShopModal() {
  if (typeof _sendFunnelEvent === 'function') _sendFunnelEvent('shop_view', { level: 'shop' });
  var shop = _cfg('shop', {});
  var worlds = shop.worlds || {}, packs = shop.diamonds || [];
  var allOwned = localStorage.getItem('octile_unlock_all') === '1';
  var links = [];
  packs.forEach(function(pack) {
    links.push({ text: t('shop_diamonds').replace('{amount}', pack.amount.toLocaleString())
      .replace('{price}', _shopPrice(pack.productId, pack.priceUsd)),
      action: function() { buyProduct(pack.productId); } });
  });
  ['medium','hard','hell'].forEach(function(w) {
    if (allOwned || !worlds[w] || isWorldOwned(w)) return;
    links.push({ text: t('unlock_buy_world').replace('{level}', t('level_' + w))
      .replace('{price}', _shopPrice(worlds[w].productId, worlds[w].priceUsd)),
      action: function() { buyProduct(worlds[w].productId); } });
  });
  links.push({ text: t('unlock_restore'), action: function() {
    if (window.OctileBridge && OctileBridge.billingRestore) OctileBridge.billingRestore();
  }});
  links.push({ text: t('shop_history'), action: function() { showDiamondHistory(); } });
  showRewardModal({
    title: t('shop_title'),
    reason: allOwned ? t('shop_owned_all')
      : t('shop_balance').replace('{balance}', getDiamonds().toLocaleString()),
    hideRewards: true,
    primary: allOwned || !worlds.all ? { text: t('reward_continue') } : {
      text: t('unlock_buy_all').replace('{price}', _shopPrice(worlds.all.productId, worlds.all.priceUsd)),
      action: function() { buyProduct(worlds.all.productId); }
    },
    links: links
  });
}

var _diamondAnimFrame = 0;
function updateDiamondDisplay() {
  const el = document.getElementById('diamond-value');
  if (!el) return;
  var target = getDiamonds();
  var current = parseInt(el.textContent.replace(/,/g, '')) || 0;
  if (current === target || !el.animate) { el.textContent = target.toLocaleString(); return; }
  if (_diamondAnimFrame) cancelAnimationFrame(_diamondAnimFrame);
  var start = performance.now(), dur = 800;
  var from = current, diff = target - from;
  function tick(now) {
    var t = Math.min((now - start) / dur, 1);
    t = 1 - Math.pow(1 - t, 3); // ease-out cubic
    el.textContent = Math.round(from + diff * t).toLocaleString();
    if (t < 1) _diamondAnimFrame = requestAnimationFrame(tick);
    else _diamondAnimFrame = 0;
  }
  _diamondAnimFrame = requestAnimationFrame(tick);
}

// --- Diamond Purchase Confirmation Dialog ---
let _dpOnConfirm = null;
let _dpReason = 'spend';
function showDiamondPurchase(itemName, cost, onConfirm, reason) {
  _dpOnConfirm = onConfirm;
  _dpReason = reason || 'spend';
  const balance = getDiamonds();
  document.getElementById('dp-title').textContent = t('dp_title');
  document.getElementById('dp-item-name').textContent = itemName;
  document.getElementById('dp-cost-label').textContent = t('dp_cost_label');
  document.getElementById('dp-cost-value').textContent = cost.toLocaleString() + ' \uD83D\uDC8E';
  document.getElementById('dp-balance-label').textContent = t('dp_balance_label');
  document.getElementById('dp-balance-value').textContent = balance.toLocaleString() + ' \uD83D\uDC8E';
  const insuffEl = document.getElementById('dp-insufficient');
  const confirmBtn = document.getElementById('dp-confirm');
  if (balance < cost) {
    insuffEl.textContent = t('dp_insufficient');
    confirmBtn.disabled = true;
  } else {
    insuffEl.textContent = '';
    confirmBtn.disabled = false;
  }
  document.getElementById('dp-cancel').textContent = t('dp_cancel');
  confirmBtn.textContent = t('dp_confirm');
  confirmBtn.onclick = () => {
    addDiamonds(-cost, _dpReason);
    document.getElementById('diamond-purchase-modal').classList.remove('show');
    if (_dpOnConfirm) _dpOnConfirm();
    _dpOnConfirm = null;
  };
  document.getElementById('diamond-purchase-modal').classList.add('show');
}
document.getElementById('dp-cancel').addEventListener('click', () => {
  document.getElementById('diamond-purchase-modal').classList.remove('show');
  _dpOnConfirm = null;
});
document.getElementById('diamond-purchase-modal').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) {
    e.currentTarget.classList.remove('show');
    _dpOnConfirm = null;
  }
});

// Skill grade: S/A/B based on par time and hints used this puzzle
function calcSkillGrade(level, elapsed) {
  const par = PAR_TIMES[level] || 90;
  const noHint = _hintsThisPuzzle === 0;
  if (elapsed <= par && noHint) return 'S';
  if (elapsed <= par * 2 || noHint) return 'A';
  return 'B';
}

function gradeMultiplier(grade) {
  if (grade === 'S') return 2.0;
  if (grade === 'A') return 1.5;
  return 1.0;
}

function calcPuzzleExp(level, elapsed) {
  const base = EXP_BASE[level] || 100;
  const grade = calcSkillGrade(level, elapsed);
  return Math.round(base * gradeMultiplier(grade));
}

function getChaptersCompleted() {
  return parseInt(localStorage.getItem('octile_chapters_completed') || '0');
}

function incrementChaptersCompleted() {
  const n = getChaptersCompleted() + 1;
  localStorage.setItem('octile_chapters_completed', n);
  return n;
}

// Daily check-in with streak combo
function getDailyCheckin() {
  try { return JSON.parse(localStorage.getItem('octile_daily_checkin') || '{}'); }
  catch { return {}; }
}

function doDailyCheckin() {
  const today = new Date().toISOString().slice(0, 10);
  const data = getDailyCheckin();
  if (data.lastDate === today) return null; // already checked in today
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  let combo = 1;
  if (data.lastDate === yesterday) {
    combo = (data.combo || 0) + 1;
  }
  const baseDiamonds = _cfg('checkin.baseDiamonds', 5);
  // Combo bonus: day1=5, day2=10, day3=15... capped at day7=35, then repeats
  const comboDay = Math.min(combo, _cfg('checkin.comboCap', 7));
  const reward = baseDiamonds * comboDay;
  const newData = { lastDate: today, combo: combo };
  localStorage.setItem('octile_daily_checkin', JSON.stringify(newData));
  addDiamonds(reward, 'daily_checkin');
  return { reward, combo };
}

function showDailyCheckinToast(reward, combo) {
  // disable all toast
  return;
  const toast = document.getElementById('achieve-toast');
  toast.querySelector('.toast-icon').textContent = '\uD83D\uDC8E';
  toast.querySelector('.toast-label').textContent = t('daily_checkin');
  toast.querySelector('.toast-name').textContent = t('daily_checkin_reward').replace('{diamonds}', reward).replace('{combo}', combo);
  toast.classList.add('show');
  toast.style.cursor = 'pointer';
  toast.onclick = function() {
    toast.classList.remove('show');
    if (achieveToastTimer) { clearTimeout(achieveToastTimer); achieveToastTimer = null; }
    showGoalsModal('tasks');
  };
  if (achieveToastTimer) clearTimeout(achieveToastTimer);
  achieveToastTimer = setTimeout(() => { toast.classList.remove('show'); achieveToastTimer = null; }, 3500);
}

function getClaimedAchievements() {
  try { return JSON.parse(localStorage.getItem('octile_ach_claimed') || '{}'); }
  catch { return {}; }
}

function claimAchievementDiamonds(achId) {
  const claimed = getClaimedAchievements();
  if (claimed[achId]) return 0;
  const ach = ACHIEVEMENTS.find(a => a.id === achId);
  if (!ach) return 0;
  claimed[achId] = Date.now();
  localStorage.setItem('octile_ach_claimed', JSON.stringify(claimed));
  addDiamonds(ach.diamonds, 'achievement:' + achId);
  return ach.diamonds;
}

const ACHIEVEMENTS = [
  // Milestone: unique puzzles solved
  { id: 'first_solve',   icon: '\uD83C\uDFAF', cat: 'milestone', diamonds: 15,   check: s => s.unique >= 1 },
  { id: 'solve_10',      icon: '\u2B50',         cat: 'milestone', diamonds: 35,  check: s => s.unique >= 10 },
  { id: 'solve_50',      icon: '\uD83C\uDF1F',   cat: 'milestone', diamonds: 65,  check: s => s.unique >= 50 },
  { id: 'solve_100',     icon: '\uD83D\uDD25',   cat: 'milestone', diamonds: 165,  check: s => s.unique >= 100 },
  { id: 'solve_500',     icon: '\uD83D\uDC8E',   cat: 'milestone', diamonds: 335, check: s => s.unique >= 500 },
  { id: 'solve_1000',    icon: '\uD83D\uDC51',   cat: 'milestone', diamonds: 665, check: s => s.unique >= 1000 },
  { id: 'solve_5000',    icon: '\uD83C\uDFC6',   cat: 'milestone', diamonds: 1665, check: s => s.unique >= 5000 },
  { id: 'solve_all',     icon: '\uD83C\uDF0C',   cat: 'milestone', diamonds: 16665,check: s => s.unique >= getEffectivePuzzleCount() },
  // Speed
  { id: 'speed_60',      icon: '\u23F1\uFE0F',   cat: 'speed', diamonds: 35,  check: s => s.elapsed <= 60 },
  { id: 'speed_45',      icon: '\u23F3',          cat: 'speed', diamonds: 65,  check: s => s.elapsed <= 45 },
  { id: 'speed_30',      icon: '\u26A1',          cat: 'speed', diamonds: 100,  check: s => s.elapsed <= 30 },
  { id: 'speed_15',      icon: '\uD83D\uDE80',   cat: 'speed', diamonds: 165,  check: s => s.elapsed <= 15 },
  // Dedication
  { id: 'total_20',      icon: '\uD83D\uDD01',   cat: 'dedication', diamonds: 35,  check: s => s.total >= 20 },
  { id: 'total_100',     icon: '\uD83D\uDCAA',   cat: 'dedication', diamonds: 100,  check: s => s.total >= 100 },
  { id: 'total_500',     icon: '\uD83C\uDFCB\uFE0F', cat: 'dedication', diamonds: 165,  check: s => s.total >= 500 },
  { id: 'total_1000',    icon: '\uD83C\uDF96\uFE0F', cat: 'dedication', diamonds: 335, check: s => s.total >= 1000 },
  // Streak (consecutive days)
  { id: 'streak_3',      icon: '\uD83D\uDD25',   cat: 'streak', diamonds: 15,   check: s => s.streak >= 3 },
  { id: 'streak_7',      icon: '\uD83C\uDF08',   cat: 'streak', diamonds: 35,  check: s => s.streak >= 7 },
  { id: 'streak_30',     icon: '\u2604\uFE0F',   cat: 'streak', diamonds: 100,  check: s => s.streak >= 30 },
  { id: 'streak_100',    icon: '\uD83C\uDF0B',   cat: 'streak', diamonds: 165,  check: s => s.streak >= 100 },
  { id: 'streak_200',    icon: '\uD83C\uDF0A',   cat: 'streak', diamonds: 335, check: s => s.streak >= 200 },
  { id: 'streak_300',    icon: '\uD83C\uDF0D',   cat: 'streak', diamonds: 500, check: s => s.streak >= 300 },
  { id: 'streak_365',    icon: '\uD83C\uDF89',   cat: 'streak', diamonds: 665, check: s => s.streak >= 365 },
  // Special
  { id: 'no_hint',       icon: '\uD83E\uDDD0',   cat: 'special', diamonds: 35,  check: s => s.noHint },
  { id: 'five_in_day',   icon: '\uD83C\uDF86',   cat: 'special', diamonds: 50,  check: s => s.dailyCount >= 5 },
  { id: 'ten_in_day',    icon: '\uD83D\uDCAF',   cat: 'special', diamonds: 100,  check: s => s.dailyCount >= 10 },
  { id: 'night_owl',     icon: '\uD83E\uDD89',   cat: 'special', diamonds: 35,  check: s => { const h = new Date().getHours(); return h >= 0 && h < 5 && s.justSolved; } },
  { id: 'night_100',     icon: '\uD83C\uDF19',   cat: 'special', diamonds: 165,  check: s => s.nightSolves >= 100 },
  { id: 'morning_100',   icon: '\uD83C\uDF05',   cat: 'special', diamonds: 165,  check: s => s.morningSolves >= 100 },
  { id: 'rank_1',        icon: '\uD83E\uDD47',   cat: 'special', diamonds: 335, check: s => s.isRank1 },
  { id: 'weekend',       icon: '\uD83C\uDFD6\uFE0F', cat: 'special', diamonds: 15,   check: s => { const d = new Date().getDay(); return (d === 0 || d === 6) && s.justSolved; } },
  // Level progress
  { id: 'easy_100',      icon: '\uD83C\uDF3F',   cat: 'levels', diamonds: 65,  check: s => s.levelEasy >= 100 },
  { id: 'easy_1000',     icon: '\uD83C\uDF3E',   cat: 'levels', diamonds: 335, check: s => s.levelEasy >= 1000 },
  { id: 'medium_100',    icon: '\uD83D\uDD36',   cat: 'levels', diamonds: 100,  check: s => s.levelMedium >= 100 },
  { id: 'medium_1000',   icon: '\uD83D\uDD37',   cat: 'levels', diamonds: 500, check: s => s.levelMedium >= 1000 },
  { id: 'hard_100',      icon: '\uD83D\uDD38',   cat: 'levels', diamonds: 165,  check: s => s.levelHard >= 100 },
  { id: 'hard_1000',     icon: '\uD83D\uDD39',   cat: 'levels', diamonds: 665, check: s => s.levelHard >= 1000 },
  { id: 'hell_100',      icon: '\uD83D\uDD3A',   cat: 'levels', diamonds: 265,  check: s => s.levelHell >= 100 },
  { id: 'hell_1000',     icon: '\uD83D\uDD3B',   cat: 'levels', diamonds: 1000, check: s => s.levelHell >= 1000 },
  // Chapter milestones
  { id: 'chapter_1',     icon: '\uD83D\uDCD6',   cat: 'milestone', diamonds: 35,  check: s => s.chaptersCompleted >= 1 },
  { id: 'chapter_10',    icon: '\uD83D\uDCDA',   cat: 'milestone', diamonds: 165,  check: s => s.chaptersCompleted >= 10 },
  { id: 'chapter_50',    icon: '\uD83C\uDFF0',   cat: 'milestone', diamonds: 665, check: s => s.chaptersCompleted >= 50 },
  { id: 'chapter_100',   icon: '\uD83C\uDF1F',   cat: 'milestone', diamonds: 1665, check: s => s.chaptersCompleted >= 100 },
  // World Conqueror (one per world)
  { id: 'conquer_easy',  icon: '\uD83C\uDF3F',   cat: 'special', diamonds: 665,  check: s => s.levelEasy >= s.totalEasy && s.totalEasy > 0 },
  { id: 'conquer_medium',icon: '\uD83C\uDF0A',   cat: 'special', diamonds: 1000,  check: s => s.levelMedium >= s.totalMedium && s.totalMedium > 0 },
  { id: 'conquer_hard',  icon: '\uD83C\uDF0B',   cat: 'special', diamonds: 1665,  check: s => s.levelHard >= s.totalHard && s.totalHard > 0 },
  { id: 'conquer_hell',  icon: '\uD83C\uDF0C',   cat: 'special', diamonds: 3335, check: s => s.levelHell >= s.totalHell && s.totalHell > 0 },
  // Monthly: solve at least one puzzle in each month
  { id: 'month_1',  icon: '\u2744\uFE0F',   cat: 'monthly', diamonds: 15,  check: s => s.months && s.months[0] },
  { id: 'month_2',  icon: '\uD83C\uDF38',   cat: 'monthly', diamonds: 15,  check: s => s.months && s.months[1] },
  { id: 'month_3',  icon: '\uD83C\uDF31',   cat: 'monthly', diamonds: 15,  check: s => s.months && s.months[2] },
  { id: 'month_4',  icon: '\uD83C\uDF27\uFE0F', cat: 'monthly', diamonds: 15,  check: s => s.months && s.months[3] },
  { id: 'month_5',  icon: '\uD83C\uDF3B',   cat: 'monthly', diamonds: 15,  check: s => s.months && s.months[4] },
  { id: 'month_6',  icon: '\u2600\uFE0F',   cat: 'monthly', diamonds: 15,  check: s => s.months && s.months[5] },
  { id: 'month_7',  icon: '\uD83C\uDF34',   cat: 'monthly', diamonds: 15,  check: s => s.months && s.months[6] },
  { id: 'month_8',  icon: '\uD83C\uDF1E',   cat: 'monthly', diamonds: 15,  check: s => s.months && s.months[7] },
  { id: 'month_9',  icon: '\uD83C\uDF42',   cat: 'monthly', diamonds: 15,  check: s => s.months && s.months[8] },
  { id: 'month_10', icon: '\uD83C\uDF83',   cat: 'monthly', diamonds: 15,  check: s => s.months && s.months[9] },
  { id: 'month_11', icon: '\uD83C\uDF41',   cat: 'monthly', diamonds: 15,  check: s => s.months && s.months[10] },
  { id: 'month_12', icon: '\uD83C\uDF84',   cat: 'monthly', diamonds: 15,  check: s => s.months && s.months[11] },
  { id: 'spring',     icon: '\uD83C\uDF38', cat: 'monthly', diamonds: 65,  check: s => s.months && s.months[2] && s.months[3] && s.months[4] },
  { id: 'summer',     icon: '\u2600\uFE0F', cat: 'monthly', diamonds: 65,  check: s => s.months && s.months[5] && s.months[6] && s.months[7] },
  { id: 'autumn',     icon: '\uD83C\uDF42', cat: 'monthly', diamonds: 65,  check: s => s.months && s.months[8] && s.months[9] && s.months[10] },
  { id: 'winter',     icon: '\u2744\uFE0F', cat: 'monthly', diamonds: 65,  check: s => s.months && s.months[11] && s.months[0] && s.months[1] },
  { id: 'half_year',  icon: '\uD83C\uDF17', cat: 'monthly', diamonds: 165,  check: s => s.months && s.months.filter(Boolean).length >= 6 },
  { id: 'all_months', icon: '\uD83C\uDF0D', cat: 'monthly', diamonds: 335, check: s => s.months && s.months.every(Boolean) },
];

function getUnlockedAchievements() {
  try { return JSON.parse(localStorage.getItem('octile_achievements') || '{}'); }
  catch { return {}; }
}

function saveUnlockedAchievements(data) {
  localStorage.setItem('octile_achievements', JSON.stringify(data));
}

function getStreak() {
  try {
    const data = JSON.parse(localStorage.getItem('octile_streak') || '{}');
    const today = new Date().toISOString().slice(0, 10);
    if (data.lastDate === today) return data;
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    if (data.lastDate === yesterday) return { lastDate: today, count: data.count + 1 };
    return { lastDate: today, count: 1 };
  } catch { return { lastDate: new Date().toISOString().slice(0, 10), count: 1 }; }
}

function updateStreak() {
  const streak = getStreak();
  streak.lastDate = new Date().toISOString().slice(0, 10);
  localStorage.setItem('octile_streak', JSON.stringify(streak));
  return streak.count;
}

let achieveToastTimer = null;
function showAchieveToast(achievement) {
  if (_isPureMode) return; // Global kill switch
  // Disable in pure/D1/demo mode
  if (!_feature('achievements')) return;

  const toast = document.getElementById('achieve-toast');
  toast.querySelector('.toast-icon').textContent = achievement.icon;
  toast.querySelector('.toast-label').textContent = t('achieve_unlocked');
  toast.querySelector('.toast-name').textContent = t('ach_' + achievement.id);
  toast.classList.add('show');
  toast.style.cursor = 'pointer';
  toast.onclick = function() {
    toast.classList.remove('show');
    if (achieveToastTimer) { clearTimeout(achieveToastTimer); achieveToastTimer = null; }
    showGoalsModal('main');
  };
  playSound('achieve'); haptic([30, 20, 60]);
  setTimeout(function() { fxAchieveBurst(toast); }, 500);
  if (achieveToastTimer) clearTimeout(achieveToastTimer);
  achieveToastTimer = setTimeout(() => { toast.classList.remove('show'); achieveToastTimer = null; }, 3500);
}

function checkAchievements(stats) {
  // Disable in pure/D1/demo mode
  if (!_feature('achievements')) return [];

  const unlocked = getUnlockedAchievements();
  const newlyUnlocked = [];
  for (const ach of ACHIEVEMENTS) {
    if (unlocked[ach.id]) continue;
    if (ach.check(stats)) {
      unlocked[ach.id] = Date.now();
      newlyUnlocked.push(ach);
    }
  }
  if (newlyUnlocked.length) {
    saveUnlockedAchievements(unlocked);
    // Show toast for first new achievement (queue not needed for simplicity)
    showAchieveToast(newlyUnlocked[0]);
    // Show notification dot
    const dot = document.querySelector('.goals-dot');
    if (dot) dot.classList.add('show');
    // Add to message center
    for (var _mi = 0; _mi < newlyUnlocked.length; _mi++) {
      var _ach = newlyUnlocked[_mi];
      addMessage('achievement', _ach.icon, 'achieve_unlocked', 'ach_' + _ach.id, { achId: _ach.id });
    }
  }
  return newlyUnlocked;
}

let _achieveTab = 'main';

function _renderAchieveCards(filtered) {
  const unlocked = getUnlockedAchievements();
  const claimed = getClaimedAchievements();
  const grid = document.getElementById('achieve-grid');
  grid.innerHTML = '';
  for (const ach of filtered) {
    const isUnlocked = !!unlocked[ach.id];
    const isClaimed = !!claimed[ach.id];
    const progress = !isUnlocked ? _getAchievementProgress(ach) : 0;
    const isNearMiss = !isUnlocked && progress >= 0.8;
    const card = document.createElement('div');
    card.className = 'achieve-card ' + (isUnlocked ? 'unlocked' : 'locked') + (isNearMiss ? ' near-miss' : '');

    const iconDiv = document.createElement('div');
    iconDiv.className = 'achieve-icon';
    iconDiv.textContent = ach.icon;

    const nameDiv = document.createElement('div');
    nameDiv.className = 'achieve-name';
    nameDiv.textContent = t('ach_' + ach.id);

    const descDiv = document.createElement('div');
    descDiv.className = 'achieve-desc';
    descDiv.textContent = t('ach_' + ach.id + '_desc').replace('{total}', getEffectivePuzzleCount().toLocaleString());

    const expDiv = document.createElement('div');
    expDiv.className = 'achieve-exp';
    expDiv.textContent = '\uD83D\uDC8E ' + ach.diamonds;

    card.appendChild(iconDiv);
    card.appendChild(nameDiv);
    card.appendChild(descDiv);
    card.appendChild(expDiv);

    if (isNearMiss) {
      const nearDiv = document.createElement('div');
      nearDiv.className = 'achieve-near-miss-label';
      nearDiv.textContent = t('achieve_near_miss');
      card.appendChild(nearDiv);
    }

    if (isUnlocked) {
      if (isClaimed) {
        const claimedDiv = document.createElement('div');
        claimedDiv.className = 'achieve-claimed';
        claimedDiv.textContent = '\u2713 ' + t('ach_claimed');
        card.appendChild(claimedDiv);
      } else {
        const claimBtn = document.createElement('button');
        claimBtn.className = 'achieve-claim';
        claimBtn.textContent = t('ach_claim') + ' \uD83D\uDC8E' + ach.diamonds;
        claimBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          var diamonds = claimAchievementDiamonds(ach.id);
          _renderAchieveCards(filtered);
          renderAchieveModal();
          if (diamonds > 0) {
            showRewardModal({
              title: t('achieve_unlocked'),
              reason: t('ach_' + ach.id),
              rewards: [{ icon: '\uD83D\uDC8E', value: diamonds, label: t('ach_' + ach.id) }],
              primary: { text: t('reward_continue'), action: function() {} },
              secondary: { text: t('reward_view_goals'), action: function() { showGoalsModal('main'); } }
            });
          }
        });
        card.appendChild(claimBtn);
      }
      const dateDiv = document.createElement('div');
      dateDiv.className = 'achieve-date';
      dateDiv.textContent = new Date(unlocked[ach.id]).toLocaleDateString();
      card.appendChild(dateDiv);
    }

    grid.appendChild(card);
  }
}

function _renderProgressTab() {
  const grid = document.getElementById('achieve-grid');
  grid.innerHTML = '';

  // Fetch level totals if not loaded yet
  if (!_levelTotals.easy) {
    if (isOnline()) {
      grid.innerHTML = '<div style="text-align:center;color:#888;padding:20px">' + t('sb_loading') + '</div>';
      fetchLevelTotals().then(() => _renderProgressTab());
      return;
    }
    _levelTotals = {..._getOfflineTotals()};
  }

  const container = document.createElement('div');
  container.className = 'progress-levels';

  for (const level of LEVELS) {
    const total = getEffectiveLevelTotal(level);
    const completed = getLevelProgress(level);
    const pct = total > 0 ? (completed / total * 100) : 0;
    const color = LEVEL_COLORS[level];

    const card = document.createElement('div');
    card.className = 'progress-level-card';

    card.innerHTML = '<div class="progress-level-header">'
      + '<span class="progress-level-dot" style="background:' + color + '"></span>'
      + '<span class="progress-level-name">' + t('level_' + level) + '</span>'
      + '<span class="progress-level-count">' + completed + ' / ' + total + '</span>'
      + '</div>'
      + '<div class="progress-level-bar"><div class="progress-level-fill" style="width:' + Math.min(100, pct).toFixed(1) + '%;background:' + color + '"></div></div>'
      + '<div class="progress-level-pct">' + pct.toFixed(1) + '%</div>';

    container.appendChild(card);
  }

  // Total across all levels
  const totalAll = LEVELS.reduce((s, l) => s + getEffectiveLevelTotal(l), 0);
  const completedAll = LEVELS.reduce((s, l) => s + getLevelProgress(l), 0);
  const pctAll = totalAll > 0 ? (completedAll / totalAll * 100) : 0;

  const totalCard = document.createElement('div');
  totalCard.className = 'progress-level-card progress-total';
  totalCard.innerHTML = '<div class="progress-level-header">'
    + '<span class="progress-level-name">' + t('progress_total') + '</span>'
    + '<span class="progress-level-count">' + completedAll + ' / ' + totalAll + '</span>'
    + '</div>'
    + '<div class="progress-level-bar"><div class="progress-level-fill" style="width:' + Math.min(100, pctAll).toFixed(1) + '%;background:#3498db"></div></div>'
    + '<div class="progress-level-pct">' + pctAll.toFixed(1) + '%</div>';
  container.appendChild(totalCard);

  grid.appendChild(container);
}

function _getAchievementProgress(ach) {
  var stats = _getAchStatsForProgress();
  if (!stats) return 0;
  // Extract target from achievement id
  var m = ach.id.match(/(\d+)$/);
  if (!m) return 0;
  var target = parseInt(m[1]);
  if (!target) return 0;
  var current = 0;
  if (ach.cat === 'milestone' && ach.id.match(/^solve_/)) current = stats.unique || 0;
  else if (ach.cat === 'streak') current = stats.streak || 0;
  else if (ach.cat === 'dedication') current = stats.total || 0;
  else if (ach.id.match(/^easy_/)) current = stats.levelEasy || 0;
  else if (ach.id.match(/^medium_/)) current = stats.levelMedium || 0;
  else if (ach.id.match(/^hard_/)) current = stats.levelHard || 0;
  else if (ach.id.match(/^hell_/)) current = stats.levelHell || 0;
  else if (ach.id.match(/^chapter_/)) current = stats.chaptersCompleted || 0;
  else if (ach.id.match(/^total_/)) current = stats.total || 0;
  else return 0;
  return Math.min(1, current / target);
}

var _achStatsCache = null;
function _getAchStatsForProgress() {
  if (_achStatsCache) return _achStatsCache;
  try {
    var unique = 0;
    try { var ss = localStorage.getItem('octile_solved_set'); if (ss) { var p = JSON.parse(ss); unique = Array.isArray(p) ? p.length : Object.keys(p).length; } } catch(e) {}
    _achStatsCache = {
      unique: unique,
      total: parseInt(localStorage.getItem('octile_total_solved') || '0'),
      streak: (getStreak() || {}).count || 0,
      levelEasy: getLevelProgress('easy'),
      levelMedium: getLevelProgress('medium'),
      levelHard: getLevelProgress('hard'),
      levelHell: getLevelProgress('hell'),
      chaptersCompleted: getChaptersCompleted()
    };
  } catch(e) { _achStatsCache = {}; }
  return _achStatsCache;
}

function _renderTasksInGrid() {
  var grid = document.getElementById('achieve-grid');
  var data = getDailyTasks();
  updateDailyTaskProgress();
  data = getDailyTasks();
  var html = '<div class="tasks-in-goals">';
  html += '<div class="tasks-reset-line">' + t('tasks_reset').replace('{time}', getDailyTaskResetCountdown()) + '</div>';
  for (var i = 0; i < data.tasks.length; i++) {
    var task = data.tasks[i];
    var pct = Math.min(100, Math.round(task.progress / task.target * 100));
    var done = task.progress >= task.target;
    var cls = task.claimed ? 'task-card claimed' : done ? 'task-card completed' : 'task-card';
    html += '<div class="' + cls + '">';
    html += '<div class="task-name">' + t('task_' + task.id) + '</div>';
    html += '<div class="task-progress-bar"><div class="task-progress-fill" style="width:' + pct + '%"></div></div>';
    html += '<div class="task-footer">';
    html += '<span class="task-reward">\uD83D\uDC8E ' + task.reward + '</span>';
    var _dispProg = Number.isInteger(task.progress) ? task.progress : parseFloat(task.progress.toFixed(1));
    html += '<span>' + _dispProg + '/' + task.target + '</span>';
    if (task.claimed) {
      html += '<span class="task-claimed-tag">' + t('tasks_claimed') + '</span>';
    } else if (done) {
      html += '<button class="task-claim-btn" data-idx="' + i + '">' + t('tasks_claim') + '</button>';
    }
    html += '</div></div>';
  }
  // Bonus section
  if (data.bonusClaimed) {
    html += '<div class="tasks-bonus-line"><strong>' + t('tasks_bonus_claimed').replace('{diamonds}', DAILY_TASK_BONUS) + '</strong></div>';
  } else {
    html += '<div class="tasks-bonus-line">' + t('tasks_bonus').replace('{diamonds}', DAILY_TASK_BONUS) + '</div>';
  }
  html += '</div>';
  grid.innerHTML = html;
  // Bind claim buttons
  grid.querySelectorAll('.task-claim-btn').forEach(function(btn) {
    btn.addEventListener('click', function() {
      claimDailyTaskReward(parseInt(this.getAttribute('data-idx')));
      _renderTasksInGrid();
      renderAchieveModal();
    });
  });
}

function _renderAchieveGrid(tab) {
  if (tab === 'tasks' && !_feature('daily_tasks')) {
    tab = 'main'; // redirect to achievements when daily_tasks is off
  }
  if (tab === 'tasks') {
    _renderTasksInGrid();
  } else if (tab === 'progress') {
    _renderProgressTab();
  } else if (tab === 'calendar') {
    _renderAchieveCards(ACHIEVEMENTS.filter(a => a.cat === 'monthly'));
  } else {
    var filtered = ACHIEVEMENTS.filter(a => a.cat !== 'monthly');
    var tier = (typeof getPlayerTier === 'function') ? getPlayerTier() : 'active';
    var unlocked = getUnlockedAchievements();
    var claimed = getClaimedAchievements();
    // Near-miss detection + sorting
    _achStatsCache = null; // reset cache
    filtered.sort(function(a, b) {
      var aUnlocked = !!unlocked[a.id], bUnlocked = !!unlocked[b.id];
      var aClaimed = !!claimed[a.id], bClaimed = !!claimed[b.id];
      var aProgress = aUnlocked ? 1 : _getAchievementProgress(a);
      var bProgress = bUnlocked ? 1 : _getAchievementProgress(b);
      var aNearMiss = !aUnlocked && aProgress >= 0.8;
      var bNearMiss = !bUnlocked && bProgress >= 0.8;
      // Unclaimed unlocked first, then near-miss, then locked, then claimed
      var aScore = aUnlocked && !aClaimed ? 0 : aNearMiss ? 1 : !aUnlocked ? 2 : 3;
      var bScore = bUnlocked && !bClaimed ? 0 : bNearMiss ? 1 : !bUnlocked ? 2 : 3;
      if (aScore !== bScore) return aScore - bScore;
      // Within near-miss, sort by proximity (higher progress first)
      if (aNearMiss && bNearMiss) return bProgress - aProgress;
      return 0;
    });
    _renderAchieveCards(filtered);
  }
}

function renderAchieveModal() {
  const unlocked = getUnlockedAchievements();
  const unlockedCount = Object.keys(unlocked).length;
  const totalCount = ACHIEVEMENTS.length;

  document.getElementById('achieve-modal-title').textContent = t('goals_title');
  // Summary: task progress + achievement count
  var _summaryHtml = '';
  if (_feature('daily_tasks')) {
    var taskData = getDailyTasks();
    var tasksDone = taskData.tasks ? taskData.tasks.filter(function(tk) { return tk.progress >= tk.target; }).length : 0;
    var tasksTotal = taskData.tasks ? taskData.tasks.length : 3;
    _summaryHtml += t('goals_tab_tasks') + ' ' + tasksDone + '/' + tasksTotal + ' &nbsp;·&nbsp; ';
  }
  _summaryHtml += t('achieve_summary').replace('{n}', unlockedCount).replace('{total}', totalCount) +
    ' &nbsp;\u2B50 ' + getExp().toLocaleString() + ' &nbsp;\uD83D\uDC8E ' + getDiamonds().toLocaleString();
  document.getElementById('achieve-summary').innerHTML = _summaryHtml;

  const tabs = document.getElementById('achieve-tabs');
  const tabLabels = {
    tasks: t('goals_tab_tasks'),
    main: t('achieve_tab_main'),
    progress: t('achieve_tab_progress'),
    calendar: t('achieve_tab_calendar'),
  };
  tabs.querySelectorAll('.achieve-tab').forEach(btn => {
    // Hide tasks tab when daily_tasks feature is off
    if (btn.dataset.tab === 'tasks' && !_feature('daily_tasks')) {
      btn.style.display = 'none';
      return;
    }
    btn.style.display = '';
    btn.classList.toggle('active', btn.dataset.tab === _achieveTab);
    btn.textContent = tabLabels[btn.dataset.tab] || btn.dataset.tab;
  });

  _renderAchieveGrid(_achieveTab);
}

function showGoalsModal(tab) {
  _achieveTab = tab || (_feature('daily_tasks') ? 'tasks' : 'main');
  renderAchieveModal();
  // Clear notification dot
  var dot = document.querySelector('.goals-dot');
  if (dot) dot.classList.remove('show');
  document.getElementById('achieve-modal').classList.add('show');
}

function showAchieveModal() {
  showGoalsModal('main');
}

function renderWinAchievements(newlyUnlocked) {
  const el = document.getElementById('win-achievement');
  if (!newlyUnlocked.length) { el.innerHTML = ''; return; }
  let html = '<div class="win-badge-row">';
  for (const ach of newlyUnlocked) {
    html += '<div class="win-badge-item">' + ach.icon + ' ' + t('ach_' + ach.id) + '</div>';
  }
  html += '</div>';
  el.innerHTML = html;
}

// --- Unclaimed Reward Notifications ---
var _reminderShown = {};

function checkUnclaimedRewards() {
  // Disable entirely in pure/D1/demo mode
  if (!_feature('daily_checkin') && !_feature('daily_tasks') && !_feature('achievements')) return;

  var reasons = [];

  // 1. Daily check-in not done today (gated by feature flag)
  if (_feature('daily_checkin')) {
    var checkin = getDailyCheckin();
    var today = new Date().toISOString().slice(0, 10);
    if (checkin.lastDate !== today) {
      reasons.push({ icon: '\uD83D\uDC8E', key: 'reminder_checkin' });
    }
  }

  // 2. Daily tasks claimable (gated by feature flag)
  if (_feature('daily_tasks')) {
    var tasks = getDailyTasks();
    var claimableTasks = tasks.tasks && tasks.tasks.some(function(task) { return task.progress >= task.target && !task.claimed; });
    if (claimableTasks) {
      reasons.push({ icon: '\u2705', key: 'reminder_tasks' });
    }
  }

  // 3. Unclaimed achievement rewards
  if (_feature('achievements')) {
    var unlocked = getUnlockedAchievements();
    var claimed = getClaimedAchievements();
    var unclaimedAch = false;
    for (var achId in unlocked) {
      if (unlocked[achId] && !claimed[achId]) { unclaimedAch = true; break; }
    }
    if (unclaimedAch) {
      reasons.push({ icon: '\uD83C\uDFC6', key: 'reminder_achieve' });
    }
  }

  // Update settings dot
  var settingsDot = document.querySelector('#settings-btn .settings-dot');
  if (settingsDot) {
    settingsDot.classList.toggle('show', reasons.length > 0);
  }

  // Show one reminder toast per session (5s after load, don't repeat same key)
  if (!splashDismissed) return; // wait for splash
  for (var i = 0; i < reasons.length; i++) {
    var r = reasons[i];
    if (_reminderShown[r.key]) continue;
    _reminderShown[r.key] = true;
    showReminderToast(r.icon, r.key);
    break; // one at a time
  }
}

function renderTodayGoalCard() {
  var el = document.getElementById('wp-today-goal');
  if (!el) return;
  if (!_feature('today_goal')) { el.style.display = 'none'; return; }
  el.style.display = '';
  var data = getDailyTasks();
  var done = 0, total = 3;
  if (data.tasks) {
    total = data.tasks.length;
    for (var i = 0; i < data.tasks.length; i++) {
      if (data.tasks[i].progress >= data.tasks[i].target) done++;
    }
  }
  var totalSolved = parseInt(localStorage.getItem('octile_total_solved') || '0');
  var pct = total > 0 ? done / total : 0;
  var radius = 15, circ = 2 * Math.PI * radius;
  var offset = circ * (1 - pct);
  var strokeColor = done >= total ? '#2ecc71' : '#3498db';

  var text, hint;
  if (totalSolved < 10 && done === 0) {
    text = t('wp_goal_new');
    hint = '';
  } else if (done >= total) {
    text = t('wp_goal_done');
    hint = '';
  } else {
    text = t('wp_goal_progress').replace('{done}', done).replace('{total}', total);
    // Find next unclaimed task reward
    var nextReward = 0;
    if (data.tasks) {
      for (var j = 0; j < data.tasks.length; j++) {
        if (data.tasks[j].progress < data.tasks[j].target) { nextReward = data.tasks[j].reward; break; }
      }
    }
    hint = nextReward > 0 ? t('wp_goal_hint').replace('{diamonds}', nextReward) : '';
  }

  el.innerHTML = '<svg class="goal-ring" viewBox="0 0 40 40">'
    + '<circle cx="20" cy="20" r="' + radius + '" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="3"/>'
    + '<circle class="goal-ring-progress" cx="20" cy="20" r="' + radius + '" fill="none" stroke="' + strokeColor + '" stroke-width="3" stroke-linecap="round"'
    + ' stroke-dasharray="' + circ.toFixed(1) + '" stroke-dashoffset="' + offset.toFixed(1) + '" transform="rotate(-90 20 20)"/>'
    + '<text x="20" y="24" text-anchor="middle" fill="#eee" font-size="12" font-weight="700">' + done + '/' + total + '</text>'
    + '</svg>'
    + '<div class="goal-text-wrap"><div class="goal-text">' + text + '</div>'
    + (hint ? '<div class="goal-hint">' + hint + '</div>' : '')
    + '</div>';
  el.onclick = function() { showGoalsModal('tasks'); };
}

// --- Daily Challenge Card (Steam-exclusive) ---
var _isDailyChallenge = false;
var _dailyChallengeLevel = null;
var _dailyDate = null;

function _dcTryKey(date, level) { return 'octile_daily_try_' + date + '_' + level; }
function _dcDoneKey(date, level) { return 'octile_daily_done_' + date + '_' + level; }

function _dcHasTryOrDone(date, level) {
  return !!_dcGetTry(date, level) || !!_dcGetDone(date, level);
}

function _dcGetTry(date, level) {
  try {
    var data = JSON.parse(localStorage.getItem(_dcTryKey(date, level)));
    if (!data) return null;
    // Grandfather legacy entries: migrate v==null to v:2 if data looks valid
    if (data.v == null) {
      var looksValid = typeof data.puzzle === 'number' && data.puzzle > 0;
      if (!looksValid) return null;
      console.warn('[DC] Legacy try entry detected, migrating to v:2', data);
      data.v = 2;
      try { data.slot = getDailyChallengeSlot(date, level); } catch(e) {}
      localStorage.setItem(_dcTryKey(date, level), JSON.stringify(data));
    }
    // Reject entries with wrong version
    if (data.v < 2) return null;
    // Discard entries from a different ordering (slot mismatch)
    try {
      var currentSlot = getDailyChallengeSlot(date, level);
      if (typeof data.slot !== 'number' || data.slot !== currentSlot) return null;
    } catch(e) {}
    return data;
  }
  catch { return null; }
}

function _dcGetDone(date, level) {
  try {
    var data = JSON.parse(localStorage.getItem(_dcDoneKey(date, level)));
    if (!data) return null;
    // Grandfather legacy entries: migrate v==null to v:2 if data looks valid
    if (data.v == null) {
      var looksValid =
        typeof data.puzzle === 'number' && data.puzzle > 0 &&
        typeof data.time === 'number' && data.time > 0 &&
        typeof data.grade === 'string' && data.grade.length > 0;
      if (!looksValid) return null;
      console.warn('[DC] Legacy done entry detected, migrating to v:2', data);
      data.v = 2;
      try { data.slot = getDailyChallengeSlot(date, level); } catch(e) {}
      localStorage.setItem(_dcDoneKey(date, level), JSON.stringify(data));
    }
    // Reject entries with wrong version
    if (data.v < 2) return null;
    // Discard entries from a different ordering (slot mismatch)
    try {
      var currentSlot = getDailyChallengeSlot(date, level);
      if (typeof data.slot !== 'number' || data.slot !== currentSlot) return null;
    } catch(e) {}
    return data;
  }
  catch { return null; }
}

function getDailyChallengeStreak() {
  try { return JSON.parse(localStorage.getItem('octile_daily_streak') || '{"count":0,"lastDate":""}'); }
  catch { return { count: 0, lastDate: '' }; }
}

function updateDailyChallengeStreak(date) {
  // Client-authoritative by design
  var streak = getDailyChallengeStreak();
  if (streak.lastDate === date) return streak; // already updated today
  var yesterday = new Date(new Date(date + 'T00:00:00Z').getTime() - 86400000).toISOString().slice(0, 10);
  if (streak.lastDate === yesterday) {
    streak.count += 1;
  } else {
    streak.count = 1;
  }
  streak.lastDate = date;
  localStorage.setItem('octile_daily_streak', JSON.stringify(streak));
  return streak;
}

function renderDailyChallengeCard() {
  var el = document.getElementById('wp-daily-challenge');
  if (!el) return;

  // Always hide first to prevent flash
  el.style.display = 'none';

  // Do not render until config is ready (prevents flash in Demo/Pure)
  if (!_configLoaded) return;

  // Steam build only + feature-gated (Demo/Pure have daily_challenge=false)
  // TODO: Re-enable Steam check before release
  // if (!window.steam || !_feature('daily_challenge')) return;
  if (!_feature('daily_challenge')) return;
  if (!localStorage.getItem('octile_onboarded')) return;

  // Only now render content + show card
  el.style.display = '';
  var date = getDailyChallengeDate();

  // DC fetches via API; FullPack is only an offline fallback, not a gate
  el.classList.remove('dc-disabled');

  var rows = '';
  var doneCount = 0;
  var levels = ['easy', 'medium', 'hard', 'hell'];
  for (var i = 0; i < levels.length; i++) {
    var lv = levels[i];
    var dot = LEVEL_DOTS[lv];
    var slot = getDailyChallengeSlot(date, lv);
    var done = _dcGetDone(date, lv);
    var tried = !!_dcGetTry(date, lv);

    rows += '<div class="daily-row';
    if (done) {
      rows += ' daily-row-done';
      doneCount++;
    } else if (tried) {
      rows += ' daily-row-locked';
    }
    rows += '">';

    if (done) {
      // Completed: dot + level + time + grade + leaderboard button
      rows += '<span class="daily-dot">' + (!_feature('daily_challenge_rewards') ? dot : '&#10003;') + '</span>';
      rows += '<span class="daily-level">' + t('level_' + lv) + '</span>';
      rows += '<span class="daily-result">' + sbFormatTime(done.time) + ' <span class="daily-grade daily-grade-' + done.grade + '">' + done.grade + '</span></span>';
      rows += '<button class="daily-action daily-lb-btn" data-level="' + lv + '" title="' + t('daily_challenge_leaderboard') + '">&#128202;</button>';
    } else if (tried) {
      // Attempted but not completed: lock
      rows += '<span class="daily-dot">' + dot + '</span>';
      rows += '<span class="daily-level">' + t('level_' + lv) + '</span>';
      rows += '<span class="daily-slot">#' + slot + '</span>';
      rows += '<span class="daily-result daily-attempted">' + t('daily_challenge_locked') + '</span>';
      rows += '<span class="daily-action daily-lock-icon">&#128274;</span>';
    } else {
      // Not attempted: play button
      rows += '<span class="daily-dot">' + dot + '</span>';
      rows += '<span class="daily-level">' + t('level_' + lv) + '</span>';
      rows += '<span class="daily-slot">#' + slot + '</span>';
      rows += '<span class="daily-result"></span>';
      rows += '<button class="daily-action daily-play-btn" data-level="' + lv + '">' + t('daily_challenge_play') + ' &#9654;</button>';
    }
    rows += '</div>';
  }

  // Footer: different states for 4/4 complete vs in-progress
  var streak = getDailyChallengeStreak();
  var footer = '';
  if (doneCount >= 4) {
    // All complete: celebration state + glow
    el.classList.add('dc-all-done');
    footer = '<div class="dc-complete-banner">'
      + '<div class="dc-complete-text">&#127881; ' + t(!_feature('daily_challenge_rewards') ? 'daily_challenge_all_done_steam' : 'daily_challenge_all_done') + '</div>';
    if (_feature('daily_challenge_rewards')) footer += '<div class="dc-complete-sub">' + t('daily_challenge_bonus') + '</div>';
    if (streak.count > 0) {
      footer += '<div class="dc-complete-streak">&#128293; ' + t('daily_challenge_streak').replace('{n}', streak.count) + '</div>';
    }
    footer += '<div class="dc-complete-cta">' + t('daily_challenge_check_rank') + '</div>';
    footer += '</div>';
  } else {
    el.classList.remove('dc-all-done');
    footer = '<div class="dc-footer">';
    if (streak.count > 0) {
      footer += '<span class="dc-streak">&#128293; ' + t('daily_challenge_streak').replace('{n}', streak.count) + '</span>';
    }
    if (_feature('daily_challenge_rewards')) {
      footer += '<span class="dc-completed">' + t('daily_challenge_completed_count').replace('{n}', doneCount) + '</span>';
    }
    footer += '</div>';
    footer += '<div class="dc-hint">' + t('daily_challenge_one_attempt') + '</div>';
  }

  el.innerHTML = '<div class="dc-header"><span class="dc-icon">&#9728;&#65039;</span><span class="dc-title">' + t('daily_challenge') + '</span></div>'
    + '<div class="dc-rows">' + rows + '</div>' + footer;

  // Bind play buttons
  el.querySelectorAll('.daily-play-btn').forEach(function(btn) {
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      startDailyChallenge(btn.dataset.level);
    });
  });
  // Bind leaderboard buttons
  el.querySelectorAll('.daily-lb-btn').forEach(function(btn) {
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      showDailyChallengeLeaderboard(btn.dataset.level);
    });
  });
}

// --- Unified Reward Modal ---
// showRewardModal({ title, reason, rewards: [{icon, value, label}], primary: {text, action}, secondary: {text, action} })
function showRewardModal(opts) {
  var modal = document.getElementById('reward-modal');
  document.getElementById('reward-title').textContent = opts.title || t('reward_title_default');
  document.getElementById('reward-reason').textContent = opts.reason || '';
  document.getElementById('reward-reason').style.display = opts.reason ? '' : 'none';

  // Reward lines with animated counters
  var listEl = document.getElementById('reward-list');
  listEl.innerHTML = '';
  var rewards = opts.rewards;
  if (rewards === null || rewards === undefined) rewards = [];
  if (rewards.length === 0 && !opts.hideRewards) {
    listEl.innerHTML = '<div class="reward-line" style="color:#888;font-size:13px">' + t('reward_progress_updated') + '</div>';
  }
  listEl.style.display = opts.hideRewards ? 'none' : '';
  for (var i = 0; i < rewards.length && i < 3; i++) {
    var r = rewards[i];
    var line = document.createElement('div');
    line.className = 'reward-line';
    line.style.animationDelay = (i * 0.15) + 's';
    var iconSpan = document.createElement('span');
    iconSpan.className = 'reward-icon';
    iconSpan.textContent = r.icon || '';
    var valSpan = document.createElement('span');
    valSpan.className = 'reward-value';
    valSpan.textContent = '+' + (r.value || 0);
    var labelSpan = document.createElement('span');
    labelSpan.style.cssText = 'font-size:13px;color:#aaa;font-weight:400';
    labelSpan.textContent = r.label || '';
    line.appendChild(iconSpan);
    line.appendChild(valSpan);
    if (r.label) line.appendChild(labelSpan);
    listEl.appendChild(line);
    // Animate counter from 0
    (function(el, target) {
      var start = performance.now(), dur = 600;
      function tick(now) {
        var p = Math.min((now - start) / dur, 1);
        p = 1 - Math.pow(1 - p, 3);
        el.textContent = '+' + Math.round(target * p).toLocaleString();
        if (p < 1) requestAnimationFrame(tick);
      }
      if (target > 0) requestAnimationFrame(tick);
    })(valSpan, r.value || 0);
  }

  // Primary CTA
  var primaryBtn = document.getElementById('reward-primary');
  primaryBtn.textContent = (opts.primary && opts.primary.text) || t('reward_continue');
  primaryBtn.onclick = function() {
    modal.classList.remove('show');
    if (opts.primary && opts.primary.action) opts.primary.action();
  };

  // Secondary link
  var secEl = document.getElementById('reward-secondary');
  if (opts.secondary) {
    secEl.textContent = opts.secondary.text;
    secEl.style.display = '';
    secEl.onclick = function() {
      modal.classList.remove('show');
      if (opts.secondary.action) opts.secondary.action();
    };
  } else {
    secEl.style.display = 'none';
  }

  var linksEl = document.getElementById('reward-links');
  linksEl.innerHTML = '';
  (opts.links || []).forEach(function(link) {
    var el = document.createElement('div');
    el.className = 'reward-secondary-link';
    el.textContent = link.text;
    el.onclick = function() { modal.classList.remove('show'); if (link.action) link.action(); };
    linksEl.appendChild(el);
  });

  // Backdrop click = primary action
  modal.onclick = function(e) {
    if (e.target === modal) {
      modal.classList.remove('show');
      if (opts.primary && opts.primary.action) opts.primary.action();
    }
  };

  modal.classList.add('show');
}

function showReminderToast(icon, labelKey) {
  if (_isPureMode) return; // Global kill switch
  var toast = document.getElementById('achieve-toast');
  if (!toast || toast.classList.contains('show')) return;
  toast.querySelector('.toast-icon').textContent = icon;
  toast.querySelector('.toast-label').textContent = t('reminder_title');
  toast.querySelector('.toast-name').textContent = t(labelKey);
  toast.classList.add('show');
  toast.style.cursor = 'pointer';
  toast.onclick = function() {
    toast.classList.remove('show');
    if (achieveToastTimer) { clearTimeout(achieveToastTimer); achieveToastTimer = null; }
    if (labelKey === 'reminder_tasks') showGoalsModal('tasks');
    else if (labelKey === 'reminder_achieve') showGoalsModal('main');
    else if (labelKey === 'reminder_checkin') showGoalsModal('tasks');
  };
  playSound('toast');
  if (achieveToastTimer) clearTimeout(achieveToastTimer);
  achieveToastTimer = setTimeout(function() { toast.classList.remove('show'); achieveToastTimer = null; }, 4000);
}

