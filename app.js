/* 汉语哼鸣语音练习 — 学生端主逻辑 */
(function () {
'use strict';

const H = window.HumConfig;
const GAS_KEY = 'humming_gas_url';
const BUILD = 'v7';

const S = {
  gasUrl: '', config: null, setIndex: 0,
  words: [],        /* 训练顺序（第 3-4 步用） */
  preWords: [],     /* 前测顺序 */
  postWords: [],    /* 后测顺序 */
  name: '', group: '', date: '', sessionId: '',
  step: 0, wi: 0, cycle: 0, demoCount: 0,
  inFamiliar: true,          /* true=本词还在「听 N 次」阶段；false=已进入循环 */
  phase: 'listen', readTakes: 0, humDone: false,
  stream: null, videoRec: null, videoChunks: [], audioStream: null,
  humRec: null, humChunks: [], humBlob: null,
  takeRec: null, takeChunks: [],
  recOn: false, recStopCb: null, recTimer: 0,   /* 录音的显式开关，不依赖录音器自身状态 */
  logs: [], leaveCount: 0, leaveMs: 0, hiddenAt: 0,
  startedAt: 0, stepTimes: [], checkinAt: 0, endedAt: 0,
  busy: false
};

const $ = (id) => document.getElementById(id);
const bi = (zh, it) => '<span class="zh">' + zh + '</span><span class="it">' + it + '</span>';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => (n < 10 ? '0' + n : '' + n);

function toast(msg, ms) {
  const el = $('toast'); el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add('hidden'), ms || 3000);
}

/* 出错时在页面顶部显示红条：宁可难看，也不能让学生对着没反应的按钮干等 */
function showErr(msg) {
  const el = $('errBar');
  if (!el) return;
  el.textContent = '⚠ ' + msg;
  el.classList.remove('hidden');
  log('ui_error', { '说明': String(msg).slice(0, 200) });
}

/* ================= 与后端通信 ================= */
function gasPost(action, payload) {
  if (!S.gasUrl) return Promise.resolve({ ok: false, offline: true });
  return fetch(S.gasUrl, {
    method: 'POST', mode: 'no-cors',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(Object.assign({ action: action }, payload || {}))
  }).then(() => ({ ok: true })).catch((e) => ({ ok: false, error: String(e) }));
}
function gasJsonp(params) {
  return new Promise((resolve, reject) => {
    if (!S.gasUrl) return reject(new Error('no url'));
    const cb = 'cb_' + Date.now() + '_' + Math.floor(Math.random() * 1e6);
    const q = new URLSearchParams(Object.assign({}, params, { callback: cb }));
    const sc = document.createElement('script');
    const timer = setTimeout(() => { cleanup(); reject(new Error('timeout')); }, 20000);
    function cleanup() { clearTimeout(timer); try { delete window[cb]; } catch (e) { window[cb] = undefined; } if (sc.parentNode) sc.parentNode.removeChild(sc); }
    window[cb] = (d) => { cleanup(); resolve(d); };
    sc.onerror = () => { cleanup(); reject(new Error('network')); };
    sc.src = S.gasUrl + '?' + q.toString();
    document.head.appendChild(sc);
  });
}

/* ================= 日志 ================= */
function setLabel() { return H.setLabel(S.config, S.setIndex); }

function log(event, extra) {
  const rec = Object.assign({
    '时间戳': new Date().toISOString(),
    '会话ID': S.sessionId,
    '姓名': S.name,
    '日期': S.date,
    '组别': S.group,
    '套号': setLabel(),
    '事件': event,
    '页面可见': document.visibilityState === 'visible' ? '是' : '否',
    '已用毫秒': S.startedAt ? Date.now() - S.startedAt : 0
  }, extra || {});
  S.logs.push(rec);
  try { localStorage.setItem('humming_logs_backup', JSON.stringify(S.logs.slice(-300))); } catch (e) {}
  gasPost('log', { record: rec });
}

function pushSession(patch) {
  /* 步骤已合并为 4 步：①信息 ②前测 ③听—哼—读 ④后测；第五步列改记结束/打卡时刻 */
  const row = {
    '会话ID': S.sessionId, '姓名': S.name, '日期': S.date, '组别': S.group, '套号': setLabel(),
    '登录时间': S.startedAt ? new Date(S.startedAt).toISOString() : '',
    '第一步': S.stepTimes[0] || '', '第二步': S.stepTimes[1] || '', '第三步': S.stepTimes[2] || '',
    '第四步': S.stepTimes[3] || '', '第五步': S.endedAt || '',
    '打卡时间': S.checkinAt || '', '结束时间': S.endedAt || '',
    '总时长毫秒': S.startedAt ? ((S.endedAt || Date.now()) - S.startedAt) : '',
    '离开次数': S.leaveCount, '离开总毫秒': S.leaveMs
  };
  gasPost('session', { row: Object.assign(row, patch || {}) });
}

/* ================= 切屏/可见性监测 ================= */
function initMonitoring() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      S.hiddenAt = Date.now();
      log('leave_page', { '说明': '页面隐藏/切屏' });
    } else if (S.hiddenAt) {
      const d = Date.now() - S.hiddenAt;
      S.leaveCount++; S.leaveMs += d;
      log('return_page', { '说明': '离开 ' + Math.round(d / 1000) + ' 秒' });
      S.hiddenAt = 0;
      pushSession();
    }
  });
  window.addEventListener('beforeunload', () => { if (S.gasUrl) pushSession({ '结束时间': new Date().toISOString() }); });
}

