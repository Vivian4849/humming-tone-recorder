/* 汉语哼鸣语音练习 — 学生端主逻辑 */
(function () {
'use strict';

const H = window.HumConfig;
const GAS_KEY = 'humming_gas_url';

const S = {
  step: 0,
  gasUrl: '', config: null, setIndex: 0, words: [],
  sessionId: '', name: '', date: '', group: '', loginTime: '',
  session: null, logs: [],
  videoStream: null, videoRecorder: null, videoChunks: [], videoBlob: null, videoMime: '',
  micTrack: null, audioCtx: null, unlocked: false,
  audioCache: new Map(),
  hiddenStart: null, blurStart: null,
  testIndex: 0, demoIndex: 0, demoPlays: 0,
  c4Word: 0, c4Cycle: 1, c4Phase: 'listen',
  postIndex: 0,
  currentRecorder: null, busy: false
};

const $ = (id) => document.getElementById(id);
const nowISO = () => new Date().toISOString();
const stamp = () => {
  const d = new Date(); const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
};
const safe = (s) => String(s == null ? '' : s).replace(/[\\/:*?"<>|\r\n]/g, '_').trim();
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(msg, ms) {
  const el = $('toast'); el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add('hidden'), ms || 3200);
}
function bi(zh, it) { return '<span class="zh">' + zh + '</span><span class="it">' + it + '</span>'; }

/* ---------- 通信 ---------- */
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
    window[cb] = (data) => { cleanup(); resolve(data); };
    sc.onerror = () => { cleanup(); reject(new Error('network')); };
    sc.src = S.gasUrl + '?' + q.toString();
    document.head.appendChild(sc);
  });
}
function setConn(state, text) {
  const el = $('connBadge'); el.className = 'conn-badge' + (state ? ' ' + state : ''); el.innerHTML = text;
}

/* ---------- 日志 ---------- */
function newSession() {
  S.sessionId = 'S' + Date.now() + '_' + Math.floor(Math.random() * 1000);
  S.loginTime = nowISO();
  S.session = {
    sessionId: S.sessionId, name: '', date: '', group: '', set: String(S.setIndex + 1),
    loginTime: S.loginTime, step1: '', step2: '', step3: '', step4: '', step5: '',
    checkin: '', endTime: '', totalMs: 0, hiddenCount: 0, hiddenMs: 0
  };
  S.logs = [];
}
function logEvent(event, detail) {
  detail = detail || {};
  const rec = {
    ts: nowISO(), session: S.sessionId, name: S.name, date: S.date, group: S.group,
    event: event, step: String(S.step), set: String(S.setIndex + 1),
    word: String(detail.word || ''), cycle: String(detail.cycle || ''),
    attempt: String(detail.attempt || ''), detail: String(detail.detail || ''),
    visible: document.visibilityState === 'visible' ? '1' : '0',
    elapsedMs: S.loginTime ? (Date.now() - new Date(S.loginTime).getTime()) : 0
  };
  S.logs.push(rec);
  try { localStorage.setItem('humming_logs_backup', JSON.stringify(S.logs.slice(-500))); } catch (e) {}
  gasPost('log', { record: rec });
}
function flushSession() {
  if (!S.session) return;
  S.session.name = S.name; S.session.date = S.date; S.session.group = S.group;
  if (S.loginTime) S.session.totalMs = Date.now() - new Date(S.loginTime).getTime();
  gasPost('session', { row: S.session });
}
function markStep(n) {
  S.step = n;
  const key = 'step' + n;
  if (S.session && !S.session[key]) S.session[key] = nowISO();
  logEvent('step_' + n + '_start');
  flushSession();
  renderProgress();
}

