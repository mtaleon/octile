// --- Puzzle data: PackReader (offline packs) + API fetch (online) ---
let PUZZLE_API; // set after config is loaded
const TOTAL_PUZZLE_COUNT = 91024;
const OFFLINE_LEVEL_TOTALS_8 = {easy:23008,medium:22520,hard:31848,hell:13648};
const OFFLINE_LEVEL_TOTALS_1 = {easy:2876,medium:2815,hard:3981,hell:1706};
function _getOfflineTotals() { return getTransforms() === 1 ? OFFLINE_LEVEL_TOTALS_1 : OFFLINE_LEVEL_TOTALS_8; }
const PUZZLE_COUNT = TOTAL_PUZZLE_COUNT;
function getEffectivePuzzleCount() { return _appConfig.puzzleSet === 11378 ? 11378 : TOTAL_PUZZLE_COUNT; }

// Puzzle cell cache (puzzle_number -> [6 cell indices])
const _puzzleCache = {};

// --- Beginner village: 5 levels, hardcoded, offline ---
// Grey cells [g1, g2a, g2b, g3a, g3b, g3c], same board all 5 levels
const VILLAGE_CELLS = [19, 7, 15, 61, 62, 63]; // easy slot 50 board; village gives this one away, not #1
// Piece order: red1,red2,white1,white2,blue1,blue2,yel1,yel2
const VILLAGE = [
  { placed: 254, rotated: 0, text: '把這塊拖進去' },
  { placed: 254, rotated: 1, text: '方向不對？點它一下會轉' },
  { placed: 250, rotated: 4, text: '看形狀，找位置' },
  { placed: 240, rotated: 3, text: '放錯了？拖出來重放' },
  { placed: 0,   rotated: 0, text: '填滿它' },
];
let _villageLevel = 0; // 0 = not in village, 1-5 = current

function startVillage(level) {
  _villageLevel = level || _villageLevel || 1;
  _isDailyChallenge = false;
  _dailyChallengeLevel = null;
  _dailyDate = null;
  currentLevel = null;
  startGame(0); // puzzle 0 = village board
}