/* ================= 步骤导航 ================= */
const STEPS = [
  { zh: '个人信息', it: 'Dati' },
  { zh: '前测', it: 'Pre-test' },
  { zh: '听—哼—读', it: 'Ascolto–Humming' },
  { zh: '后测', it: 'Post-test' }
];

function renderProgress() {
  const idx = Math.min(S.step, STEPS.length - 1);
  $('progress').firstElementChild.style.width = (idx / (STEPS.length - 1) * 100) + '%';
  $('progressLabels').innerHTML = STEPS.map((s, i) =>
    '<span class="' + (i <= idx ? 'on' : '') + '">' + (i + 1) + '. ' + s.zh + '</span>').join('');
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach((el) => el.classList.toggle('active', el.id === id));
  window.scrollTo(0, 0);
}

function block(zh, it) {
  $('blockedHint').innerHTML = bi(zh, it);
  showScreen('screen-blocked');
}

function stampStep(i) {
  S.stepTimes[i] = new Date().toISOString();
  S.step = Math.min(i, STEPS.length - 1);
  renderProgress();
  pushSession();
}

/* ================= 媒体 ================= */
function pickVideoMime() {
  const list = ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm'];
  for (const m of list) if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
  return '';
}
function pickAudioMime() {
  const list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
  for (const m of list) if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
  return '';
}

async function startMedia() {
  const constraints = {
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15 } }
  };
  S.stream = await navigator.mediaDevices.getUserMedia(constraints);
  $('camPreview').srcObject = S.stream;
  $('camPreview').classList.remove('hidden');
  $('recBadge').classList.remove('hidden');

  const vm = pickVideoMime();
  S.videoRec = new MediaRecorder(S.stream, vm
    ? { mimeType: vm, videoBitsPerSecond: 350000, audioBitsPerSecond: 96000 }
    : { videoBitsPerSecond: 350000 });
  S.videoRec.ondataavailable = (e) => { if (e.data && e.data.size) S.videoChunks.push(e.data); };
  S.videoRec.start(5000);
}

function audioOnlyStream() { return new MediaStream(S.stream.getAudioTracks()); }

/* 取一段“现在真能用”的音频流。
 * 主音频轨可能被系统收回（拔耳机、别的程序抢麦、切后台），所以不能只靠最初那一段。 */
const AUDIO_CONSTRAINTS = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
function hasLiveAudio(s) { return !!(s && s.getAudioTracks().some((t) => t && t.readyState === 'live')); }
async function ensureAudioStream() {
  if (hasLiveAudio(S.stream)) {
    return new MediaStream(S.stream.getAudioTracks().filter((t) => t && t.readyState === 'live'));
  }
  if (hasLiveAudio(S.audioStream)) return S.audioStream;
  try {
    S.audioStream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS });
    log('audio_reacquired', { '说明': '原音频轨失效，已重新申请麦克风' });
    return S.audioStream;
  } catch (e) {
    log('audio_fail', { '说明': String((e && e.name) || e) });
    return null;
  }
}

function startHumSession() {
  if (S.humRec) return;
  const am = pickAudioMime();
  S.humRec = new MediaRecorder(audioOnlyStream(), am ? { mimeType: am, audioBitsPerSecond: 128000 } : undefined);
  S.humRec.ondataavailable = (e) => { if (e.data && e.data.size) S.humChunks.push(e.data); };
  S.humRec.start(5000);
}
function stopHumSession() {
  return new Promise((resolve) => {
    if (!S.humRec || S.humRec.state === 'inactive') { resolve(); return; }
    S.humRec.onstop = () => {
      S.humBlob = new Blob(S.humChunks, { type: 'audio/webm' });
      resolve();
    };
    S.humRec.stop();
  });
}

/* 单次录音（用于回听）
 * audioEl/boxEl：这次录音的回听播放器和外框（哼鸣页、朗读页各有一套）
 * 注意：绝不依赖 MediaRecorder.state 判断“是否在录”，因为它可能自己停掉，
 * 那样“停止”按钮会变成“重新开始”，学生就永远卡在这一步。这里用显式开关 S.recOn。 */