/* ---------- 进度 ---------- */
const STEP_LABELS = [
  ['准备', 'Preparazione'], ['个人信息', 'Dati'], ['前测', 'Pre-test'],
  ['听示范音', 'Modello'], ['听-哼-读', 'Ciclo'], ['后测', 'Post-test'], ['完成', 'Fine']
];
function renderProgress() {
  $('progress').innerHTML = '<i style="width:' + Math.round(S.step / 6 * 100) + '%"></i>';
  $('progressLabels').innerHTML = STEP_LABELS.map((l, i) =>
    '<span class="' + (i === S.step ? 'on' : '') + '">' + l[0] + '<br>' + l[1] + '</span>').join('');
}
function showScreen(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  $(id).classList.add('active');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- 预加载 ---------- */
function preloadAssets() {
  const items = [], seen = {};
  S.words.forEach((w) => {
    [['audio', w.audio], ['image', w.image]].forEach(([kind, url]) => {
      if (url && !seen[url]) { seen[url] = 1; items.push({ kind: kind, url: url }); }
    });
  });
  if (!items.length) return Promise.resolve();
  let done = 0; const total = items.length;
  const update = () => { $('preloadStatus').innerHTML = bi('正在准备示范音与图片… ' + done + '/' + total, 'Preparazione audio e immagini… ' + done + '/' + total); };
  update();
  return Promise.all(items.map((it) => new Promise((res) => {
    let settled = false;
    const finish = () => { if (!settled) { settled = true; done++; update(); res(); } };
    const t = setTimeout(finish, 9000);
    if (it.kind === 'audio') {
      const a = new Audio(); a.preload = 'auto';
      a.addEventListener('canplaythrough', () => { clearTimeout(t); finish(); }, { once: true });
      a.addEventListener('loadeddata', () => { clearTimeout(t); finish(); }, { once: true });
      a.addEventListener('error', () => { clearTimeout(t); finish(); }, { once: true });
      a.src = it.url; a.load(); S.audioCache.set(it.url, a);
    } else {
      const im = new Image(); im.onload = im.onerror = () => { clearTimeout(t); finish(); }; im.src = it.url;
    }
  })));
}

/* ---------- 媒体 ---------- */
function pickMime(list) {
  if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
  for (const m of list) if (MediaRecorder.isTypeSupported(m)) return m;
  return '';
}
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = reject; r.readAsDataURL(blob);
  });
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1500);
}
function extFor(mime) { if (/mp4/.test(mime)) return 'm4a'; if (/ogg/.test(mime)) return 'ogg'; return 'webm'; }

async function startVideo() {
  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: { echoCancellation: true, noiseSuppression: true }
    });
  } catch (e) {
    logEvent('camera_denied', { detail: String(e && e.name || e) });
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e2) { logEvent('mic_denied', { detail: String(e2 && e2.name || e2) }); toast('无法使用摄像头和麦克风，练习仍可进行但无法录像。 / Fotocamera e microfono non disponibili.'); return false; }
  }
  S.videoStream = stream;
  S.micTrack = stream.getAudioTracks()[0] || null;
  if (stream.getVideoTracks().length && window.MediaRecorder) {
    const mime = pickMime(['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4']);
    try {
      S.videoMime = mime;
      S.videoRecorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 350000, audioBitsPerSecond: 48000 } : undefined);
      S.videoRecorder.ondataavailable = (e) => { if (e.data && e.data.size) S.videoChunks.push(e.data); };
      S.videoRecorder.start(1000);
      $('recBadge').classList.remove('hidden');
      logEvent('video_recording_start', { detail: mime || 'default' });
    } catch (e) { logEvent('video_recorder_error', { detail: String(e) }); }
  }
  return true;
}
function stopVideo() {
  return new Promise((resolve) => {
    if (!S.videoRecorder || S.videoRecorder.state === 'inactive') {
      if (S.videoStream) S.videoStream.getTracks().forEach((t) => t.stop());
      return resolve();
    }
    S.videoRecorder.onstop = () => {
      S.videoBlob = new Blob(S.videoChunks, { type: S.videoMime || 'video/webm' });
      if (S.videoStream) S.videoStream.getTracks().forEach((t) => t.stop());
      $('recBadge').classList.add('hidden');
      logEvent('video_recording_stop', { detail: String(S.videoBlob.size) });
      resolve();
    };
    S.videoRecorder.stop();
  });
}
function ensureAudioContext() {
  if (!S.audioCtx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) S.audioCtx = new AC(); }
  if (S.audioCtx && S.audioCtx.state === 'suspended') S.audioCtx.resume();
  S.unlocked = true;
  logEvent('audio_unlocked');
}
function playAudio(url, onEnded) {
  if (!url) { if (onEnded) setTimeout(onEnded, 900); return; }
  let a = S.audioCache.get(url);
  if (!a) { a = new Audio(url); a.preload = 'auto'; S.audioCache.set(url, a); }
  try { a.pause(); a.currentTime = 0; } catch (e) {}
  if (onEnded) { a.onended = null; a.addEventListener('ended', onEnded, { once: true }); }
  const p = a.play();
  if (p && p.catch) p.catch(() => toast('音频未能自动播放，请再点一次播放。 / Impossibile riprodurre: clicca di nuovo.'));
}

