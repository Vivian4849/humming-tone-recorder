/* v8 流程引擎：16:9 舞台 + 语音引导 + 15 秒倒计时自动推进
 * 设计原则（沿用 v6/v7 的教训）：
 *   1) 每一步都有超时兜底：素材缺失/播放失败也不会卡住，只是"空转"过去；
 *   2) 状态只有一个出口（RUN 令牌），离开某段后旧的异步链立即作废；
 *   3) 所有页面内容按 1600×900 排好，永不产生滚动条；
 *   4) 指导语音频缺失时自动用浏览器中文朗读顶替（后期换成意大利语 mp3 即自动接管）。
 */
(function () {
'use strict';

const M = window.V8Media;
const $ = (id) => document.getElementById(id);
const SEG = 15;                                   /* 每段哼鸣/发音的秒数 */
const STAGE_W = 1600, STAGE_H = 900;

/* 每个词 9 段：听 1 次 → 4×(哼、读) */
const BEATS = (function () {
  const a = [{ k: 'listen' }];
  for (let i = 1; i <= 4; i++) { a.push({ k: 'hum', i: i }); a.push({ k: 'read', i: i }); }
  return a;
})();

const Q = new URLSearchParams(location.search);
const S = {
  set: (Q.get('set') || 'test').toLowerCase(),
  speed: Math.max(1, Number(Q.get('speed')) || 1),
  lang: Q.get('lang') === 'zh' ? 'zh' : 'both',
  debug: Q.get('debug') === '1',
  api: Q.get('api') || M.API || '',
  words: [], wi: 0, bi: 0,
  name: '', group: '', date: '', sid: '',
  startedAt: 0, screen: 's-start', beats: 0, skips: 0,
  stream: null, vrec: null, chunks: [], vdone: false, vurl: '',
  logs: [], checked: false, leaveAt: 0, leaveCount: 0
};
let RUN = 0;
const ACACHE = {};      /* url -> Audio */
const ASTAT = {};       /* url -> 'ok' | 'err'（缺文件时改走朗读） */

/* ================= 舞台缩放 ================= */
function fit() {
  const w = window.innerWidth, h = window.innerHeight;
  const sc = Math.min(w / STAGE_W, h / STAGE_H);
  const st = $('stage');
  st.style.transform = 'scale(' + sc + ')';
  st.style.left = Math.round((w - STAGE_W * sc) / 2) + 'px';
  st.style.top = Math.round((h - STAGE_H * sc) / 2) + 'px';
  $('rotate').classList.toggle('hidden', w >= h * 1.02);
}

/* ================= 页面切换 ================= */
function show(id, bare) {
  document.querySelectorAll('.screen').forEach((el) => el.classList.toggle('active', el.id === id));
  $('stage').classList.toggle('bare-mode', !!bare);
  /* 顶栏（词序 + 倒计时）只在练习页出现，其它页把空间让给内容 */
  $('stage').classList.toggle('no-hdr', id !== 's-practice');
  S.screen = id;
  const inPractice = id === 's-practice';
  $('btnSkipBeat').classList.toggle('hidden', !(inPractice && S.debug));
  if (bare) hideTimer();
}
function hideTimer() { $('timer').classList.add('hidden'); $('timer').classList.remove('warn'); }
function showTimer() { $('timer').classList.remove('hidden'); }
function waitBadge(on) { $('prWait').classList.toggle('hidden', !on); }

/* ================= 双语文案 ================= */
function setBi(el, obj, vars) {
  if (!el || !obj) return;
  const fill = (s) => {
    let out = String(s || '');
    Object.keys(vars || {}).forEach((k) => { out = out.split('{' + k + '}').join(vars[k]); });
    return out;
  };
  let html = '<span class="zh">' + fill(obj.zh) + '</span>';
  if (S.lang === 'both' && obj.it) html += '<span class="it">' + fill(obj.it) + '</span>';
  el.innerHTML = html;
}
function txt(el, s) { if (el) el.textContent = s; }
function bi2(el, zh, it) {
  if (!el) return;
  el.innerHTML = String(zh) + (S.lang === 'both' && it ? '<small>' + it + '</small>' : '');
}
function biBtn(el, zh, it) {
  if (!el) return;
  el.innerHTML = String(zh) + (S.lang === 'both' && it ? '<small>' + it + '</small>' : '');
}

/* ================= 素材：预加载 + 播放 ================= */
function preload() {
  const urls = [];
  S.words.forEach((w) => { if (w.audio) urls.push(w.audio); });
  Object.keys(M.VO).forEach((k) => urls.push(M.VO[k].file));
  urls.forEach((u) => {
    if (!u || ACACHE[u]) return;
    const a = new Audio();
    a.preload = 'auto';
    a.addEventListener('error', () => { ASTAT[u] = 'err'; });
    a.addEventListener('canplaythrough', () => { ASTAT[u] = 'ok'; });
    a.src = u;
    ACACHE[u] = a;
  });
  /* 示范页图片也预取（没有就保持虚线占位框） */
  S.words.forEach((w) => { const i = new Image(); i.src = w.img; });
}

function wait(ms, run) {
  return new Promise((resolve) => {
    const cap = ms / Math.max(1, S.speed);
    const t = setTimeout(resolve, cap);
    const chk = setInterval(() => { if (run !== RUN) { clearTimeout(t); clearInterval(chk); resolve(); } }, 120);
    setTimeout(() => clearInterval(chk), cap + 200);
  });
}

/* 播放一条音频；resolve(true) = 真的播放过，resolve(false) = 素材缺失/播放失败 */
function playUrl(url, dur, run) {
  return new Promise((resolve) => {
    let done = false, started = false;
    const fin = (ok) => { if (done) return; done = true; clearTimeout(tm); resolve(!!ok); };
    const capMs = Math.max(1000, ((dur || 3) + 2.5) * 1000 / Math.max(1, S.speed));
    const tm = setTimeout(() => fin(started), capMs);
    const a = ACACHE[url];
    if (!a || ASTAT[url] === 'err') { setTimeout(() => fin(false), 160); return; }
    try { a.pause(); a.currentTime = 0; } catch (e) {}
    a.playbackRate = Math.min(2, Math.max(1, S.speed));
    a.onplaying = () => { started = true; };
    a.onended = () => { started = true; fin(true); };
    a.onerror = () => { ASTAT[url] = 'err'; fin(false); };
    const p = a.play();
    if (p && p.catch) p.catch(() => { ASTAT[url] = 'err'; fin(false); });
  });
}

/* 素材缺音频时的中文朗读占位（后期放入 mp3 就不会再走这里） */
function speak(text, dur, run) {
  return new Promise((resolve) => {
    const str = String(text || '');
    const estMs = Math.max(1100, (str.length * 0.26 + 0.9) * 1000 / Math.max(1, S.speed));
    /* 加速预览（speed>3）时跳过真朗读，避免整条流程被语速拖住 */
    if (S.speed > 3 || !('speechSynthesis' in window)) { setTimeout(resolve, Math.min(1000, estMs)); return; }
    let done = false;
    const fin = () => {
      if (done) return; done = true; clearTimeout(tm);
      try { window.speechSynthesis.cancel(); } catch (e) {}
      resolve();
    };
    const tm = setTimeout(fin, estMs * 2.2 + 2200);
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(str);
      u.lang = 'zh-CN';
      u.rate = 0.92;
      u.pitch = 1;
      u.onend = fin;
      u.onerror = fin;
      window.speechSynthesis.speak(u);
    } catch (e) { fin(); }
  });
}

/* 播一条指导语：有 mp3 就播 mp3，没有就用中文朗读 */
async function vo(key, run) {
  const v = M.VO[key];
  if (!v) return;
  const played = await playUrl(v.file, v.dur, run);
  if (run !== RUN) return;
  if (played) return;
  markMissing(v.file);
  await speak(v.zh, v.dur, run);
}

function markMissing(path) {
  const el = $('assetHint');
  if (!el) return;
  el.textContent = '♪ 缺指导语音频，暂用中文朗读：' + path;
  el.classList.remove('ok');
}

/* ================= 倒计时（右上角，只在语音提示结束后跑） ================= */
function countdown(sec, run) {
  return new Promise((resolve) => {
    const total = sec * 1000 / Math.max(1, S.speed);
    const t0 = performance.now();
    const step = () => {
      if (run !== RUN) { resolve(); return; }
      const left = Math.max(0, total - (performance.now() - t0));
      const frac = left / total;
      paintTimer(Math.ceil(sec * frac), frac);
      if (left <= 0) { resolve(); return; }
      requestAnimationFrame(step);
    };
    step();
  });
}
function paintTimer(n, frac) {
  txt($('timerNum'), String(n));
  $('timerFill').style.width = Math.max(0, Math.min(100, frac * 100)) + '%';
  $('timer').classList.toggle('warn', n <= 5);
}

/* ================= 示范页图片位（只在这里预留图片） ================= */
function artSlot(box, w) {
  if (!box) return;
  box.classList.add('empty');
  box.innerHTML = '<div class="ph"><b>图片位 / Slot immagine</b>' +
    '<code>' + w.img + '</code>' +
    '<div>PNG · 长边 ≥1200px · 主体居中</div></div>';
  const img = new Image();
  img.onload = function () {
    if (!img.naturalWidth) return;
    box.classList.remove('empty');
    box.innerHTML = '';
    box.appendChild(img);
  };
  img.onerror = function () { /* 保持占位框 */ };
  img.src = w.img;
}

/* ================= 词表页 ================= */
function renderGrid(el, words) {
  el.classList.toggle('many', words.length > 8);
  el.innerHTML = words.map((w, i) =>
    '<div class="wcell"><span class="n">' + (i + 1) + '</span>' +
    '<span class="t">' + w.text + '</span>' +
    '<span class="p">' + w.pinyin + '</span></div>').join('');
}

function toPre() {
  show('s-pre');
  setBi($('preInst'), M.TEXT.preInst);
  txt($('preFile'), M.fileName(S.name, S.group, S.set, 'pre'));
  $('btnCopyPre').onclick = () => copy(M.fileName(S.name, S.group, S.set, 'pre'));
  renderGrid($('preGrid'), S.words);
  log('step_pre');
  playUrl(M.VO.pre.file, M.VO.pre.dur, ++RUN).then((ok) => { if (!ok) { ASTAT[M.VO.pre.file] = 'err'; markMissing(M.VO.pre.file); speak(M.VO.pre.zh, M.VO.pre.dur, RUN); } });
}

function toPost() {
  show('s-post');
  setBi($('postInst'), M.TEXT.postInst);
  txt($('postFile'), M.fileName(S.name, S.group, S.set, 'post'));
  $('btnCopyPost').onclick = () => copy(M.fileName(S.name, S.group, S.set, 'post'));
  renderGrid($('postGrid'), S.words);
  log('step_post');
  playUrl(M.VO.post.file, M.VO.post.dur, ++RUN).then((ok) => { if (!ok) { ASTAT[M.VO.post.file] = 'err'; markMissing(M.VO.post.file); speak(M.VO.post.zh, M.VO.post.dur, RUN); } });
}

/* ================= 四次示范 ================= */
async function toDemo() {
  const run = ++RUN;
  const w = S.words[0];
  show('s-demo');
  setBi($('demoInst'), M.TEXT.demoInst);
  txt($('demoWord'), w.text);
  txt($('demoPy'), w.pinyin);
  artSlot($('demoArt'), w);
  txt($('demoN'), '1'); txt($('demoN2'), '1');
  log('step_demo');
  await vo('demo4', run); if (run !== RUN) return;
  for (let i = 1; i <= 4; i++) {
    txt($('demoN'), String(i)); txt($('demoN2'), String(i));
    await playUrl(w.audio, 1.6, run); if (run !== RUN) return;
    await wait(600, run); if (run !== RUN) return;
  }
  toIntro();
}

/* ================= 练习说明 ================= */
async function toIntro() {
  const run = ++RUN;
  show('s-intro');
  setBi($('introInst'), M.TEXT.introInst);
  log('step_intro');
  await vo('intro', run); if (run !== RUN) return;
  await wait(700, run); if (run !== RUN) return;
  startTrain();
}

/* ================= 练习主循环 ================= */
function startTrain() {
  S.wi = 0; S.bi = 0; S.beats = 0;
  show('s-practice');
  renderDots();
  runBeat();
}

function renderBeat() {
  const w = S.words[S.wi], b = BEATS[S.bi];
  bi2($('wordPos'), '词 ' + (S.wi + 1) + ' / ' + S.words.length, 'Parola ' + (S.wi + 1) + ' / ' + S.words.length);
  /* 练习页只显示：词语 + 拼音 + 意大利语释义（不放图片） */
  txt($('prWord'), w.text);
  txt($('prPy'), w.pinyin);
  txt($('prIt'), w.it || '');

  if (b.k === 'listen') {
    bi2($('hdrPhase'), '听示范音', 'Ascolto del modello');
    setBi($('prPhase'), M.TEXT.phaseListen);
    setBi($('prHint'), M.TEXT.hintListen);
    hideTimer();
    waitBadge(true);
  } else if (b.k === 'hum') {
    bi2($('hdrPhase'), '哼鸣 ' + b.i + ' / 4', 'Humming ' + b.i + ' / 4');
    setBi($('prPhase'), M.TEXT.phaseHum, { n: b.i });
    setBi($('prHint'), M.TEXT.hintHum);
    hideTimer();
    waitBadge(true);
  } else {
    bi2($('hdrPhase'), '发音 ' + b.i + ' / 4', 'Pronuncia ' + b.i + ' / 4');
    setBi($('prPhase'), M.TEXT.phaseRead, { n: b.i });
    setBi($('prHint'), M.TEXT.hintRead);
    hideTimer();
    waitBadge(true);
  }
  renderDots();
}

function renderDots() {
  $('dots').innerHTML = BEATS.map((b, i) =>
    '<i class="' + (i < S.bi ? 'done' : (i === S.bi ? 'now' : '')) + '"></i>').join('');
}

/* 一段的执行顺序：语音提示 → （听示范音段：再播词语示范音）/（哼鸣·发音段：倒计时）*/
async function runBeat() {
  const run = ++RUN;
  const b = BEATS[S.bi];
  renderBeat();

  if (b.k === 'listen') {
    await vo('listen', run); if (run !== RUN) return;
    waitBadge(false);
    const w = S.words[S.wi];
    await playUrl(w.audio, 1.6, run); if (run !== RUN) return;
    await wait(500, run); if (run !== RUN) return;
    S.beats++; advance();
    return;
  }

  await vo(b.k + b.i, run); if (run !== RUN) return;
  /* 语音提示结束才显示并启动倒计时 */
  waitBadge(false);
  showTimer(); paintTimer(SEG, 1);
  await countdown(SEG, run); if (run !== RUN) return;
  S.beats++; advance();
}

/* 前进到下一段；到末尾就处理「本词结束」 */
function advance() {
  RUN++;
  S.bi++;
  if (S.bi >= BEATS.length) {
    S.bi = 0;
    onWordDone();
    return;
  }
  runBeat();
}

function onWordDone() {
  hideTimer();
  waitBadge(false);
  log('word_done');
  if (S.wi >= S.words.length - 1) { toTrainEnd(); return; }
  /* 这一页只有中间一个按钮 */
  show('s-wordend', true);
  const run = ++RUN;
  playUrl(M.VO.wordend.file, M.VO.wordend.dur, run).then((ok) => {
    if (!ok) { ASTAT[M.VO.wordend.file] = 'err'; markMissing(M.VO.wordend.file); speak(M.VO.wordend.zh, M.VO.wordend.dur, RUN); }
  });
}

function nextWord() {
  S.wi++;
  S.bi = 0;
  log('next_word');
  show('s-practice');
  runBeat();
}

function toTrainEnd() {
  hideTimer();
  show('s-trainend', true);
  const run = ++RUN;
  playUrl(M.VO.trainend.file, M.VO.trainend.dur, run).then((ok) => {
    if (!ok) { ASTAT[M.VO.trainend.file] = 'err'; markMissing(M.VO.trainend.file); speak(M.VO.trainend.zh, M.VO.trainend.dur, RUN); }
  });
  log('train_end');
}

/* ================= 完成页 ================= */
function toFinal() {
  show('s-final');
  setBi($('finalInst'), M.TEXT.finalInst);
  const vn = M.fileName(S.name, S.group, S.set, 'video') + '.webm';
  txt($('videoName'), vn);
  $('btnVideo').onclick = () => {
    stopVideo();
    setTimeout(() => {
      const blob = new Blob(S.chunks, { type: 'video/webm' });
      download(blob, vn);
    }, 600);
  };
  const mail = M.EMAIL;
  txt($('mailAddr'), mail);
  $('btnCopyMail').onclick = () => copy(mail);
  $('mailLink').href = 'mailto:' + encodeURIComponent(mail) + '?subject=' +
    encodeURIComponent('汉语声调哼鸣训练 ' + S.name + ' ' + M.setLabel(S.set));
  $('btnCheckin').onclick = onCheckin;
  txt($('finalId'), '会话 ID / ID sessione: ' + S.sid);
  log('step_final');
  const run = ++RUN;
  playUrl(M.VO.final.file, M.VO.final.dur, run).then((ok) => {
    if (!ok) { ASTAT[M.VO.final.file] = 'err'; markMissing(M.VO.final.file); speak(M.VO.final.zh, M.VO.final.dur, RUN); }
  });
}

function onCheckin() {
  if (S.checked) return;
  S.checked = true;
  $('btnCheckin').disabled = true;
  biBtn($('btnCheckin'), '已完成打卡', 'Presenza confermata');
  log('checkin');
  pushSession();
  stopVideo();
}

/* ================= 媒体（录像） ================= */
function pickVideoMime() {
  const list = ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm'];
  for (const m of list) if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
  return '';
}
async function startMedia() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24 } }
  });
  S.stream = stream;
  const mime = pickVideoMime();
  S.vrec = new MediaRecorder(stream, mime
    ? { mimeType: mime, videoBitsPerSecond: 1500000, audioBitsPerSecond: 128000 }
    : { videoBitsPerSecond: 1500000 });
  S.vrec.ondataavailable = (e) => { if (e.data && e.data.size) S.chunks.push(e.data); };
  S.vrec.start(5000);
  $('recPill').classList.remove('hidden');
}
function stopVideo() {
  if (S.vrec && S.vrec.state !== 'inactive') { try { S.vrec.stop(); } catch (e) {} }
}