function beginTake(stream, audioEl, boxEl) {
  const src = stream || (hasLiveAudio(S.stream) ? new MediaStream(S.stream.getAudioTracks().filter((t) => t && t.readyState === 'live')) : null);
  if (!src || !src.getAudioTracks().length) throw new Error('没有可用的麦克风');
  const am = pickAudioMime();
  S.takeChunks = [];
  const rec = new MediaRecorder(src, am ? { mimeType: am, audioBitsPerSecond: 128000 } : undefined);
  S.takeRec = rec;
  rec.ondataavailable = (e) => { if (e.data && e.data.size) S.takeChunks.push(e.data); };
  rec.onstop = () => {
    const blob = new Blob(S.takeChunks, { type: 'audio/webm' });
    if (audioEl) {
      if (audioEl.dataset.url) { try { URL.revokeObjectURL(audioEl.dataset.url); } catch (e) {} }
      const url = URL.createObjectURL(blob);
      audioEl.dataset.url = url;
      audioEl.src = url;
      if (boxEl) boxEl.classList.remove('hidden');
    }
    /* 录音器自己停了（设备被占用/断开）：当作用户点了停止，继续往下走 */
    if (S.recOn) {
      S.recOn = false;
      stopRecWatch();
      log('rec_auto_stop', { '说明': '录音器自行停止，已自动收尾' });
      const cb = S.recStopCb; S.recStopCb = null;
      if (cb) cb();
    }
  };
  rec.onerror = (e) => {
    log('rec_error', { '说明': String((e && e.error && e.error.name) || 'record error') });
    if (S.recOn) {
      S.recOn = false;
      stopRecWatch();
      const cb = S.recStopCb; S.recStopCb = null;
      if (cb) cb();
    }
  };
  rec.start(1000);
  S.recOn = true;
  startRecWatch();
}

function endTake() {
  S.recOn = false;
  stopRecWatch();
  if (S.takeRec && S.takeRec.state !== 'inactive') {
    try { S.takeRec.stop(); } catch (e) {}
  }
}

/* 录音看门狗：超过 90 秒自动收尾，避免学生开着录音走神后卡死 */
function startRecWatch() {
  stopRecWatch();
  S.recTimer = setTimeout(() => {
    if (!S.recOn) return;
    log('rec_watchdog', { '说明': '录音超过 90 秒，自动停止' });
    const cb = S.recStopCb; S.recOn = false; S.recStopCb = null;
    try { if (S.takeRec && S.takeRec.state !== 'inactive') S.takeRec.stop(); } catch (e) {}
    if (cb) cb();
  }, 90000);
}
function stopRecWatch() {
  if (S.recTimer) { clearTimeout(S.recTimer); S.recTimer = 0; }
}

/* ================= 示范音 ================= */
const AUDIO_CACHE = {};
function preloadAudio() {
  S.words.forEach((w) => {
    if (!w.audio) return;
    const a = new Audio();
    a.preload = 'auto'; a.src = w.audio;
    AUDIO_CACHE[w.id] = a;
  });
  // 预取下一套/测试词也不必要，词表已在配置里
}

function playWord(w) {
  return new Promise((resolve) => {
    const a = AUDIO_CACHE[w.id];
    if (a) {
      try { a.currentTime = 0; } catch (e) {}
      const done = () => { a.removeEventListener('ended', done); resolve(); };
      a.addEventListener('ended', done);
      a.play().then(() => {}).catch(() => { tts(w.text); setTimeout(resolve, 1200); });
      setTimeout(() => resolve(), 5000);
      return;
    }
    tts(w.text);
    setTimeout(resolve, 1400);
  });
}
function tts(text) {
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-CN'; u.rate = 0.8;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch (e) {}
}

/* 播一次，最多等 9 秒。任何播放异常都不能把流程卡死（学生点不动按钮是最坏的结果） */
const PLAY_GUARD_MS = 9000;
function playOnce(w) {
  return Promise.race([
    playWord(w).catch((e) => { log('play_error', { '说明': String((e && e.message) || e) }); }),
    new Promise((r) => setTimeout(r, PLAY_GUARD_MS))
  ]);
}