/* ---------- 录音控件 ---------- */
function makeRecorder(host, opt) {
  if (!host) return null;
  const rule = opt.ruleText || '';
  let blob = null, mimeType = '', recording = false, attempts = 0, submitted = false, levelRaf = 0;
  host.innerHTML =
    '<div class="rec-name"><label>' + bi('录音名称（可修改）', 'Nome della registrazione (modificabile)') + '</label>' +
    '<input type="text" class="rname" value="' + esc(opt.initialName || '') + '">' +
    (rule ? '<div class="tiny">' + bi('命名规则：' + rule, 'Regola: ' + rule) + '</div>' : '') + '</div>' +
    '<div class="level"><i></i></div>' +
    '<div class="rec-status">' + bi('点击"开始录音"后对着麦克风说话。', 'Clicca "Registra" e parla al microfono.') + '</div>' +
    '<audio class="audio-preview hidden" controls></audio>' +
    '<div class="row-btns" style="margin-top:10px">' +
    '<button class="btn primary" data-act="rec">' + bi('开始录音', 'Inizia registrazione') + '</button>' +
    '<button class="btn danger hidden" data-act="stop">' + bi('停止录音', 'Ferma registrazione') + '</button>' +
    '<button class="btn hidden" data-act="retry">' + bi('重新录制', 'Registra di nuovo') + '</button>' +
    '<button class="btn success hidden" data-act="submit">' + esc(opt.submitLabel || '提交 / Invia') + '</button>' +
    '</div><div class="attempts"></div>';

  const status = host.querySelector('.rec-status');
  const nameInput = host.querySelector('.rname');
  const preview = host.querySelector('audio');
  const bRec = host.querySelector('[data-act=rec]');
  const bStop = host.querySelector('[data-act=stop]');
  const bRetry = host.querySelector('[data-act=retry]');
  const bSubmit = host.querySelector('[data-act=submit]');
  const levelBar = host.querySelector('.level>i');
  const attemptsEl = host.querySelector('.attempts');

  function setStatus(zh, it, isRec) { status.innerHTML = bi(zh, it); status.className = 'rec-status' + (isRec ? ' recording' : ''); }
  function updateAttempts() {
    const max = opt.maxAttempts || 1;
    attemptsEl.innerHTML = max > 1
      ? bi('已提交 ' + attempts + ' / ' + max + ' 次', 'Invii effettuati: ' + attempts + ' / ' + max)
      : (submitted ? bi('已提交，不能修改。', 'Inviato: non modificabile.') : '');
  }
  function stopLevel() { if (levelRaf) cancelAnimationFrame(levelRaf); levelRaf = 0; levelBar.style.width = '0'; }
  function startLevel() {
    if (!S.audioCtx || !S.micTrack || !S.audioCtx.createMediaStreamSource) return;
    try {
      const src = S.audioCtx.createMediaStreamSource(new MediaStream([S.micTrack]));
      const an = S.audioCtx.createAnalyser(); an.fftSize = 256; src.connect(an);
      const data = new Uint8Array(an.frequencyBinCount);
      const tick = () => {
        an.getByteTimeDomainData(data);
        let sum = 0; for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sum += v * v; }
        levelBar.style.width = Math.min(100, Math.sqrt(sum / data.length) * 260) + '%';
        levelRaf = requestAnimationFrame(tick);
      };
      tick();
    } catch (e) {}
  }

  bRec.onclick = async () => {
    if (!S.micTrack) {
      try { const st = await navigator.mediaDevices.getUserMedia({ audio: true }); S.micTrack = st.getAudioTracks()[0]; }
      catch (e) { toast('需要麦克风权限。 / È necessario il permesso del microfono.'); return; }
    }
    if (!window.MediaRecorder) { toast('浏览器不支持录音。 / Registrazione non supportata.'); return; }
    const mime = pickMime(['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']);
    mimeType = mime;
    try {
      blob = null;
      S.audioRec = new MediaRecorder(new MediaStream([S.micTrack]), mime ? { mimeType: mime, audioBitsPerSecond: 48000 } : undefined);
      const chunks = [];
      S.audioRec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      S.audioRec.onstop = () => {
        blob = new Blob(chunks, { type: mimeType || 'audio/webm' });
        preview.src = URL.createObjectURL(blob); preview.classList.remove('hidden');
        bRec.classList.remove('hidden'); bStop.classList.add('hidden'); bRetry.classList.remove('hidden');
        if (!submitted) bSubmit.classList.remove('hidden');
        setStatus('录音完成，可以回听后提交。', 'Registrazione completata: ascolta e invia.', false);
        stopLevel();
      };
      S.audioRec.start();
      recording = true;
      bRec.classList.add('hidden'); bStop.classList.remove('hidden');
      bRetry.classList.add('hidden'); bSubmit.classList.add('hidden');
      setStatus('正在录音……', 'Registrazione in corso…', true);
      startLevel();
      logEvent('audio_record_start', opt.logCtx || {});
    } catch (e) { toast('录音启动失败：' + e.message); }
  };
  bStop.onclick = () => {
    if (S.audioRec && recording) { recording = false; S.audioRec.stop(); logEvent('audio_record_stop', opt.logCtx || {}); }
  };
  bRetry.onclick = () => {
    blob = null; preview.classList.add('hidden'); if (preview.src) URL.revokeObjectURL(preview.src);
    bRetry.classList.add('hidden'); bSubmit.classList.add('hidden');
    setStatus('已清除，请重新录制。', 'Cancellato: registra di nuovo.', false);
  };
  bSubmit.onclick = async () => {
    if (!blob || S.busy) return;
    const max = opt.maxAttempts || 1;
    if (submitted && max === 1) return;
    if (attempts >= max) { toast('已达到提交次数上限。 / Limite di invii raggiunto.'); return; }
    S.busy = true; bSubmit.disabled = true;
    setStatus('正在保存录音……', 'Salvataggio della registrazione…', false);
    let fileName = safe(nameInput.value || opt.initialName || 'audio');
    if (!/\.(webm|m4a|ogg|mp3|wav)$/i.test(fileName)) fileName += '.' + extFor(blob.type || mimeType);
    try {
      const b64 = await blobToBase64(blob);
      if (S.gasUrl) {
        const r = await gasPost('upload', { name: fileName, folder: S.name || 'unknown', set: String(S.setIndex + 1), mime: blob.type || mimeType, data: b64 });
        if (!r.ok) throw new Error('network');
      } else {
        downloadBlob(blob, fileName);
      }
      attempts++;
      if (max === 1) submitted = true;
      updateAttempts();
      logEvent('audio_submitted', Object.assign({}, opt.logCtx || {}, { attempt: attempts, detail: fileName }));
      bSubmit.classList.add('hidden'); bRetry.classList.add('hidden');
      setStatus('提交成功。', 'Invio riuscito.', false);
      if (opt.onSubmit) opt.onSubmit(fileName, attempts);
    } catch (e) {
      setStatus('保存失败，请重试。', 'Salvataggio non riuscito, riprova.', false);
      bSubmit.disabled = false;
      toast('保存失败，请检查网络后重试。 / Salvataggio non riuscito: controlla la rete.');
    } finally { S.busy = false; }
  };
  updateAttempts();
  return {
    setName: (v) => { nameInput.value = v; },
    getName: () => nameInput.value,
    reset: () => { submitted = false; attempts = 0; blob = null; preview.classList.add('hidden'); bSubmit.classList.add('hidden'); bRetry.classList.add('hidden'); bRec.classList.remove('hidden'); updateAttempts(); }
  };
}