// Get puzzle cells: FullPack → API → MiniPack → fallback
async function getPuzzleCells(puzzleNumber) {
  if (_puzzleCache[puzzleNumber]) return _puzzleCache[puzzleNumber];
  // Try FullPack first
  if (_fullPackReader && _fullPackReader.canDecode(puzzleNumber)) {
    var cells = _fullPackReader.getPuzzleCells(puzzleNumber);
    if (cells) { _puzzleCache[puzzleNumber] = cells; return cells; }
  }
  // Try API
  try {
    if (_debugForceOffline) throw new Error('forced offline');
    const res = await fetch(PUZZLE_API + puzzleNumber, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    _puzzleCache[puzzleNumber] = data.cells;
    return data.cells;
  } catch (e) {
    console.warn('Puzzle fetch failed for #' + puzzleNumber + ':', e.message);
  }
  // Try MiniPack
  if (_miniPackReader && _miniPackReader.canDecode(puzzleNumber)) {
    var miniCells = _miniPackReader.getPuzzleCells(puzzleNumber);
    if (miniCells) { _puzzleCache[puzzleNumber] = miniCells; return miniCells; }
  }
  // Fallback: random puzzle from MiniPack
  if (_miniPackReader) {
    var fallbackNum = _miniPackReader.getRandomPuzzleNumber();
    var fallbackCells = _miniPackReader.getPuzzleCells(fallbackNum);
    if (fallbackCells) {
      currentPuzzleNumber = fallbackNum;
      _puzzleCache[fallbackNum] = fallbackCells;
      return fallbackCells;
    }
  }
  return null;
}

// Check if backend is reachable (cached result, refreshed periodically)
let _backendOnline = null; // null = unknown, true/false = checked
let _healthCheckPromise = null;

var _serverDataVersion = null; // fetched from /version endpoint
var _serverOrderingId = null; // fetched from /version endpoint

async function checkBackendHealth() {
  if (_debugForceOffline) return false;
  try {
    const res = await fetch(WORKER_URL + '/health', { method: 'GET', signal: AbortSignal.timeout(3000) });
    if (!res.ok) return false;
    const data = await res.json();
    // Read version info from merged /health response
    if (data.data_version && !_serverDataVersion) {
      _serverDataVersion = data.data_version;
    }
    if (data.ordering_id && !_serverOrderingId) {
      _serverOrderingId = data.ordering_id;
      _checkOrderingMismatch();
    }
    return data.status === 'ok';
  } catch { return false; }
}

// --- Health poll infrastructure ---
var _healthPollInterval = null;
var HEALTH_POLL_MS = 600000; // 10 minutes
var _lastHealthCheck = 0;

function _kickHealthCheck(force) {
  if (!force && Date.now() - _lastHealthCheck < HEALTH_POLL_MS) return;
  return refreshBackendStatus()
    .then(updateOnlineUI)
    .finally(function() { _lastHealthCheck = Date.now(); });
}

function _startHealthPoll() {
  if (_healthPollInterval) return;
  _kickHealthCheck(false);
  _healthPollInterval = setInterval(function() {
    _kickHealthCheck(true);
  }, HEALTH_POLL_MS);
}

function _stopHealthPoll() {
  if (_healthPollInterval) {
    clearInterval(_healthPollInterval);
    _healthPollInterval = null;
  }
}

function refreshBackendStatus() {
  if (_healthCheckPromise) return _healthCheckPromise;
  _healthCheckPromise = checkBackendHealth().then(ok => {
    const prev = _backendOnline;
    _backendOnline = _debugForceOffline ? false : ok;
    _healthCheckPromise = null;
    if (ok !== prev) {
      fetchLevelTotals().then(() => updateWelcomeLevels());
    }
    return ok;
  });
  return _healthCheckPromise;
}

function isOnline() { return _backendOnline === true; }
function _setBackendOnline(val) { _backendOnline = val; }

// Get a valid puzzle number for current mode
function getRandomPuzzleNumber() {
  if (_fullPackReader) return Math.floor(Math.random() * TOTAL_PUZZLE_COUNT) + 1;
  if (_backendOnline === false && _miniPackReader) return _miniPackReader.getRandomPuzzleNumber();
  return Math.floor(Math.random() * TOTAL_PUZZLE_COUNT) + 1;
}

function getMaxPuzzleNumber() {
  return TOTAL_PUZZLE_COUNT;
}

// Convert display index (1-based) to puzzle number
function displayToPuzzleNumber(displayVal) {
  return displayVal;
}

function puzzleNumberToDisplay(puzzleNumber) {
  return puzzleNumber;
}

// --- Level-based game flow ---
const LEVELS = ['easy', 'medium', 'hard', 'hell'];
const LEVEL_COLORS = { easy: '#2ecc71', medium: '#3498db', hard: '#e67e22', hell: '#9b59b6' };
const LEVEL_DOTS = { easy: '🟢', medium: '🔵', hard: '🟠', hell: '🟣' };
const CHAPTER_SIZES_8 = { easy: 800, medium: 800, hard: 1000, hell: 500 };
const CHAPTER_SIZES_1 = { easy: 100, medium: 100, hard: 125, hell: 65 };
const SUB_PAGE_SIZE = 100;
function getChapterSize(level) {
  var sizes = getTransforms() === 1 ? CHAPTER_SIZES_1 : CHAPTER_SIZES_8;
  return sizes[level] || (getTransforms() === 1 ? 100 : 800);
}
const WORLD_THEMES = {
  easy: { icon: '🌿', gradient: 'linear-gradient(135deg, #27ae60, #2ecc71)' },
  medium: { icon: '🌊', gradient: 'linear-gradient(135deg, #2980b9, #3498db)' },
  hard: { icon: '🌋', gradient: 'linear-gradient(135deg, #d35400, #e67e22)' },
  hell: { icon: '🌌', gradient: 'linear-gradient(135deg, #8e44ad, #9b59b6)' },
};
let _levelTotals = {}; // { easy: 23008, medium: 22520, ... }
const OFFLINE_LEVEL_MAX = 22; // number of bundled puzzles per level
let currentLevel = null; // null = free play, 'easy'/'medium'/'hard'/'hell'
let currentSlot = 0; // 1-based slot within current level

// Demo puzzle caps per difficulty — total puzzles available in demo mode.
// Rationale:
//   Easy   50 (5 chapters, ~30 min) — learn mechanics, feel progression
//   Medium 20 (2 chapters, ~30 min) — introduces harder pacing
//   Hard   10 (1 chapter,  ~20 min) — taste of difficulty, not enough to master
//   Hell    5 (½ chapter,  ~15 min) — just a glimpse
// Total: ~85 puzzles, ~1.5h play. CTA also triggers at 10 total solves (whichever first).
// Can be overridden via config.demoCaps for build variants.
var DEMO_LEVEL_CAPS = { easy: 50, medium: 20, hard: 10, hell: 8 }; // 88 total

// Web has no payment: cap at 88 puzzles, funnel to Play Store IAP.
// Daily challenge unaffected (uses _getDCLevelTotal). Off until webCap=true.
function _isWebCapped() {
  return !_isElectron && !window.OctileBridge
    && typeof _cfg === 'function' && _cfg('webCap', false)
    && localStorage.getItem('octile_unlock_all') !== '1';
}

function getEffectiveLevelTotal(level) {
  var total = _levelTotals[level] || 0;
  // FullPack provides all levels offline
  if (_fullPackReader && _fullPackReader.hasOrdering) {
    var packTotal = _fullPackReader.getLevelTotal(level);
    if (packTotal > 0) total = packTotal;
  }
  if (_backendOnline === false && !_fullPackReader) return Math.min(total, OFFLINE_LEVEL_MAX);
  if (_isDemoMode || _isWebCapped()) {
    var capCfg = _isDemoMode ? _appConfig.demoCaps : _appConfig.webCaps;
    var caps = (capCfg && capCfg[level]) || DEMO_LEVEL_CAPS[level] || 50;
    return Math.min(total, caps);
  }
  return total;
}

function getLevelProgress(level) {
  return parseInt(localStorage.getItem('octile_level_' + level) || '0');
}

function setLevelProgress(level, completed) {
  localStorage.setItem('octile_level_' + level, completed);
}

async function fetchLevelTotals() {
  // Try FullPack first
  if (_fullPackReader && _fullPackReader.hasOrdering) {
    var packTotals = _fullPackReader.getAllLevelTotals();
    if (packTotals.easy > 0) {
      _levelTotals = packTotals;
      // FullPack is SSOT: return immediately (don't let API overwrite)
      return;
    }
  }
  // No FullPack: need API fallback, but only if config loaded
  if (!_configLoaded || _isPureMode) return;

  try {
    if (_debugForceOffline) throw new Error('forced offline');
    const res = await fetch(WORKER_URL + '/levels?transforms=' + getTransforms(), { signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var apiTotals = await res.json();
    // If backend doesn't support transforms param, divide client-side
    if (getTransforms() === 1 && apiTotals.easy > 11378) {
      for (var k in apiTotals) apiTotals[k] = Math.floor(apiTotals[k] / 8);
    }
    // Defensive: only write if FullPack didn't already set totals
    if (!_levelTotals || !_levelTotals.easy) _levelTotals = apiTotals;
  } catch {
    if (!_levelTotals || !_levelTotals.easy) _levelTotals = {..._getOfflineTotals()};
  }
}

async function fetchLevelPuzzle(level, slot, forceAPI = false) {
  // For Daily Challenge, always use backend API to get authoritative puzzle_number
  // (FullPack may have different base ordering than backend database)
  if (!forceAPI && _fullPackReader && _fullPackReader.hasOrdering) {
    var puzzleNum = _fullPackReader.levelSlotToPuzzle(level, slot);
    if (puzzleNum) {
      var cells = _fullPackReader.getPuzzleCells(puzzleNum);
      if (cells) {
        _puzzleCache[puzzleNum] = cells;
        return { puzzle_number: puzzleNum, level: level, slot: slot, total: _fullPackReader.getLevelTotal(level), cells: cells };
      }
    }
  }
  // Try API
  try {
    if (_debugForceOffline) throw new Error('forced offline');
    const res = await fetch(WORKER_URL + '/level/' + level + '/puzzle/' + slot + '?transforms=' + (forceAPI ? 8 : getTransforms()), { signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    // If we got puzzle from API, also try to load cells from FullPack (may have them cached)
    if (!data.cells && _fullPackReader && data.puzzle_number) {
      var cells = _fullPackReader.getPuzzleCells(data.puzzle_number);
      if (cells) data.cells = cells;
    }
    _puzzleCache[data.puzzle_number] = data.cells;
    return data;
  } catch {
    // Offline fallback: try FullPack if we skipped it earlier
    if (forceAPI && _fullPackReader && _fullPackReader.hasOrdering) {
      var puzzleNum = _fullPackReader.levelSlotToPuzzle(level, slot);
      if (puzzleNum) {
        var cells = _fullPackReader.getPuzzleCells(puzzleNum);
        if (cells) {
          _puzzleCache[puzzleNum] = cells;
          return { puzzle_number: puzzleNum, level: level, slot: slot, total: _fullPackReader.getLevelTotal(level), cells: cells };
        }
      }
    }
    throw new Error('Puzzle not available offline');
  }
}

function getFirstUnsolvedPuzzleNumber() {
  const solvedSet = getSolvedSet();
  let firstUnsolved = 1;
  while (solvedSet.has(firstUnsolved)) firstUnsolved++;
  return firstUnsolved;
}

function getDailyChallengeSlot(date, level) {
  // FNV-1a hash (identical to backend _daily_challenge_slot)
  // Deterministic: same date+level always gives same slot
  const key = `${date}:${level}`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Daily Challenge always uses transforms=8 (backend authoritative)
  const total = _getDCLevelTotal(level);
  if (!total || total <= 0) throw new Error(`Level ${level} has no puzzles`);
  const slot = ((h >>> 0) % total) + 1;
  return slot;
}

function _getDCLevelTotal(level) {
  // DC always uses full transform set (×8) regardless of puzzleSet config
  // This matches backend's authoritative calculation
  return OFFLINE_LEVEL_TOTALS_8[level] || 0;
}

function isWorldOwned(level) {
  if (level === 'easy') return true; // grassland is the free base game
  return localStorage.getItem('octile_unlock_all') === '1'
      || localStorage.getItem('octile_unlock_' + level) === '1';
}

function isLevelUnlocked(level) {
  if (_feature('world_lock')) return isWorldOwned(level); // paid expansion packs
  if (!isBlockUnsolved()) return true; // all levels unlocked when free
  const idx = LEVELS.indexOf(level);
  if (idx <= 0) return true; // easy is always unlocked
  const prev = LEVELS[idx - 1];
  const prevTotal = getEffectiveLevelTotal(prev);
  return prevTotal > 0 && getLevelProgress(prev) >= prevTotal;
}

function puzzleLevel(puzzleNumber) {
  var r = (typeof _fullPackReader !== 'undefined') ? _fullPackReader : null;
  if (!r || !r.hasOrdering || !r._levelOrdering) return null;
  var baseIdx = r.decompose(puzzleNumber)[0];
  var names = {1:'easy',2:'medium',3:'hard',4:'hell'};
  for (var n = 1; n <= 4; n++) {
    if (r._levelOrdering[n] && r._levelOrdering[n].indexOf(baseIdx) !== -1) return names[n];
  }
  return null;
}

function openDeepLinkPuzzle(puzzleNumber) {
  var level = puzzleLevel(puzzleNumber);
  if (!level && _feature('world_lock')) {
    document.addEventListener('fullpack-ready', function once() {
      document.removeEventListener('fullpack-ready', once);
      openDeepLinkPuzzle(puzzleNumber);
    });
    return;
  }
  if (level && _feature('world_lock') && !isWorldOwned(level)) {
    showUnlockModal(level);
    return;
  }
  splashDismissed = true;
  var sp = document.getElementById('splash'); if (sp) sp.remove();
  startGame(puzzleNumber);
}

// --- 3-Tier Navigation ---
let _navWorld = null;   // current world (level key) for tier 2/3
let _navChapter = null; // current chapter index (0-based) for tier 3
let _navSubPage = 0;    // current sub-page (0-based) for tier 3 pagination

function getChapterCount(level) {
  return Math.ceil(getEffectiveLevelTotal(level) / getChapterSize(level));
}

function getChapterProgress(level, chapterIdx) {
  const completed = getLevelProgress(level);
  const chSize = getChapterSize(level);
  const chapterStart = chapterIdx * chSize;
  const total = getEffectiveLevelTotal(level);
  const chapterTotal = Math.min(chSize, total - chapterStart);
  const chapterDone = Math.max(0, Math.min(chapterTotal, completed - chapterStart));
  return { done: chapterDone, total: chapterTotal };
}

// Tier 1: World Hub (horizontal carousel)
let _carouselIdx = 0;

function _goToSlide(idx) {
  idx = Math.max(0, Math.min(LEVELS.length - 1, idx));
  _carouselIdx = idx;
  const track = document.querySelector('.carousel-track');
  if (track) track.style.transform = 'translateX(-' + (idx * 100) + '%)';
  document.querySelectorAll('.carousel-dots .dot').forEach(function(d, i) {
    d.classList.toggle('active', i === idx);
  });
  var arrows = document.querySelectorAll('.carousel-arrow');
  if (arrows.length === 2) {
    arrows[0].disabled = idx === 0;
    arrows[1].disabled = idx === LEVELS.length - 1;
  }
}

function renderWorldHub() {
  // Wait for config to load before setting offline defaults
  if (!_levelTotals.easy && _configLoaded) _levelTotals = {..._getOfflineTotals()};
  const container = document.getElementById('wp-world-map');
  container.innerHTML = '';
  let firstIncomplete = 0;

  // Build slides
  var trackHtml = '';
  for (let i = 0; i < LEVELS.length; i++) {
    const level = LEVELS[i];
    const total = getEffectiveLevelTotal(level);
    const completed = getLevelProgress(level);
    const pct = total > 0 ? Math.min(100, completed / total * 100) : 0;
    const unlocked = isLevelUnlocked(level);
    const isComplete = total > 0 && completed >= total;
    const theme = WORLD_THEMES[level];
    const color = LEVEL_COLORS[level];
    const chapters = getChapterCount(level);

    if (unlocked && !isComplete && firstIncomplete === 0 && i > 0) firstIncomplete = i;
    // If first world is incomplete, firstIncomplete stays 0

    // Current chapter info
    var chSize = getChapterSize(level);
    var currentChapter = Math.floor(completed / chSize);
    var chapterInProgress = completed - currentChapter * chSize;
    var chapterTotal = Math.min(chSize, total - currentChapter * chSize);
    if (completed >= total) currentChapter = chapters - 1;

    let statusText = '';
    if (!unlocked) {
      statusText = t('wp_unlock_req').replace('{level}', t('level_' + LEVELS[i - 1]));
    } else if (isComplete) {
      statusText = '\u2713 ' + t('wp_completed');
    } else {
      statusText = t('wp_chapter_progress')
        .replace('{ch}', currentChapter + 1)
        .replace('{total}', chapters)
        .replace('{done}', chapterInProgress)
        .replace('{size}', chapterTotal);
    }

    var cls = 'world-slide';
    if (!unlocked) cls += ' locked';
    if (isComplete) cls += ' completed';
    if (unlocked && !isComplete) cls += ' active';

    trackHtml += '<div class="' + cls + '" data-level="' + level + '" data-idx="' + i + '">' +
      '<div class="world-landscape">' +
        '<span class="world-badge">' + (i + 1) + '</span>' +
        '<span class="world-emoji">' + theme.icon + '</span>' +
        (!unlocked ? '<span class="world-lock">\uD83D\uDD12</span>' : '') +
      '</div>' +
      '<div class="world-details">' +
        '<div class="world-name">' + t('world_' + level) + '</div>' +
        '<div class="world-counts">' + statusText + '</div>' +
        '<div class="world-bar"><div class="world-fill" style="width:' + pct.toFixed(1) + '%;background:' + color + '"></div></div>' +
        '<div class="world-pct" style="color:' + color + '">' + Math.floor(pct) + '%</div>' +
      '</div>' +
    '</div>';
  }

  container.innerHTML =
    '<div class="carousel-track">' + trackHtml + '</div>' +
    '<div class="carousel-nav">' +
      '<button class="carousel-arrow left" aria-label="Previous">\u25C0</button>' +
      '<div class="carousel-dots">' +
        LEVELS.map(function(_, i) { return '<span class="dot' + (i === firstIncomplete ? ' active' : '') + '"></span>'; }).join('') +
      '</div>' +
      '<button class="carousel-arrow right" aria-label="Next">\u25B6</button>' +
    '</div>';

  // Click handlers for slides
  container.querySelectorAll('.world-slide:not(.locked)').forEach(function(slide) {
    slide.addEventListener('click', function() {
      openChapterGrid(slide.dataset.level);
    });
  });
  container.querySelectorAll('.world-slide.locked').forEach(function(slide) {
    slide.addEventListener('click', function() {
      if (_feature('world_lock') && typeof showUnlockModal === 'function')
        showUnlockModal(slide.dataset.level);
    });
  });

  // Arrow navigation
  container.querySelector('.carousel-arrow.left').addEventListener('click', function(e) {
    e.stopPropagation();
    _goToSlide(_carouselIdx - 1);
  });
  container.querySelector('.carousel-arrow.right').addEventListener('click', function(e) {
    e.stopPropagation();
    _goToSlide(_carouselIdx + 1);
  });

  // Dot navigation
  container.querySelectorAll('.carousel-dots .dot').forEach(function(dot, i) {
    dot.addEventListener('click', function(e) {
      e.stopPropagation();
      _goToSlide(i);
    });
  });

  // Touch/pointer swipe
  var track = container.querySelector('.carousel-track');
  var startX = 0, startY = 0, dragging = false, dx = 0, swiping = false;
  track.addEventListener('pointerdown', function(e) {
    startX = e.clientX; startY = e.clientY; dragging = true; dx = 0; swiping = false;
  });
  track.addEventListener('pointermove', function(e) {
    if (!dragging) return;
    dx = e.clientX - startX;
    var dy = e.clientY - startY;
    if (!swiping && Math.abs(dx) > 10) {
      swiping = true;
      track.setPointerCapture(e.pointerId);
      track.style.transition = 'none';
    }
    if (!swiping) return;
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dx) < 10) return;
    var base = -_carouselIdx * 100;
    var offset = dx / container.offsetWidth * 100;
    track.style.transform = 'translateX(' + (base + offset) + '%)';
  });
  function endSwipe() {
    if (!dragging) return;
    dragging = false;
    if (!swiping) return;
    swiping = false;
    track.style.transition = '';
    if (dx > 50) _goToSlide(_carouselIdx - 1);
    else if (dx < -50) _goToSlide(_carouselIdx + 1);
    else _goToSlide(_carouselIdx);
  }
  track.addEventListener('pointerup', endSwipe);
  track.addEventListener('pointercancel', endSwipe);

  // Set initial slide
  _carouselIdx = firstIncomplete;
  _goToSlide(firstIncomplete);

  // Keyboard nav when world hub is visible
  container._keyHandler = function(e) {
    if (document.getElementById('welcome-panel').classList.contains('hidden')) return;
    if (document.getElementById('chapter-modal').classList.contains('show')) return;
    if (e.key === 'ArrowLeft') _goToSlide(_carouselIdx - 1);
    else if (e.key === 'ArrowRight') _goToSlide(_carouselIdx + 1);
  };
  document.removeEventListener('keydown', container._prevKeyHandler);
  document.addEventListener('keydown', container._keyHandler);
  container._prevKeyHandler = container._keyHandler;

  // Quick resume
  const resumeBtn = document.getElementById('wp-resume');
  let resumeLevel = null;
  for (const level of LEVELS) {
    const total = getEffectiveLevelTotal(level);
    const completed = getLevelProgress(level);
    if (isLevelUnlocked(level) && total > 0 && completed < total) {
      resumeLevel = level;
      break;
    }
  }
  if (!localStorage.getItem("octile_onboarded")) {
    resumeBtn.innerHTML = '\u25B6 繼續新手村';
    resumeBtn.style.display = '';
    resumeBtn.onclick = () => startVillage();
  } else if (resumeLevel) {
    const slot = getLevelProgress(resumeLevel) + 1;
    resumeBtn.innerHTML = '\u25B6 ' + t('wp_resume').replace('{level}', t('level_' + resumeLevel)).replace('{n}', slot);
    // Add last played time if available
    var _lastPlayed = localStorage.getItem('octile_last_played');
    if (_lastPlayed) {
      var _ago = formatRelativeTime(parseInt(_lastPlayed));
      resumeBtn.innerHTML += '<span class="wp-resume-ago">' + _ago + '</span>';
    }
    resumeBtn.style.display = '';
    resumeBtn.onclick = () => startLevel(resumeLevel);
  } else {
    resumeBtn.style.display = 'none';
  }
}

// Tier 2: Chapter Grid (full-screen modal)
function openChapterGrid(level) {
  _navWorld = level;
  const total = getEffectiveLevelTotal(level);
  const completed = getLevelProgress(level);
  const chapters = getChapterCount(level);
  const color = LEVEL_COLORS[level];

  document.getElementById('chapter-title').textContent = t('world_' + level);
  document.getElementById('chapter-progress').textContent = completed.toLocaleString() + ' / ' + total.toLocaleString();

  const grid = document.getElementById('chapter-grid');
  grid.innerHTML = '';

  // Find active chapter (first incomplete)
  let activeChapter = -1;
  for (let c = 0; c < chapters; c++) {
    const cp = getChapterProgress(level, c);
    if (cp.done < cp.total) { activeChapter = c; break; }
  }

  for (let c = 0; c < chapters; c++) {
    const cp = getChapterProgress(level, c);
    const pct = cp.total > 0 ? (cp.done / cp.total * 100) : 0;
    const isDone = cp.done >= cp.total;
    const isChapterActive = c === activeChapter;
    const isLocked = c > 0 && !isDone && c > activeChapter;

    const tile = document.createElement('button');
    tile.className = 'chapter-tile' + (isDone ? ' done' : '') + (isChapterActive ? ' active' : '') + (isLocked ? ' locked' : '');
    tile.style.setProperty('--ch-color', color);
    tile.disabled = isLocked;

    if (isDone) {
      tile.innerHTML = '<span class="ch-num">' + (c + 1) + '</span><span class="ch-check">\u2713</span>';
    } else if (pct > 0) {
      // Ring progress
      const deg = Math.round(pct * 3.6);
      tile.style.setProperty('--ch-deg', deg + 'deg');
      tile.innerHTML = '<span class="ch-num">' + (c + 1) + '</span>';
      tile.classList.add('partial');
    } else {
      tile.innerHTML = '<span class="ch-num">' + (c + 1) + '</span>';
    }

    if (!isLocked) {
      tile.addEventListener('click', () => openPuzzlePath(level, c));
    }
    grid.appendChild(tile);
  }

  // Fill empty slots up to 35 (7x5 grid)
  const gridSlots = 35;
  for (let i = chapters; i < gridSlots; i++) {
    const filler = document.createElement('div');
    filler.className = 'chapter-tile filler';
    grid.appendChild(filler);
  }

  // Show modal (no scroll needed — grid fits in view)
  document.getElementById('chapter-modal').classList.add('show');
}

// Tier 3: Puzzle Path (Snake, full-screen modal) with sub-page pagination
function openPuzzlePath(level, chapterIdx) {
  _navWorld = level;
  _navChapter = chapterIdx;

  const total = getEffectiveLevelTotal(level);
  const completed = getLevelProgress(level);
  const chSize = getChapterSize(level);
  const chapterStart = chapterIdx * chSize;
  const chapterTotal = Math.min(chSize, total - chapterStart);
  const chapterDone = Math.max(0, Math.min(chapterTotal, completed - chapterStart));
  const totalPages = Math.ceil(chapterTotal / SUB_PAGE_SIZE);

  // Auto-detect correct sub-page: page containing next unsolved puzzle
  const nextUnsolved = chapterDone; // 0-based index within chapter
  _navSubPage = Math.min(Math.floor(nextUnsolved / SUB_PAGE_SIZE), totalPages - 1);

  renderPuzzlePage(level, chapterIdx, _navSubPage);

  document.getElementById('path-modal').classList.add('show');
  setTimeout(() => {
    const nextNode = document.getElementById('path-grid').querySelector('.path-node.next');
    if (nextNode) nextNode.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 100);
}

function renderPuzzlePage(level, chapterIdx, subPage) {
  const total = getEffectiveLevelTotal(level);
  const completed = getLevelProgress(level);
  const chSize = getChapterSize(level);
  const chapterStart = chapterIdx * chSize;
  const chapterTotal = Math.min(chSize, total - chapterStart);
  const chapterDone = Math.max(0, Math.min(chapterTotal, completed - chapterStart));
  const color = LEVEL_COLORS[level];
  const totalPages = Math.ceil(chapterTotal / SUB_PAGE_SIZE);

  document.getElementById('path-title').textContent = t('world_' + level) + ' \u2014 ' + t('wp_chapter') + ' ' + (chapterIdx + 1);
  document.getElementById('path-progress').textContent = chapterDone + ' / ' + chapterTotal;

  // Sub-page range
  const pageStart = subPage * SUB_PAGE_SIZE; // 0-based within chapter
  const pageEnd = Math.min(pageStart + SUB_PAGE_SIZE, chapterTotal);
  const pageCount = pageEnd - pageStart;

  const pathEl = document.getElementById('path-grid');
  pathEl.innerHTML = '';

  // Pagination bar (if more than 1 page)
  if (totalPages > 1) {
    const paginationEl = document.createElement('div');
    paginationEl.className = 'path-pagination';
    const prevBtn = document.createElement('button');
    prevBtn.className = 'path-page-btn';
    prevBtn.textContent = '\u25C0';
    prevBtn.disabled = subPage <= 0;
    prevBtn.addEventListener('click', () => { _navSubPage = subPage - 1; renderPuzzlePage(level, chapterIdx, _navSubPage); });
    const label = document.createElement('span');
    label.className = 'path-page-label';
    label.textContent = (subPage + 1) + ' / ' + totalPages;
    const nextBtn = document.createElement('button');
    nextBtn.className = 'path-page-btn';
    nextBtn.textContent = '\u25B6';
    nextBtn.disabled = subPage >= totalPages - 1;
    nextBtn.addEventListener('click', () => { _navSubPage = subPage + 1; renderPuzzlePage(level, chapterIdx, _navSubPage); });
    paginationEl.appendChild(prevBtn);
    paginationEl.appendChild(label);
    paginationEl.appendChild(nextBtn);
    pathEl.appendChild(paginationEl);
  }

  const COLS = 5;
  const rows = Math.ceil(pageCount / COLS);

  for (let r = 0; r < rows; r++) {
    const rowEl = document.createElement('div');
    rowEl.className = 'path-row' + (r % 2 === 1 ? ' reverse' : '');

    for (let c = 0; c < COLS; c++) {
      const idxInPage = r * COLS + c;
      if (idxInPage >= pageCount) break;
      const idxInChapter = pageStart + idxInPage;
      const slot = chapterStart + idxInChapter + 1; // 1-based global slot
      const isSolved = slot <= completed;
      const isNext = isBlockUnsolved() && slot === completed + 1;
      const isNodeLocked = isBlockUnsolved() && slot > completed + 1;

      const node = document.createElement('button');
      node.className = 'path-node' + (isSolved ? ' solved' : '') + (isNext ? ' next' : '') + (isNodeLocked ? ' locked' : '');
      node.style.setProperty('--node-color', color);

      // Display number within chapter (1-based)
      const displayNum = idxInChapter + 1;
      if (isSolved) {
        node.innerHTML = '<span class="node-check">\u2713</span>';
      } else {
        node.innerHTML = '<span class="node-num">' + displayNum + '</span>';
      }

      if (!isNodeLocked) {
        node.addEventListener('click', async () => {
          document.getElementById('path-modal').classList.remove('show');
          document.getElementById('chapter-modal').classList.remove('show');
          currentLevel = level;
          currentSlot = slot;
          try {
            const data = await fetchLevelPuzzle(level, slot);
            currentPuzzleNumber = data.puzzle_number;
            _isDailyChallenge = false;
            _dailyChallengeLevel = null;
            _dailyDate = null;
            startGame(currentPuzzleNumber);
          } catch (e) {
            console.warn('[Octile] Puzzle fetch failed:', e.message);
            alert(t('offline_level_limit'));
          }
        });
      }

      rowEl.appendChild(node);

      // Add connector between nodes (except last in row)
      if (c < COLS - 1 && idxInPage + 1 < pageCount) {
        const conn = document.createElement('div');
        conn.className = 'path-conn' + (slot < completed ? ' done' : slot === completed ? ' active' : '');
        rowEl.appendChild(conn);
      }
    }

    pathEl.appendChild(rowEl);

    // Add vertical connector between rows
    if (r < rows - 1) {
      const vconn = document.createElement('div');
      vconn.className = 'path-vconn' + (r % 2 === 1 ? ' left' : ' right');
      const lastInRow = Math.min((r + 1) * COLS, pageCount);
      const slotAtEnd = chapterStart + pageStart + lastInRow;
      vconn.classList.toggle('done', slotAtEnd <= completed);
      pathEl.appendChild(vconn);
    }
  }

  // Play Next button
  const playBtn = document.getElementById('path-play-next');
  if (chapterDone < chapterTotal) {
    const nextSlot = chapterStart + chapterDone + 1;
    playBtn.textContent = '\u25B6 ' + t('wp_play_next');
    playBtn.style.display = '';
    playBtn.onclick = async () => {
      document.getElementById('path-modal').classList.remove('show');
      document.getElementById('chapter-modal').classList.remove('show');
      currentLevel = level;
      currentSlot = nextSlot;
      try {
        const data = await fetchLevelPuzzle(level, nextSlot);
        currentPuzzleNumber = data.puzzle_number;
        _isDailyChallenge = false;
        _dailyChallengeLevel = null;
        _dailyDate = null;
        startGame(currentPuzzleNumber);
      } catch (e) {
        console.warn('[Octile] Puzzle fetch failed:', e.message);
        alert(t('offline_level_limit'));
      }
    };
  } else {
    playBtn.style.display = 'none';
  }
}

function showTier1() {
  _navWorld = null;
  _navChapter = null;
  renderWorldHub();
}

// Kept for compatibility — delegates to new system
function updateWelcomeLevels() {
  renderWorldHub();
}

async function startLevel(level) {
  if (!isLevelUnlocked(level)) return;
  _isDailyChallenge = false;
  _dailyChallengeLevel = null;
  _dailyDate = null;
  if (!hasEnoughEnergy()) { showEnergyModal(true); return; }
  const total = getEffectiveLevelTotal(level);
  if (total === 0) return; // level data not loaded
  currentLevel = level;
  currentSlot = getLevelProgress(level) + 1;
  if (currentSlot > total) {
    showLevelComplete(level, total);
    return;
  }
  try {
    const data = await fetchLevelPuzzle(level, currentSlot);
    currentPuzzleNumber = data.puzzle_number;
    startGame(currentPuzzleNumber);
  } catch (e) {
    console.warn('[Octile] Level puzzle fetch failed:', e.message);
    currentLevel = null;
    alert(t('offline_level_limit'));
  }
}

function advanceLevelProgress() {
  if (!currentLevel) return;
  const completed = getLevelProgress(currentLevel);
  if (currentSlot > completed) {
    setLevelProgress(currentLevel, currentSlot);
  }
}

function updateLevelNav() {
  const nav = document.getElementById('level-nav');
  if (_villageLevel) {
    document.getElementById('action-bar').style.display = '';
    nav.style.display = '';
    document.getElementById('level-label').textContent =
      '🌱 新手村 ' + _villageLevel + ' / 5';
    document.getElementById('level-prev').style.display = 'none';
    document.getElementById('level-next').style.display = 'none';
    return;
  }
  document.getElementById('level-prev').style.display = '';
  document.getElementById('level-next').style.display = '';
  // Show level nav only during active gameplay
  if (!currentLevel || !document.body.classList.contains('in-game')) {
    nav.style.display = 'none';
    return;
  }
  nav.style.display = '';
  const total = getEffectiveLevelTotal(currentLevel);
  const completed = getLevelProgress(currentLevel);
  document.getElementById('level-label').textContent =
    (LEVEL_DOTS[currentLevel] || '') + ' ' + t('level_' + currentLevel) + ' #' + currentSlot;
  const prevBtn = document.getElementById('level-prev');
  const nextBtn = document.getElementById('level-next');
  prevBtn.disabled = currentSlot <= 1;
  // Only disable "next" when it is DEFINITELY not allowed:
  // (1) at level end (if total is known), OR
  // (2) at/past the frontier slot (completed + 1)
  const atEnd = total > 0 && currentSlot >= total;
  const frontierSlot = completed + 1;
  const atFrontier = currentSlot >= frontierSlot;
  nextBtn.disabled = atEnd || atFrontier;
}

async function goLevelSlot(slot) {
  if (!currentLevel) return;
  const total = getEffectiveLevelTotal(currentLevel);
  const completed = getLevelProgress(currentLevel);
  if (slot < 1 || (total > 0 && slot > total)) return;
  const targetSlot = slot;
  const isForward = targetSlot > currentSlot;
  const frontierSlot = completed + 1;
  if (isForward && targetSlot > frontierSlot) {
    playSound('error');
    updateLevelNav();
    return;
  }
  try {
    const data = await fetchLevelPuzzle(currentLevel, targetSlot);
    currentSlot = targetSlot;
    currentPuzzleNumber = data.puzzle_number;
    await resetGame(currentPuzzleNumber);
    updateLevelNav();
  } catch (e) {
    console.warn('[Octile] Level puzzle fetch failed:', e.message);
    alert(t('offline_level_limit'));
    updateLevelNav();
  }
}

const BOARD_SIZE = 8;
const PIECE_CELL_PX = 28; // mobile default; overridden dynamically on desktop


// Backtracking solver for hint (non-grey pieces, sorted largest first)
const SOLVER_PIECES = [
  { id: 'blue2',  base: [[0,0],[0,1],[0,2],[0,3],[1,0],[1,1],[1,2],[1,3],[2,0],[2,1],[2,2],[2,3]] },
  { id: 'blue1',  base: [[0,0],[0,1],[0,2],[0,3],[0,4],[1,0],[1,1],[1,2],[1,3],[1,4]] },
  { id: 'yel1',   base: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,0],[2,1],[2,2]] },
  { id: 'yel2',   base: [[0,0],[0,1],[0,2],[0,3],[1,0],[1,1],[1,2],[1,3]] },
  { id: 'red1',   base: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]] },
  { id: 'white1', base: [[0,0],[0,1],[0,2],[0,3],[0,4]] },
  { id: 'red2',   base: [[0,0],[0,1],[0,2],[0,3]] },
  { id: 'white2', base: [[0,0],[0,1],[1,0],[1,1]] },
];