/* ================= ① 个人信息 ================= */
async function onStart() {
  const name = $('startName').value.trim();
  const group = $('startGroup').value.trim();
  const date = $('startDate').value;
  if (!name) { $('startErr').textContent = '请填写姓名 / Inserisci il nome'; return; }
  if (!group) { $('startErr').textContent = '请填写组别 / Inserisci il gruppo'; return; }
  $('startErr').textContent = '';
  $('btnStart').disabled = true;
  $('btnStart').textContent = '正在申请摄像头和麦克风… / Autorizzazione…';

  S.name = name; S.group = group; S.date = date || new Date().toISOString().slice(0, 10);
  S.sessionId = [H.safeName(name), H.safeName(group), setLabel(), Date.now().toString(36)].join('_');
  S.startedAt = Date.now();

  try {
    await startMedia();
  } catch (e) {
    S.stream = null;
    $('recBadge').classList.add('hidden');
    $('camPreview').classList.add('hidden');
    log('media_denied', { '说明': String(e && e.name || e) });
    block('没有拿到摄像头或麦克风权限，无法开始。请点浏览器地址栏的权限图标允许后重新加载页面。',
      'Permessi fotocamera/microfono negati. Consenti i permessi e ricarica la pagina.');
    $('btnStart').disabled = false;
    $('btnStart').textContent = '开始练习 / Inizia';
    return;
  }

  stampStep(0);
  log('login', { '说明': '登录，开始练习' });
  pushSession();
  $('setBadge').textContent = setLabel() + (S.setIndex === H.TEST_INDEX ? ' 试跑' : '');
  $('setBadge').classList.remove('hidden');
  preloadAudio();
  toPre();
}

/* ================= ② 前测 ================= */
function renderWordList(el, list) {
  const arr = list || [];
  el.innerHTML = arr.map((w, i) =>
    '<div class="wl-item"><span class="wl-n">' + (i + 1) + '</span>' +
    '<span class="wl-w">' + esc(w.text) + '</span>' +
    '<span class="wl-p">' + esc(w.pinyin) + '</span>' +
    '<span class="wl-it">' + esc(w.it) + '</span></div>').join('');
}

function toPre() {
  const f = H.fileName(S.name, S.group, S.setIndex, 'pre');
  $('preFile').textContent = f;
  $('preFileIt').textContent = f;
  $('btnCopyPre').onclick = () => copyText(f);
  renderWordList($('preList'), S.preWords);
  showScreen('screen-pre');
  stampStep(1);
  log('step_pre_enter', { '顺序': S.preWords.map((w) => w.id).join(',') });
}

/* ================= ③ 训练：听熟（N 次）→ 哼鸣页 → 朗读页 ================= */
function toTrain() {
  /* 万一浏览器缓存了新旧不一致的文件，宁可明确报错，也不要静默卡住 */
  if (!$('trPos') || !$('familiarBox') || !$('btnPlay') || !$('btnHum') || !$('btnHumNext') || !$('btnRead')) {
    showErr('页面文件版本不一致（浏览器缓存了旧文件）。请按 Ctrl+Shift+R 强制刷新，或用无痕窗口重新打开。');
    return;
  }
  S.step = 2; renderProgress();
  S.wi = 0;
  renderWord();
  stampStep(2);
  log('step_train_enter', { '顺序': S.words.map((w) => w.id).join(',') });
  /* 全程录音先开；即使失败也只记日志，页面照常可用 */
  try { startHumSession(); }
  catch (e) { log('hum_session_error', { '说明': String((e && e.message) || e) }); }
}

/* 清掉某个回听播放器里的临时录音（切词/切循环时用） */
function clearTake(audioEl, boxEl) {
  if (!audioEl) return;
  if (audioEl.dataset.url) { try { URL.revokeObjectURL(audioEl.dataset.url); } catch (e) {} delete audioEl.dataset.url; }
  try { audioEl.pause(); } catch (e) {}
  audioEl.removeAttribute('src');
  if (boxEl) boxEl.classList.add('hidden');
}

/* 载入第 S.wi 个词，回到本词的「听熟」阶段 */
function renderWord() {
  const w = S.words[S.wi];
  const plays = S.config.demoPlays || 0;
  S.cycle = 0;
  S.demoCount = 0;
  S.readTakes = 0;
  S.humDone = false;
  S.phase = 'listen';
  S.inFamiliar = plays > 0;
  S.recOn = false; S.recStopCb = null; stopRecWatch();

  const pos = (S.wi + 1) + ' / ' + S.words.length;
  const sl = setLabel();
  $('trPos').textContent = pos; $('humPos').textContent = pos; $('readPos').textContent = pos;
  $('trSet').textContent = sl; $('humSet').textContent = sl; $('readSet').textContent = sl;
  $('trZw').textContent = w.text; $('trPy').textContent = w.pinyin; $('trIt').textContent = w.it;
  $('humZw').textContent = w.text; $('humPy').textContent = w.pinyin;
  $('readZw').textContent = w.text; $('readPy').textContent = w.pinyin;

  $('famCount').textContent = '0';
  $('famNeed').textContent = plays;
  $('trStep').textContent = '熟悉 0 / ' + plays;

  clearTake($('humAudio'), $('humTakeBox'));
  clearTake($('readAudio'), $('readTakeBox'));
  $('humMeta').textContent = '';
  $('readMeta').textContent = '';

  $('btnHumListen').disabled = false;
  $('btnHum').textContent = '② 开始哼鸣 / Canticchia';
  $('btnHum').disabled = true;
  $('btnHum').classList.remove('rec-on');
  $('btnHumNext').disabled = true;

  $('btnRead').textContent = '开始朗读 / Leggi';
  $('btnRead').disabled = true;
  $('btnRead').classList.remove('rec-on');
  $('btnCycNext').disabled = true;

  goPhase();
}