/* ---------- 命名 ---------- */
function buildName(ctx) {
  const rule = (S.config && S.config.rule) || H.DEFAULT_RULE;
  const map = {
    '编号': ctx.wordId || '', 'id': ctx.wordId || '',
    '姓名': safe(S.name), 'nome': safe(S.name),
    '日期': safe(S.date), 'data': safe(S.date),
    '组别': safe(S.group), 'gruppo': safe(S.group),
    '套号': S.setIndex + 1, 'set': S.setIndex + 1,
    '阶段': ctx.stage || '', 'fase': ctx.stage || '',
    '词语': safe(ctx.word || ''), 'parola': safe(ctx.word || ''),
    '词序': ctx.wordIndex || 1, 'nparola': ctx.wordIndex || 1,
    '循环': ctx.cycle || 1, 'ciclo': ctx.cycle || 1,
    '次数': ctx.attempt || 1, 'tentativo': ctx.attempt || 1,
    '时间': stamp(), 'ora': stamp()
  };
  return rule.replace(/\{([^}]+)\}/g, (m, k) => (map[k] !== undefined ? String(map[k]) : m));
}
function rulePreview(ctx) {
  return buildName(ctx).replace(/20\d{6}_\d{6}/g, '日期时间');
}

/* ---------- 词卡 ---------- */
function renderWord(host, word, meta) {
  if (!host) return;
  const img = word.image
    ? '<img class="word-img" src="' + esc(word.image) + '" alt="' + esc(word.text) + '">'
    : '<div class="word-img placeholder">' + esc(word.text || '图片 / Immagine') + '</div>';
  host.innerHTML = img + '<div class="word-text"><div class="zw">' + esc(word.text) + '</div>' +
    '<div class="iw">' + esc(word.pinyin || '') + (word.it ? ' · ' + esc(word.it) : '') + '</div>' +
    (meta ? '<div class="word-meta">' + esc(meta) + '</div>' : '') + '</div>';
}