function solverGetRotations(cells) {
  const seen = new Set(), results = [];
  let cur = cells;
  for (let r = 0; r < 4; r++) {
    const minR = Math.min(...cur.map(c => c[0]));
    const minC = Math.min(...cur.map(c => c[1]));
    const norm = cur.map(c => [c[0] - minR, c[1] - minC]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const key = norm.toString();
    if (!seen.has(key)) { seen.add(key); results.push(norm); }
    cur = cur.map(c => [c[1], -c[0]]);
  }
  return results;
}

const SOLVER_SHAPES = SOLVER_PIECES.map(p => ({
  id: p.id,
  rotations: solverGetRotations(p.base)
}));

function solvePuzzle(greyBoard) {
  const bd = greyBoard.map(r => [...r]);
  const placed = new Array(SOLVER_SHAPES.length).fill(false);

  function solve() {
    let er = -1, ec = -1;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (!bd[r][c]) { er = r; ec = c; r = 8; break; }
      }
    }
    if (er === -1) return true;

    for (let pi = 0; pi < SOLVER_SHAPES.length; pi++) {
      if (placed[pi]) continue;
      const sp = SOLVER_SHAPES[pi];
      for (const rot of sp.rotations) {
        for (const [ar, ac] of rot) {
          const offR = er - ar, offC = ec - ac;
          let fits = true;
          for (const [sr, sc] of rot) {
            const r = sr + offR, c = sc + offC;
            if (r < 0 || r >= 8 || c < 0 || c >= 8 || bd[r][c]) { fits = false; break; }
          }
          if (!fits) continue;
          placed[pi] = true;
          for (const [sr, sc] of rot) bd[sr + offR][sc + offC] = sp.id;
          if (solve()) return true;
          placed[pi] = false;
          for (const [sr, sc] of rot) bd[sr + offR][sc + offC] = null;
        }
      }
    }
    return false;
  }

  solve();
  return bd;
}