/* 按状态切到对应页面——所有页面切换只从这里走，避免状态和屏幕对不上 */
function goPhase() {
  if (S.inFamiliar) { showScreen('screen-train'); renderFamiliar(); return; }
  if (S.phase === 'read') { showScreen('screen-read'); renderRead(); return; }
  showScreen('screen-hum'); renderHum();
}

/* ③-1 听熟页：每个词先听 N 次 */
function renderFamiliar() {
  $('famCount').textContent = S.demoCount;
  $('btnPlay').disabled = false;
  $('trStep').textContent = '熟悉 ' + S.demoCount + ' / ' + S.config.demoPlays;
  $('famHint').innerHTML = bi(
    '本词第一阶段：请点播放 <b>' + S.config.demoPlays + ' 次</b>，听这个词的示范读音，感受声调的旋律和高低。' +
    '听完 ' + S.config.demoPlays + ' 次后会进入这个词的「哼鸣」页。',
    'Prima fase: premi play <b>' + S.config.demoPlays + ' volte</b> e ascolta il modello di questa parola. ' +
    'Dopo si passa alla pagina «Humming».'
  );
}

/* ③-2 哼鸣页（先听 1 遍，再哼） */
function renderHum() {
  const w = S.words[S.wi];
  const listened = S.phase !== 'listen';
  $('humStep').textContent = '第 ' + (S.cycle + 1) + ' / ' + S.config.cycles + ' 循环';
  $('btnHum').disabled = !listened;
  $('btnHumNext').disabled = !S.humDone;
  /* 录好之后收起「听示范音」，把屏幕留给回听和下一步（不需要滚动） */
  $('btnHumListen').style.display = S.humDone ? 'none' : '';
  if (!listened) {
    $('humHint').innerHTML = bi('① 先点「听示范音」听一遍「' + esc(w.text) + '」，听完就能开始哼鸣。',
      '① Prima ascolta il modello, poi potrai canticchiare.');
  } else if (!S.humDone) {
    $('humHint').innerHTML = bi('② 点「开始哼鸣」，用 <b>m</b> 哼出「' + esc(w.text) + '」的声调旋律（只哼旋律，不出字），哼完再点一次停止。',
      '② Premi «Canticchia» e produci la melodia del tono con <b>m</b>; premi di nuovo per fermare.');
  } else {
    $('humHint').innerHTML = bi('哼鸣已录好，可以回听。满意就点下面的「哼鸣完成，去朗读」；不满意可以重哼一次。',
      'Humming registrato. Riascolta, poi vai alla lettura.');
  }
}

/* ③-3 朗读页 */
function renderRead() {
  const w = S.words[S.wi];
  $('readStep').textContent = '第 ' + (S.cycle + 1) + ' / ' + S.config.cycles + ' 循环';
  $('btnRead').disabled = S.readTakes >= 3;
  $('btnRead').textContent = S.readTakes >= 3
    ? '已达 3 次上限 / Limite raggiunto'
    : (S.readTakes ? '再读一次 / Rileggi' : '开始朗读 / Leggi');
  $('btnCycNext').disabled = S.readTakes < 1;
  if (S.readTakes >= 3) {
    $('readHint').innerHTML = bi('已经录了 3 次（上限）。可以回听，然后点下面的按钮继续。',
      'Hai raggiunto 3 registrazioni. Riascolta e poi continua.');
  } else {
    $('readHint').innerHTML = bi('③ 点「开始朗读」把「' + esc(w.text) + '」读出来，最多 3 次，每次都能回听。录好后点最下面的按钮继续。',
      '③ Premi «Leggi» e pronuncia la parola (max 3 volte). Poi premi il pulsante in basso per continuare.');
  }
}

async function onFamiliarPlay() {
  if (S.busy || !S.inFamiliar) return;
  S.busy = true;
  $('btnPlay').disabled = true;
  try {
    await playOnce(S.words[S.wi]);
    S.demoCount++;
    log('familiar_play', { '步骤': '熟悉', '词语': S.words[S.wi].text, '次数': S.demoCount });
    if (S.demoCount >= (S.config.demoPlays || 0)) {
      /* 听满次数：进入这个词语的哼鸣页 */
      S.inFamiliar = false;
      S.phase = 'listen';
      S.readTakes = 0;
      S.humDone = false;
      log('familiar_done', { '步骤': '熟悉', '词语': S.words[S.wi].text });
      goPhase();
      toast('听完了，现在去哼鸣 / Ora canticchia');
    } else {
      renderFamiliar();
    }
  } catch (e) {
    log('familiar_error', { '说明': String((e && e.message) || e) });
    showErr('播放出现问题，但流程可以继续。如果一直没声音，请检查耳机/音量后继续点播放。');
  } finally {
    S.busy = false;
    if (S.inFamiliar) $('btnPlay').disabled = false;
  }
}