/* ---------- 第一步 ---------- */
function initStep1() {
  $('fDate').value = new Date().toISOString().slice(0, 10);
  $('btnStep1').onclick = () => {
    const n = $('fName').value.trim(), d = $('fDate').value, g = $('fGroup').value.trim();
    if (!n || !d || !g) { $('step1Err').innerHTML = bi('请填写姓名、日期和组别。', 'Compila nome, data e gruppo.'); return; }
    $('step1Err').innerHTML = '';
    S.name = n; S.date = d; S.group = g;
    S.session.name = n; S.session.date = d; S.session.group = g;
    logEvent('login', { detail: n });
    flushSession();
    markStep(1);
    gotoStep2();
  };
}

/* ---------- 第二步 ---------- */
function gotoStep2() {
  markStep(2); showScreen('screen-step2'); S.testIndex = 0;
  const w0 = S.words[0];
  const pv = rulePreview({ stage: '前测', word: w0.text, wordId: w0.id, wordIndex: 1, attempt: 1 });
  $('step2Rule').innerHTML = bi('命名规则：' + pv, 'Regola: ' + pv);
  renderTestWord();
}
function renderTestWord() {
  const w = S.words[S.testIndex];
  renderWord($('step2Word'), w, bi('第 ' + (S.testIndex + 1) + ' / ' + S.words.length + ' 个词', 'Parola ' + (S.testIndex + 1) + ' / ' + S.words.length));
  const ctx = { stage: '前测', word: w.text, wordId: w.id, wordIndex: S.testIndex + 1, attempt: 1 };
  makeRecorder($('step2Recorder'), {
    ruleText: rulePreview(ctx), initialName: buildName(ctx),
    submitLabel: '提交录音 / Invia registrazione',
    logCtx: { word: w.text, detail: '前测' },
    onSubmit: () => { logEvent('pretest_submitted', { word: w.text }); $('btnStep2Next').classList.remove('hidden'); }
  });
  $('btnStep2Next').classList.add('hidden');
}
$('btnStep2Next').onclick = () => {
  S.testIndex++;
  if (S.testIndex < S.words.length) renderTestWord(); else gotoStep3();
};

/* ---------- 第三步 ---------- */
function gotoStep3() {
  markStep(3); showScreen('screen-step3'); S.demoIndex = 0; S.demoPlays = 0;
  renderDemoWord();
}
function renderDemoWord() {
  const w = S.words[S.demoIndex];
  const need = S.config.demoPlays;
  renderWord($('step3Word'), w, bi('第 ' + (S.demoIndex + 1) + ' / ' + S.words.length + ' 个词', 'Parola ' + (S.demoIndex + 1) + ' / ' + S.words.length));
  S.demoPlays = 0;
  $('step3Count').textContent = '0 / ' + need;
  $('btnStep3Play').classList.remove('hidden');
  $('btnStep3Play').disabled = false;
  $('btnStep3Next').classList.add('hidden');
  $('btnStep3Play').onclick = () => {
    if (S.demoPlays >= need) return;
    S.demoPlays++;
    $('step3Count').textContent = S.demoPlays + ' / ' + need;
    logEvent('demo_play', { word: w.text, attempt: S.demoPlays, detail: 'step3' });
    const finish = () => {
      if (S.demoPlays >= need) {
        $('btnStep3Play').classList.add('hidden');
        $('btnStep3Next').classList.remove('hidden');
        $('btnStep3Next').innerHTML = (S.demoIndex === S.words.length - 1)
          ? bi('进入下一步', 'Vai al passo successivo') : bi('下一个词', 'Parola successiva');
      }
    };
    playAudio(w.audio, finish);
    if (S.demoPlays >= need && !w.audio) finish();
  };
}
$('btnStep3Next').onclick = () => {
  S.demoIndex++;
  if (S.demoIndex < S.words.length) renderDemoWord(); else gotoStep4();
};