/* ================= 日志 / 后端 ================= */
function log(event) {
  S.logs.push({ t: new Date().toISOString(), e: event, w: S.wi + 1, b: S.bi + 1, s: S.screen });
  if (!S.api) return;
  try {
    fetch(S.api, {
      method: 'POST', mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'log',
        record: {
          '时间戳': new Date().toISOString(), '会话ID': S.sid, '姓名': S.name, '日期': S.date,
          '组别': S.group, '套号': M.setLabel(S.set), '事件': event,
          '页面可见': document.visibilityState === 'visible' ? '是' : '否',
          '已用毫秒': S.startedAt ? Date.now() - S.startedAt : 0,
          '说明': 'v8 词' + (S.wi + 1) + ' 段' + (S.bi + 1)
        }
      })
    }).catch(function () {});
  } catch (e) {}
}
function pushSession() {
  if (!S.api) return;
  try {
    fetch(S.api, {
      method: 'POST', mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'session',
        row: {
          '会话ID': S.sid, '姓名': S.name, '日期': S.date, '组别': S.group, '套号': M.setLabel(S.set),
          '登录时间': S.startedAt ? new Date(S.startedAt).toISOString() : '',
          '结束时间': S.checked ? new Date().toISOString() : '',
          '总时长毫秒': S.startedAt ? Date.now() - S.startedAt : '',
          '离开次数': S.leaveCount
        }
      })
    }).catch(function () {});
  } catch (e) {}
}