/* ================= ③-b 哼鸣页 ================= */
async function onHumListen() {
  if (S.inFamiliar || S.phase !== 'listen') return;
  $('btnHumListen').disabled = true;
  await playOnce(S.words[S.wi]);
  log('listen_once', { '步骤': '哼鸣', '词语': S.words[S.wi].text, '循环': S.cycle + 1 });
  S.phase = 'hum';
  renderHum();
}

async function onHum() {
  if (S.phase === 'listen') return;     /* 还没听示范音 */
  if (S.recOn) { stopHumTake(); return; }
  await startHumTake();
}

async function startHumTake() {
  const st = await ensureAudioStream();
  if (!st) {
    showErr('麦克风暂时不可用，无法录音。可以点下面的「跳过哼鸣」继续，并请告诉老师。');
    return;
  }
  try { beginTake(st, $('humAudio'), $('humTakeBox')); }
  catch (e) { showErr('麦克风不可用，无法录音（' + String((e && e.message) || e) + '）。请检查麦克风后刷新页面。'); return; }
  S.recStopCb = stopHumTake;           /* 录音器自行停止时，用它收尾 */
  $('humTakeBox').classList.add('hidden');
  $('btnHumNext').disabled = true;
  $('btnHum').textContent = '停止哼鸣 / Ferma';
  $('btnHum').classList.add('rec-on');
  log('hum_start', { '步骤': '哼鸣', '词语': S.words[S.wi].text, '循环': S.cycle + 1 });
}

function stopHumTake() {
  endTake();
  S.recStopCb = null;
  S.humDone = true;
  $('btnHum').textContent = '再哼一次 / Ripeti';
  $('btnHum').classList.remove('rec-on');
  $('humMeta').textContent = '本次哼鸣 / Questa registrazione';
  log('hum_done', { '步骤': '哼鸣', '词语': S.words[S.wi].text, '循环': S.cycle + 1 });
  renderHum();
}

function onHumNext() {
  if (!S.humDone) return;
  S.phase = 'read';
  S.readTakes = 0;
  log('hum_next', { '步骤': '朗读', '词语': S.words[S.wi].text, '循环': S.cycle + 1, '说明': '哼鸣完成，进入朗读页' });
  goPhase();
}

/* ================= ③-c 朗读页 ================= */
async function onRead() {
  if (S.phase !== 'read') return;
  if (S.recOn) { stopReadTake(); return; }
  if (S.readTakes >= 3) { toast('朗读最多录 3 次 / Massimo 3 volte'); return; }
  await startReadTake();
}

async function startReadTake() {
  const st = await ensureAudioStream();
  if (!st) {
    showErr('麦克风暂时不可用，无法录音。可以点下面的「跳过本循环」继续，并请告诉老师。');
    return;
  }
  try { beginTake(st, $('readAudio'), $('readTakeBox')); }
  catch (e) { showErr('麦克风不可用，无法录音（' + String((e && e.message) || e) + '）。请检查麦克风后刷新页面。'); return; }
  S.recStopCb = stopReadTake;
  $('btnRead').textContent = '停止朗读 / Ferma';
  $('btnRead').classList.add('rec-on');
  log('read_start', { '步骤': '朗读', '词语': S.words[S.wi].text, '循环': S.cycle + 1, '次数': S.readTakes + 1 });
}

function stopReadTake() {
  endTake();
  S.recStopCb = null;
  $('btnRead').classList.remove('rec-on');
  S.readTakes++;
  log('read_done', { '步骤': '朗读', '词语': S.words[S.wi].text, '循环': S.cycle + 1, '次数': S.readTakes });
  $('readMeta').textContent = '已录 ' + S.readTakes + ' / 3 次 · Registrazioni ' + S.readTakes + ' / 3';
  renderRead();
}

function onCycleNext() {
  log('cycle_done', { '步骤': '哼鸣朗读', '词语': S.words[S.wi].text, '循环': S.cycle + 1 });
  S.cycle++;
  if (S.cycle >= S.config.cycles) {
    S.wi++;
    if (S.wi >= S.words.length) { toPost(); return; }
    renderWord();
    return;
  }
  /* 下一循环：回到哼鸣页，重新听一遍再哼 */
  S.phase = 'listen';
  S.readTakes = 0;
  S.humDone = false;
  clearTake($('readAudio'), $('readTakeBox'));
  clearTake($('humAudio'), $('humTakeBox'));
  $('readMeta').textContent = '';
  $('humMeta').textContent = '';
  $('btnHum').textContent = '② 开始哼鸣 / Canticchia';
  $('btnHum').classList.remove('rec-on');
  goPhase();
}