/* ---------- 第四步 ---------- */
function gotoStep4() {
  markStep(4); showScreen('screen-step4'); S.c4Word = 0; S.c4Cycle = 1;
  renderCycle();
}
function renderCycle() {
  const w = S.words[S.c4Word];
  const cycles = S.config.cycles;
  $('step4Progress').innerHTML = '<span class="on">' + bi('词 ' + (S.c4Word + 1) + '/' + S.words.length, 'Parola ' + (S.c4Word + 1) + '/' + S.words.length) + '</span>' +
    '<span>' + bi('第 ' + S.c4Cycle + ' / ' + cycles + ' 轮', 'Ciclo ' + S.c4Cycle + ' / ' + cycles) + '</span>';
  renderWord($('step4Word'), w);
  $('step4Recorder').innerHTML = '';
  $('step4Actions').innerHTML = '';
  S.c4Phase = 'listen';
  $('step4Phase').innerHTML = bi('第 ' + S.c4Cycle + ' 轮：正在播放示范音（仅一次）', 'Ciclo ' + S.c4Cycle + ': riproduzione del modello (una sola volta)');
  logEvent('cycle_start', { word: w.text, cycle: S.c4Cycle });
  const toHum = () => {
    $('step4Actions').innerHTML = '<button class="btn primary" id="btnToHum">' + bi('听完了，开始哼鸣', 'Ho ascoltato, inizio a umorare') + '</button>';
    $('btnToHum').onclick = () => { logEvent('demo_play', { word: w.text, cycle: S.c4Cycle, detail: 'step4' }); enterHum(); };
  };
  if (w.audio) playAudio(w.audio, toHum); else toHum();
}
function enterHum() {
  const w = S.words[S.c4Word];
  S.c4Phase = 'hum';
  $('step4Phase').innerHTML = bi('第 ' + S.c4Cycle + ' 轮：哼鸣录制 — 可以反复录，但只能提交一次', 'Ciclo ' + S.c4Cycle + ': umoramento — puoi registrare più volte, ma inviare una sola volta');
  const ctx = { stage: '哼鸣', word: w.text, wordId: w.id, wordIndex: S.c4Word + 1, cycle: S.c4Cycle, attempt: 1 };
  makeRecorder($('step4Recorder'), {
    ruleText: rulePreview(ctx), initialName: buildName(ctx),
    submitLabel: '提交哼鸣 / Invia umoramento',
    logCtx: { word: w.text, cycle: S.c4Cycle, detail: '哼鸣' },
    onSubmit: () => { logEvent('hum_submitted', { word: w.text, cycle: S.c4Cycle }); enterRead(); }
  });
  $('step4Actions').innerHTML = '';
}
function enterRead() {
  const w = S.words[S.c4Word];
  S.c4Phase = 'read';
  $('step4Phase').innerHTML = bi('第 ' + S.c4Cycle + ' 轮：朗读录音 — 最多提交三次', 'Ciclo ' + S.c4Cycle + ': lettura ad alta voce — massimo tre invii');
  const ctx = { stage: '朗读', word: w.text, wordId: w.id, wordIndex: S.c4Word + 1, cycle: S.c4Cycle, attempt: 1 };
  const rec = makeRecorder($('step4Recorder'), {
    ruleText: rulePreview(ctx), initialName: buildName(ctx),
    submitLabel: '提交朗读 / Invia lettura', maxAttempts: 3,
    logCtx: { word: w.text, cycle: S.c4Cycle, detail: '朗读' },
    onSubmit: (fname, n) => {
      logEvent('read_submitted', { word: w.text, cycle: S.c4Cycle, attempt: n });
      $('step4Actions').innerHTML = '<button class="btn" id="btnReadAgain">' + bi('再录一次（还可提交 ' + (3 - n) + ' 次）', 'Registra di nuovo (ancora ' + (3 - n) + ' invii)') + '</button>' +
        '<button class="btn primary" id="btnCycleDone">' + bi('完成本轮', 'Completa il ciclo') + '</button>';
      $('btnReadAgain').onclick = () => {
        if (n >= 3) { toast('已提交三次，请完成本轮。 / Tre invii già effettuati.'); return; }
        rec.setName(buildName({ stage: '朗读', word: w.text, wordId: w.id, wordIndex: S.c4Word + 1, cycle: S.c4Cycle, attempt: n + 1 }));
      };
      $('btnCycleDone').onclick = nextCycle;
    }
  });
  $('step4Actions').innerHTML = '';
}
function nextCycle() {
  if (S.c4Cycle < S.config.cycles) { S.c4Cycle++; renderCycle(); return; }
  if (S.c4Word < S.words.length - 1) { S.c4Word++; S.c4Cycle = 1; renderCycle(); return; }
  gotoStep5();
}