// Taglines, facts, quotes, nicknames — all loaded from translations.json

function _systemLang() { return /^(zh|ko|ja)/.test(navigator.language) ? 'zh' : 'en'; }
let _langPref = localStorage.getItem('octile_lang') || 'system';
let currentLang = _langPref === 'system' ? _systemLang() : _langPref;
let motivationShown = false;
let motivationTimeout = null;

function getTaglines() { return t('taglines'); }
function getWinFacts() { return t('win_facts'); }
function getMotivationQuotes() { return t('motivation_quotes'); }

let board = []; // 8x8, null or pieceId string
let pieces = [];
let timerInterval = null;
let startTime = 0;
let elapsed = 0;
let elapsedBeforePause = 0;
let paused = false;
let gameOver = false;
let currentPuzzleNumber = 1;
let currentSolution = null; // 8x8 array of piece IDs for hint
let hintTimeout = null;
var MAX_HINTS = 3;
var HINT_DIAMOND_COST = 100;
var UNLOCK_PUZZLE_DIAMOND_COST = 50;

function _loadHintData() {
  try { return JSON.parse(localStorage.getItem('octile_daily_hints') || '{}'); }
  catch { return {}; }
}

function _saveHintData(data) {
  localStorage.setItem('octile_daily_hints', JSON.stringify(data));
}

// Called when a new puzzle starts — roll over to today if date changed
function rolloverDailyHints() {
  const today = new Date().toISOString().slice(0, 10);
  const data = _loadHintData();
  if (data.date !== today) {
    _saveHintData({ date: today, used: 0 });
  }
}

function getHintsUsedToday() {
  if (_debugUnlimitedHints) return 0;
  return _loadHintData().used || 0;
}

function useHint() {
  if (_debugUnlimitedHints) return;
  const data = _loadHintData();
  data.used = (data.used || 0) + 1;
  _saveHintData(data);
}
let timerStarted = false;
let piecesPlacedCount = 0; // track for tutorial
let _moveLog = []; // [combined, combined, ...] — each placement recorded for anti-cheat
let _placementOrder = []; // piece IDs in placement order, for undo

// --- Daily Challenge (Steam-exclusive) ---

function getDailyChallengeDate() {
  return new Date().toISOString().slice(0, 10);
}