/* 兜底出口用“点两次确认”，避免某些浏览器/平板屏蔽系统对话框导致按钮点不动 */
function bindSkip(btn, onSkip) {
  if (!btn) return;
  const idle = btn.textContent;
  let armed = false;
  btn.onclick = () => {
    if (S.recOn) { endTake(); S.recOn = false; S.recStopCb = null; }
    if (!armed) {
      armed = true;
      btn.textContent = '再点一次确认跳过 / Conferma il salto';
      clearTimeout(btn.t);
      btn.t = setTimeout(() => { armed = false; btn.textContent = idle; }, 5000);
      return;
    }
    armed = false;
    btn.textContent = idle;
    onSkip();
  };
}

/* ================= ⑤ 后测 ================= */
async function toPost() {
  S.step = 3; renderProgress();
  await stopHumSession();
  const f = H.fileName(S.name, S.group, S.setIndex, 'post');
  $('postFile').textContent = f;
  $('postFileIt').textContent = f;
  $('btnCopyPost').onclick = () => copyText(f);
  renderWordList($('postList'), S.postWords);
  showScreen('screen-post');
  stampStep(4);
  log('step_post_enter', { '顺序': S.postWords.map((w) => w.id).join(',') });
}

/* ================= 完成 ================= */
function toDone() {
  S.step = STEPS.length - 1;
  const fPre = H.fileName(S.name, S.group, S.setIndex, 'pre');
  const fPost = H.fileName(S.name, S.group, S.setIndex, 'post');
  const fHum = H.fileName(S.name, S.group, S.setIndex, 'humming');
  const fVid = H.fileName(S.name, S.group, S.setIndex, 'video');
  $('fileList').innerHTML = [
    ['手机录音（前测）', fPre + '（手机录音机里，需要你重命名）'],
    ['手机录音（后测）', fPost + '（手机录音机里，需要你重命名）'],
    ['哼鸣音频（系统）', fHum + '（点下面的按钮下载）'],
    ['录像（系统）', fVid + '（点下面的按钮下载）']
  ].map((r) => '<div class="fl-row"><span class="fl-k">' + esc(r[0]) + '</span><span class="fl-v">' + esc(r[1]) + '</span></div>').join('');

  $('btnDownloadAudio').onclick = () => downloadBlob(S.humBlob, fHum + '.webm');
  $('btnDownloadVideo').onclick = () => downloadBlob(new Blob(S.videoChunks, { type: 'video/webm' }), fVid + '.webm');

  /* 收件邮箱：内置默认地址（xiangling.jiang01@unipa.it），教师端可覆盖 */
  const mail = String(S.config.email || H.DEFAULT_EMAIL || '').trim();
  $('mailAddr').textContent = mail || '（邮箱未设置，请线下联系）/ (email non impostata)';
  $('mailLink').href = mail ? 'mailto:' + encodeURIComponent(mail) + '?subject=' + encodeURIComponent('汉语哼鸣练习录音 ' + S.name + ' ' + setLabel()) : '#';
  $('btnCopyMail').onclick = () => copyText(mail);

  $('btnCheckin').onclick = () => {
    if (S.checkinAt) return;
    S.checkinAt = new Date().toISOString();
    S.endedAt = S.checkinAt;
    log('checkin', { '说明': '学生点击完成打卡' });
    pushSession();
    $('btnCheckin').disabled = true;
    $('btnCheckin').textContent = '已打卡 / Confermato';
    toast('已打卡 / Confermato');
    stopVideo();
    $('doneId').textContent = '会话 ID / ID sessione: ' + S.sessionId;
  };

  renderProgress();
  showScreen('screen-done');
  log('step_done');
}

function stopVideo() {
  if (S.videoRec && S.videoRec.state !== 'inactive') {
    try { S.videoRec.stop(); } catch (e) {}
  }
}