/* ---------- 第五步 ---------- */
function gotoStep5() {
  markStep(5); showScreen('screen-step5'); S.postIndex = 0;
  const w0 = S.words[0];
  const pv = rulePreview({ stage: '后测', word: w0.text, wordId: w0.id, wordIndex: 1, attempt: 1 });
  $('step5Rule').innerHTML = bi('命名规则：' + pv, 'Regola: ' + pv);
  renderPostWord();
}
function renderPostWord() {
  const w = S.words[S.postIndex];
  renderWord($('step5Word'), w, bi('第 ' + (S.postIndex + 1) + ' / ' + S.words.length + ' 个词（最多提交三次）', 'Parola ' + (S.postIndex + 1) + ' / ' + S.words.length + ' (max 3 invii)'));
  $('btnStep5Next').classList.add('hidden');
  $('btnCheckin').classList.add('hidden');
  const ctx = { stage: '后测', word: w.text, wordId: w.id, wordIndex: S.postIndex + 1, attempt: 1 };
  makeRecorder($('step5Recorder'), {
    ruleText: rulePreview(ctx), initialName: buildName(ctx),
    submitLabel: '提交后测录音 / Invia registrazione', maxAttempts: 3,
    logCtx: { word: w.text, detail: '后测' },
    onSubmit: (fname, n) => {
      logEvent('posttest_submitted', { word: w.text, attempt: n, detail: fname });
      $('btnStep5Next').classList.remove('hidden');
      if (S.postIndex === S.words.length - 1) {
        $('btnStep5Next').innerHTML = bi('查看打卡按钮', 'Mostra il check-in');
        $('btnStep5Next').onclick = () => { $('btnStep5Next').classList.add('hidden'); $('btnCheckin').classList.remove('hidden'); };
      } else {
        $('btnStep5Next').innerHTML = bi('下一个词', 'Parola successiva');
        $('btnStep5Next').onclick = () => { S.postIndex++; renderPostWord(); };
      }
    }
  });
}

/* ---------- 打卡 ---------- */
$('btnCheckin').onclick = async () => {
  const end = nowISO();
  S.session.checkin = end; S.session.endTime = end;
  S.session.totalMs = Date.now() - new Date(S.loginTime).getTime();
  logEvent('checkin'); flushSession();
  $('btnCheckin').disabled = true;
  toast('正在保存录像…… / Salvataggio del video…');
  await stopVideo();
  markStep(6);
  showScreen('screen-done');
  const mins = Math.round(S.session.totalMs / 60000);
  $('doneInfo').innerHTML = bi('姓名：' + S.name + '　组别：' + S.group + '　套号：第' + (S.setIndex + 1) + '套　总时长：约 ' + mins + ' 分钟',
    'Nome: ' + S.name + '　Gruppo: ' + S.group + '　Set: ' + (S.setIndex + 1) + '　Durata: circa ' + mins + ' minuti');
  if (S.config.email) {
    $('btnMail').href = 'mailto:' + S.config.email + '?subject=' + encodeURIComponent('汉语哼鸣练习录像 - ' + S.name + ' - 第' + (S.setIndex + 1) + '套 - ' + S.date) + '&body=' + encodeURIComponent('老师您好，附件是本次练习的录像视频。/ Gentile docente, in allegato il video dell\'esercizio.');
    $('doneTip').innerHTML = bi('收件邮箱：' + S.config.email, 'Email: ' + S.config.email);
  } else {
    $('doneTip').innerHTML = bi('老师还没有填写接收邮箱，请联系老师。', 'L\'indirizzo email del docente non è impostato.');
  }
  if (!S.videoBlob) {
    $('btnDownloadVideo').classList.add('hidden');
    $('doneTip').innerHTML += '<br>' + bi('录像文件不可用（摄像头未授权）。', 'Video non disponibile (fotocamera non autorizzata).');
  }
};
$('btnDownloadVideo').onclick = () => {
  if (S.videoBlob) downloadBlob(S.videoBlob, safe(S.name) + '_' + S.date + '_第' + (S.setIndex + 1) + '套_录像.webm');
};

