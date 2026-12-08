/* 汉语哼鸣语音练习 — 学生端主逻辑 */
(function () {
'use strict';

const H = window.HumConfig;
const GAS_KEY = 'humming_gas_url';

const S = {
  gasUrl: '', config: null, setIndex: 0,
  words: [],        /* 训练顺序（第 3-4 步用） */
  preWords: [],     /* 前测顺序 */
  postWords: [],    /* 后测顺序 */
  name: '', group: '', date: '', sessionId: '',
  step: 0, wi: 0, cycle: 0, demoCount: 0,
  inFamiliar: true,          /* true=本词还在「听 N 次」阶段；false=已进入听—哼—读循环 */
  phase: 'listen', readTakes: 0,
  stream: null, videoRec: null, videoChunks: [],
  humRec: null, humChunks: [], humBlob: null,
  takeRec: null, takeChunks: [], takeUrl: '',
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

/* 单次录音（用于回听） */
function beginTake() {
  const am = pickAudioMime();
  S.takeChunks = [];
  S.takeRec = new MediaRecorder(audioOnlyStream(), am ? { mimeType: am, audioBitsPerSecond: 128000 } : undefined);
  S.takeRec.ondataavailable = (e) => { if (e.data && e.data.size) S.takeChunks.push(e.data); };
  S.takeRec.onstop = () => {
    const blob = new Blob(S.takeChunks, { type: 'audio/webm' });
    if (S.takeUrl) URL.revokeObjectURL(S.takeUrl);
    S.takeUrl = URL.createObjectURL(blob);
    $('takeAudio').src = S.takeUrl;
    $('takeBox').classList.remove('hidden');
  };
  S.takeRec.start();
}
function isTaking() { return !!(S.takeRec && S.takeRec.state === 'recording'); }
function endTake() { if (isTaking()) S.takeRec.stop(); }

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

/* ================= ③ 训练：逐词「先听 N 次 → 紧接着听-哼-读 × 循环数」 ================= */
function toTrain() {
  S.step = 2; renderProgress();
  startHumSession();
  S.wi = 0;
  renderWord();
  showScreen('screen-train');
  stampStep(2);
  log('step_train_enter', { '顺序': S.words.map((w) => w.id).join(',') });
}

/* 载入第 S.wi 个词，回到本词的「熟悉」阶段 */
function renderWord() {
  const w = S.words[S.wi];
  const plays = S.config.demoPlays || 0;
  S.cycle = 0;
  S.demoCount = 0;
  S.readTakes = 0;
  S.phase = 'listen';
  S.inFamiliar = plays > 0;

  $('trPos').textContent = (S.wi + 1) + ' / ' + S.words.length;
  $('trSet').textContent = setLabel();
  $('trZw').textContent = w.text;
  $('trPy').textContent = w.pinyin;
  $('trIt').textContent = w.it;

  $('takeBox').classList.add('hidden');
  $('takeAudio').removeAttribute('src');
  $('btnHum').textContent = '哼鸣 / Humming';
  $('btnHum').classList.remove('rec-on');
  $('btnRead').textContent = '朗读 / Lettura';
  $('btnRead').classList.remove('rec-on');
  $('famNeed').textContent = plays;

  renderTrainPhase();
}

/* 按 S.inFamiliar / S.phase 刷新界面（唯一的状态出口） */
function renderTrainPhase() {
  const familiar = S.inFamiliar;
  const w = S.words[S.wi];
  $('familiarBox').classList.toggle('hidden', !familiar);
  $('cycleBox').classList.toggle('hidden', familiar);

  if (familiar) {
    $('famCount').textContent = S.demoCount;
    $('btnPlay').disabled = false;
    $('trStep').textContent = '熟悉 ' + S.demoCount + ' / ' + S.config.demoPlays;
    $('famHint').innerHTML = bi(
      '本词第一阶段：请点播放 <b>' + S.config.demoPlays + ' 次</b>，听这个词的示范读音，感受声调的旋律和高低。' +
      '听完 ' + S.config.demoPlays + ' 次后会立刻进入这个词的「听—哼—读」，不用换页。',
      'Prima fase: premi play <b>' + S.config.demoPlays + ' volte</b> e ascolta il modello di questa parola. ' +
      'Subito dopo si passa all\'esercizio «ascolto–humming–lettura» sulla stessa parola.'
    );
    return;
  }

  $('trStep').textContent = '第 ' + (S.cycle + 1) + ' / ' + S.config.cycles + ' 循环';
  $('btnListen').disabled = S.phase !== 'listen';
  $('btnHum').disabled = S.phase !== 'hum';
  $('btnRead').disabled = !(S.phase === 'read' && S.readTakes < 3);
  $('btnCycNext').disabled = !(S.phase === 'read' && S.readTakes > 0);

  const head = '第 ' + (S.cycle + 1) + ' / ' + S.config.cycles + ' 循环 · ';
  if (S.phase === 'listen') {
    $('cycHint').innerHTML = bi(head + '① 点「听示范音」，把「' + w.text + '」再听一遍。',
      'Ciclo ' + (S.cycle + 1) + ' / ' + S.config.cycles + ' · ① Premi «Ascolta» per riascoltare la parola.');
  } else if (S.phase === 'hum') {
    $('cycHint').innerHTML = bi('② 点「哼鸣」开始，用 "m" 哼出这个词的声调旋律；哼完再点一次停止。',
      '② Premi «Humming», canticchia la melodia del tono con "m"; premi di nuovo per fermare.');
  } else {
    $('cycHint').innerHTML = bi('③ 点「朗读」读出词语（最多 3 次，可回听）；录好后点最下面的按钮进入下一循环。',
      '③ Premi «Lettura» (max 3 volte, puoi riascoltare); poi premi il pulsante in basso per il ciclo successivo.');
  }
}

async function onFamiliarPlay() {
  if (S.busy || !S.inFamiliar) return;
  S.busy = true;
  $('btnPlay').disabled = true;
  await playWord(S.words[S.wi]);
  S.demoCount++;
  log('familiar_play', { '步骤': '熟悉', '词语': S.words[S.wi].text, '次数': S.demoCount });
  if (S.demoCount >= (S.config.demoPlays || 0)) {
    /* 听满次数：紧接着进入这个词语的听—哼—读 */
    S.inFamiliar = false;
    S.phase = 'listen'; S.readTakes = 0;
    log('familiar_done', { '步骤': '熟悉', '词语': S.words[S.wi].text });
    renderTrainPhase();
    toast('听完了，现在做这个词的「听—哼—读」/ Ora ascolto–humming–lettura');
  } else {
    renderTrainPhase();
  }
  S.busy = false;
}

/* ================= ③-b 循环内的三个动作 ================= */
async function onListen() {
  if (S.phase !== 'listen') return;
  $('btnListen').disabled = true;
  await playWord(S.words[S.wi]);
  log('listen_once', { '步骤': '哼鸣朗读', '词语': S.words[S.wi].text, '循环': S.cycle + 1 });
  S.phase = 'hum';
  renderTrainPhase();
}

function onHum() {
  if (S.phase !== 'hum') return;
  if (!isTaking()) {
    beginTake();
    $('btnHum').textContent = '停止哼鸣 / Ferma';
    $('btnHum').classList.add('rec-on');
    log('hum_start', { '步骤': '哼鸣', '词语': S.words[S.wi].text, '循环': S.cycle + 1 });
  } else {
    endTake();
    $('btnHum').textContent = '哼鸣 / Humming';
    $('btnHum').classList.remove('rec-on');
    S.phase = 'read';
    S.readTakes = 0;
    log('hum_done', { '步骤': '哼鸣', '词语': S.words[S.wi].text, '循环': S.cycle + 1 });
    renderTrainPhase();
  }
}

function onRead() {
  if (S.phase !== 'read') return;
  if (S.readTakes >= 3) { toast('朗读最多录 3 次 / Massimo 3 volte'); return; }
  if (!isTaking()) {
    beginTake();
    $('btnRead').textContent = '停止朗读 / Ferma';
    $('btnRead').classList.add('rec-on');
    log('read_start', { '步骤': '朗读', '词语': S.words[S.wi].text, '循环': S.cycle + 1, '次数': S.readTakes + 1 });
  } else {
    endTake();
    $('btnRead').textContent = '朗读 / Lettura';
    $('btnRead').classList.remove('rec-on');
    S.readTakes++;
    log('read_done', { '步骤': '朗读', '词语': S.words[S.wi].text, '循环': S.cycle + 1, '次数': S.readTakes });
    $('takeMeta').textContent = '已录 ' + S.readTakes + ' / 3 次，可以回听，也可以再录一次。 / ' + S.readTakes + ' di 3.';
    renderTrainPhase();
  }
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
  S.phase = 'listen'; S.readTakes = 0;
  $('takeBox').classList.add('hidden');
  $('takeAudio').removeAttribute('src');
  $('btnHum').textContent = '哼鸣 / Humming';
  $('btnHum').classList.remove('rec-on');
  $('btnRead').textContent = '朗读 / Lettura';
  $('btnRead').classList.remove('rec-on');
  renderTrainPhase();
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

  const mail = (S.config.email || '').trim();
  $('mailAddr').textContent = mail || '（老师还没填邮箱，请线下联系）/ (email non impostata)';
  $('mailLink').href = mail ? 'mailto:' + encodeURIComponent(mail) + '?subject=' + encodeURIComponent('汉语哼鸣练习录音 ' + S.name) : '#';
  $('btnCopyMail').onclick = () => copyText(mail);

  $('btnCheckin').onclick = () => {
    if (S.checkinAt) return;
    S.checkinAt = new Date().toISOString();
    S.endedAt = S.checkinAt;
    log('checkin', { '说明': '学生点击完成打卡' });
    pushSession();
    $('mailBox').classList.remove('hidden');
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
  $('btnListen').onclick = onListen;
  $('btnHum').onclick = onHum;
  $('btnRead').onclick = onRead;
  $('btnCycNext').onclick = onCycleNext;
  $('btnPostDone').onclick = () => { log('post_done'); toDone(); };
  $('btnReload').onclick = () => location.reload();

  renderProgress();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

})();