function downloadBlob(blob, filename) {
  if (!blob || !blob.size) { toast('没有可下载的文件 / Nessun file'); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  toast('已开始下载 / Download avviato');
}

async function copyText(t) {
  if (!t) { toast('没有内容可复制 / Niente da copiare'); return; }
  try { await navigator.clipboard.writeText(t); toast('已复制 / Copiato'); }
  catch (e) { toast('复制失败，请手动选择 / Copia manualmente'); }
}

/* ================= 启动 ================= */
async function boot() {
  renderProgress();
  initMonitoring();
  if ($('buildTag')) $('buildTag').textContent = BUILD;
  /* 任何未捕获的错误都显示出来，不再静默“卡住” */
  window.addEventListener('error', (ev) => {
    if (ev && ev.message) showErr('脚本出错：' + ev.message + '（' + String(ev.filename || '').split('/').pop() + ':' + (ev.lineno || 0) + '）。请截图发给老师。');
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const r = ev && ev.reason;
    showErr('脚本出错：' + ((r && r.message) || r || '未知') + '。请截图发给老师。');
  });

  const q = new URLSearchParams(location.search);
  /* 链接里的 api 参数 > 内置地址 > 浏览器旧缓存（旧部署地址不能盖掉新地址） */
  const api = q.get('api') || H.DEFAULT_API || localStorage.getItem(GAS_KEY) || '';
  if (api) { S.gasUrl = api; try { localStorage.setItem(GAS_KEY, api); } catch (e) {} }

  const setParam = String(q.get('set') || q.get('order') || '1').toLowerCase();
  let idx;
  if (setParam === 'test') idx = H.TEST_INDEX;
  else {
    const n = Number(setParam);
    idx = (isFinite(n) && Math.floor(n) === n && n >= 1 && n <= 6) ? n - 1 : -1;
  }
  if (idx < 0) {
    /* 套号写错（如 ?order=99）不能默默落到某一套，否则数据会被记错套 */
    block('链接里的套号无效（' + setParam + '）。请使用老师给你的原始链接，或联系老师重新获取。',
      'Numero di set non valido (' + setParam + '). Usa il link originale del docente.');
    return;
  }
  S.setIndex = idx;

  $('startDate').value = new Date().toISOString().slice(0, 10);

  let cfg = H.defaultConfig();
  if (S.gasUrl) {
    try {
      const r = await gasJsonp({ action: 'getConfig' });
      if (r && r.config) { cfg = H.normalizeConfig(r.config); $('connBadge').className = 'conn-badge ok'; $('connBadge').textContent = '已连接 / Connesso'; }
      else { $('connBadge').className = 'conn-badge warn'; $('connBadge').textContent = '未连接 / Non connesso'; }
    } catch (e) {
      $('connBadge').className = 'conn-badge warn';
      $('connBadge').textContent = '未连接 / Non connesso';
    }
  } else {
    $('connBadge').className = 'conn-badge warn';
    $('connBadge').textContent = '本地模式 / Locale';
  }
  S.config = cfg;
  /* 本套用哪一个示范声：奇数套女声、偶数套男声、测试套专用音频 */
  S.voice = H.voiceOf(cfg, S.setIndex);
  S.words = H.setWords(cfg, S.setIndex, 'train')
    .map((w) => Object.assign({}, w, { audio: H.resolveAudio(w, S.voice) }));
  S.preWords = H.setWords(cfg, S.setIndex, 'pre');
  S.postWords = H.setWords(cfg, S.setIndex, 'post');

  const vb = H.validateBlock(cfg, S.setIndex);
  if (!vb.ok) {
    const names = vb.bad.map((x) => H.PHASE_LABEL[x.phase] + '：' + x.v.msg).join('；');
    block('第 ' + H.setLabel(cfg, S.setIndex) + ' 套顺序不可用（' + names + '），请联系老师。',
      'Ordine del set ' + H.setLabel(cfg, S.setIndex) + ' non disponibile. Contatta il docente.');
    return;
  }

  $('btnStart').onclick = onStart;
  $('btnPreDone').onclick = () => { log('pre_done'); toTrain(); };
  $('btnPlay').onclick = onFamiliarPlay;
  $('btnHumListen').onclick = onHumListen;
  $('btnHum').onclick = onHum;
  $('btnHumNext').onclick = onHumNext;
  $('btnRead').onclick = onRead;
  $('btnCycNext').onclick = onCycleNext;
  /* 兜底出口：万一设备/浏览器不听话，学生永远有路可走；跳过会在日志里留痕 */
  bindSkip($('btnSkipHum'), () => {
    S.humDone = false;
    log('hum_skip', { '步骤': '哼鸣', '词语': S.words[S.wi].text, '循环': S.cycle + 1, '说明': '学生手动跳过哼鸣' });
    S.phase = 'read';
    S.readTakes = 0;
    goPhase();
  });
  bindSkip($('btnSkipRead'), () => {
    log('cycle_skip', { '步骤': '哼鸣朗读', '词语': S.words[S.wi].text, '循环': S.cycle + 1, '说明': '学生手动跳过' });
    onCycleNext();
  });
  $('btnPostDone').onclick = () => { log('post_done'); toDone(); };
  /* 重新加载时带上时间戳，绕过浏览器/Pages 的缓存，确保拿到最新文件 */
  $('btnReload').onclick = () => {
    try {
      const u = new URL(location.href);
      u.searchParams.set('t', Date.now().toString(36));
      location.replace(u.toString());
    } catch (e) { location.reload(); }
  };

  renderProgress();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

})();