/* ---------- 切屏监测 ---------- */
function initMonitoring() {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { S.hiddenStart = Date.now(); logEvent('page_hidden'); }
    else if (S.hiddenStart) {
      const ms = Date.now() - S.hiddenStart;
      if (S.session) { S.session.hiddenCount++; S.session.hiddenMs += ms; }
      logEvent('page_visible', { detail: '离开 ' + ms + ' 毫秒 / assente ' + ms + ' ms' });
      S.hiddenStart = null; flushSession();
    }
  });
  window.addEventListener('blur', () => { S.blurStart = Date.now(); logEvent('window_blur'); });
  window.addEventListener('focus', () => {
    const ms = S.blurStart ? Date.now() - S.blurStart : 0;
    logEvent('window_focus', { detail: '失焦 ' + ms + ' 毫秒 / assente ' + ms + ' ms' });
    S.blurStart = null;
  });
  window.addEventListener('beforeunload', () => { flushSession(); });
}

/* ---------- 启动 ---------- */
function block(zh, it, hintZh, hintIt) {
  $('blockedMsg').innerHTML = bi(zh, it);
  $('blockedHint').innerHTML = bi(hintZh || '', hintIt || '');
  showScreen('screen-blocked');
}

async function boot() {
  renderProgress();
  initMonitoring();
  const q = new URLSearchParams(location.search);
  const api = q.get('api') || localStorage.getItem(GAS_KEY) || H.DEFAULT_API || '';
  const setParam = Number(q.get('set') || 1);
  S.setIndex = (setParam >= 1 && setParam <= 6) ? setParam - 1 : 0;
  if (api) { S.gasUrl = api; localStorage.setItem(GAS_KEY, api); }

  let cfg = H.defaultConfig();
  if (S.gasUrl) {
    try {
      const r = await gasJsonp({ action: 'getConfig' });
      if (r && r.config) { cfg = H.normalizeConfig(r.config); setConn('ok', '已连接 / Connesso'); }
      else setConn('warn', '未连接 / Non connesso');
    } catch (e) { setConn('warn', '未连接 / Non connesso'); }
  } else {
    setConn('warn', '本地模式 / Modalità locale');
  }
  S.config = cfg;

  const v = H.validateSet(cfg, S.setIndex);
  if (!v.ok) {
    block('第 ' + (S.setIndex + 1) + ' 套顺序不可用：' + v.msg,
      'Ordine del set ' + (S.setIndex + 1) + ' non disponibile: ' + v.msg,
      '请联系老师，或让老师到教师入口把这一套的词语顺序补全。',
      'Contatta il docente o chiedigli di completare l\'ordine di questo set nell\'area docente.');
    return;
  }
  S.words = H.setWords(cfg, S.setIndex);
  $('setBadge').classList.remove('hidden');
  $('setBadge').textContent = '第' + (S.setIndex + 1) + '套 / Set ' + (S.setIndex + 1);
  $('footStatus').textContent = '共 ' + S.words.length + ' 个词 · 每词 ' + cfg.cycles + ' 轮 · Set ' + (S.setIndex + 1);

  $('preloadStatus').innerHTML = bi('正在准备示范音与图片…', 'Preparazione audio e immagini…');
  await preloadAssets();
  $('preloadStatus').innerHTML = bi('准备完成，可以开始。', 'Preparazione completata.');
  $('btnStart').disabled = false;
  $('startHint').innerHTML = bi('点击后将申请摄像头和麦克风权限，并开始全程录像。', 'Cliccando si richiederanno fotocamera e microfono e inizierà la registrazione continua.');
  $('btnStart').onclick = async () => {
    $('btnStart').disabled = true;
    ensureAudioContext();
    newSession();
    const ok = await startVideo();
    logEvent('session_start', { detail: ok ? 'media ok' : 'media failed' });
    showScreen('screen-step1');
    initStep1();
  };
}

boot();
})();