/* ================= 小工具 ================= */
function copy(t) {
  if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => toast('已复制 / Copiato'), () => toast('复制失败 / Copia non riuscita'));
  else toast('复制失败 / Copia non riuscita');
}
function toast(msg) {
  const el = $('assetHint');
  const old = el.textContent;
  el.textContent = msg;
  setTimeout(() => { el.textContent = old; }, 1600);
}
function download(blob, name) {
  if (!blob || !blob.size) { toast('还没有可下载的视频 / Nessun video disponibile'); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  toast('已开始下载 / Download avviato');
}

/* ================= 素材清单面板 ================= */
let probed = null;
function openSlots() {
  const panel = $('slotPanel');
  panel.classList.remove('hidden');
  const slots = M.buildSlots(S.words);
  const body = $('spBody');
  body.innerHTML = slots.map((s, i) =>
    '<div class="slot" id="slot' + i + '"><span class="q">…</span><div><b>' + s.type + '</b> · ' + s.use +
    '<div class="p">' + s.path + '</div><div class="m">' + s.spec + '</div></div></div>').join('');
  if (!probed) {
    probed = {};
    Promise.all(slots.map((s) => fetch(s.path, { method: 'HEAD', cache: 'no-store' })
      .then((r) => { probed[s.path] = r.ok; })
      .catch(() => { probed[s.path] = false; }))).then(paintSlots);
  } else {
    paintSlots();
  }
  function paintSlots() {
    let ok = 0;
    slots.forEach((s, i) => {
      const row = $('slot' + i);
      if (!row) return;
      const has = !!probed[s.path];
      if (has) ok++;
      row.querySelector('.q').className = 'q ' + (has ? 'ok' : 'no');
      row.querySelector('.q').textContent = has ? '✔' : '✘';
    });
    const need = slots.filter((s) => s.required).length;
    const haveNeed = slots.filter((s) => s.required && probed[s.path]).length;
    txt($('spStat'), '已就位 ' + ok + ' / ' + slots.length + ' 个素材位 · 必需 ' + haveNeed + ' / ' + need);
  }
}

/* ================= 启动 ================= */
function boot() {
  fit();
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', () => setTimeout(fit, 200));
  txt($('verTag'), M.VERSION);
  S.words = M.wordsOf(S.set);
  $('inDate').value = new Date().toISOString().slice(0, 10);
  show('s-start');

  $('btnSkipBeat').onclick = () => { S.skips++; log('skip_beat'); advance(); };
  $('btnSlots').onclick = openSlots;
  $('btnSlotsClose').onclick = () => $('slotPanel').classList.add('hidden');

  $('btnStart').onclick = onStart;
  $('btnPreDone').onclick = () => { log('pre_done'); S.wi = 0; toDemo(); };
  $('btnNextWord').onclick = nextWord;
  $('btnTrainDone').onclick = () => { log('train_done'); toPost(); };
  $('btnPostDone').onclick = () => { log('post_done'); toFinal(); };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') S.leaveAt = Date.now();
    else if (S.leaveAt) { S.leaveCount++; log('return_page'); S.leaveAt = 0; pushSession(); }
  });

  preload();
}

async function onStart() {
  const name = $('inName').value.trim();
  const group = $('inGroup').value.trim();
  if (!name || !group) {
    txt($('startErr'), '请填写姓名和组别 / Inserisci nome e gruppo');
    return;
  }
  S.name = name; S.group = group;
  S.date = $('inDate').value || new Date().toISOString().slice(0, 10);
  S.sid = [name.replace(/\s/g, ''), group.replace(/\s/g, ''), M.setLabel(S.set), Date.now().toString(36)].join('_');
  S.startedAt = Date.now();
  $('btnStart').disabled = true;
  biBtn($('btnStart'), '正在申请摄像头和麦克风…', 'Richiesta di accesso a microfono e videocamera…');
  try {
    await startMedia();
  } catch (e) {
    txt($('startErr'), '没有拿到摄像头/麦克风权限（' + (e && e.name) + '）。请允许权限后刷新页面。 / Permesso negato: consenti l\'accesso e ricarica la pagina.');
    $('btnStart').disabled = false;
    biBtn($('btnStart'), '开始', 'Inizia');
    return;
  }
  biBtn($('btnStart'), '开始', 'Inizia');
  pushSession();
  log('login');
  toPre();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

})();
