/* v8 流程引擎：16:9 舞台 + 语音引导 + 15 秒倒计时自动推进
 * 设计原则（沿用 v6/v7 的教训）：
 *   1) 每一步都有超时兜底：素材缺失/播放失败也不会卡住，只是"空转"过去；
 *   2) 状态只有一个出口（RUN 令牌），离开某段后旧的异步链立即作废；
 *   3) 所有页面内容按 1600×900 排好，永不产生滚动条；
 *   4) 指导语默认意大利语，?vo=zh 才切中文；音频缺失时按当前语言用浏览器朗读顶替。
 *
 * 每个词 12 段（与指导语编号一一对应）：
 *   第 1–4 段  示范音 ×4（语音「请听第 N 次示范音」→ 词语朗读音频）
 *   第 5–8 段  哼鸣 ×4（语音提示结束后才开始 15 秒倒计时）
 *   第 9–12 段 发音 ×4
 */
(function () {
'use strict';

const M = window.V8Media;
const $ = (id) => document.getElementById(id);
const SEG = 15;                                   /* 每段哼鸣/发音的秒数 */
const STAGE_W = 1600, STAGE_H = 900;

/* 12 段：示范 4 次 + （哼鸣 15 秒 → 发音 15 秒）× 4 组 */
const BEATS = (function () {
  const a = [];
  for (let i = 1; i <= 4; i++) a.push({ k: 'demo', i: i });
  /* 哼鸣 15 秒（2 次）与发音 15 秒（2 次）成一组，共循环 4 组：哼1→读1→哼2→读2→哼3→读3→哼4→读4 */
  for (let i = 1; i <= 4; i++) {
    a.push({ k: 'hum', i: i });
    a.push({ k: 'read', i: i });
  }
  return a;
})();

const Q = new URLSearchParams(location.search);
const VQ = (Q.get('voice') || '').toLowerCase();
const S = {
  set: (Q.get('set') || 'test').toLowerCase(),
  voice: (VQ === 'm' || VQ === 'f') ? VQ : '',   /* 留空则按套号自动决定（奇数套女声、偶数套男声） */
  vlang: (Q.get('vo') || '').toLowerCase() === 'zh' ? 'zh' : 'it',  /* 指导语语言：默认意大利语，?vo=zh 切回中文（排练用） */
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
if (!S.voice) S.voice = M.voiceOf(S.set);
/* 当前套的示范音路径（女声/男声由套号决定；测试套默认女声，可用 ?voice=m 覆盖） */
const aud = (w) => (w && w.audio && (w.audio[S.voice] || w.audio.f)) || '';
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
function reveal(el, on) { if (el) el.classList.toggle('hidden', !on); }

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

/* ================= 素材：预加载 + 播放 ================= */
function preload() {
  const urls = [];
  S.words.forEach((w) => { const u = aud(w); if (u) urls.push(u); });
  Object.keys(M.VO).forEach((k) => urls.push(M.voFile(k, S.vlang)));
  urls.forEach((u) => {
    if (!u || ACACHE[u]) return;
    const a = new Audio();
    a.preload = 'auto';
    a.addEventListener('error', () => { ASTAT[u] = 'err'; });
    a.addEventListener('canplaythrough', () => { ASTAT[u] = 'ok'; });
    a.src = u;
    ACACHE[u] = a;
  });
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

/* 素材缺音频时的浏览器朗读占位（后期放入 mp3 就不会再走这里）；按当前指导语语言朗读 */
function speak(text, dur, run, lang) {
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
      u.lang = lang === 'it' ? 'it-IT' : 'zh-CN';
      u.rate = 0.92;
      u.pitch = 1;
      u.onend = fin;
      u.onerror = fin;
      window.speechSynthesis.speak(u);
    } catch (e) { fin(); }
  });
}

/* 播一条指导语：有 mp3 就播 mp3，没有就用当前语言的浏览器朗读；resolve 表示「这条提示已经结束」 */
async function vo(key, run) {
  const v = M.VO[key];
  if (!v) return;
  const file = M.voFile(key, S.vlang);
  const played = await playUrl(file, v.dur, run);
  if (run !== RUN) return;
  if (played) return;
  markMissing(file);
  await speak(S.vlang === 'it' ? v.it : v.zh, v.dur, run, S.vlang);
}

function markMissing(path) {
  if (!S.debug) return;          /* 正常使用时不给学生看调试提示；加 ?debug=1 才显示 */
  const el = $('assetHint');
  if (!el) return;
  el.textContent = '♪ 缺指导语音频，暂用浏览器朗读：' + path;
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

/* ================= 词表页 ================= */
function renderGrid(el, words) {
  el.classList.toggle('many', words.length > 8);
  /* 前后测词表只用汉字 + 无声调拼音（拼音字号是练习页的 3 倍，方便对照朗读） */
  el.innerHTML = words.map((w, i) =>
    '<div class="wcell"><span class="n">' + (i + 1) + '</span>' +
    '<span class="t">' + w.text + '</span>' +
    '<span class="p">' + M.noTone(w.pinyin) + '</span></div>').join('');
}

function toPre() {
  show('s-pre');
  setBi($('preInst'), M.TEXT.preInst);
  txt($('preFile'), M.fileName(S.name, S.group, S.set, 'pre'));
  $('btnCopyPre').onclick = () => copy(M.fileName(S.name, S.group, S.set, 'pre'));
  renderGrid($('preGrid'), S.words);
  log('step_pre');
  const run = ++RUN;
  vo('pre', run);
}

function toPost() {
  show('s-post');
  setBi($('postInst'), M.TEXT.postInst);
  txt($('postFile'), M.fileName(S.name, S.group, S.set, 'post'));
  $('btnCopyPost').onclick = () => copy(M.fileName(S.name, S.group, S.set, 'post'));
  renderGrid($('postGrid'), S.words);
  log('step_post');
  const run = ++RUN;
  vo('post', run);
}

/* ================= 训练说明页（三段图标：听 / 哼 / 读） =================
 * 前测录音做完点「下一步」进入这里：播第 02 段指导语，播完才出现「下一步」按钮，
 * 让学生有时间打开手机录音 APP。 */
function toIntro() {
  const run = ++RUN;
  show('s-intro');
  setBi($('introInst'), M.TEXT.introInst);
  setBi($('introNote'), M.TEXT.introNote);
  reveal($('btnIntroGo'), false);
  log('step_intro');
  vo('intro', run).then(() => {
    if (run !== RUN) return;
    reveal($('btnIntroGo'), true);
  });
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

  if (b.k === 'demo') {
    bi2($('hdrPhase'), '示范 ' + b.i + ' / 4', 'Modello ' + b.i + ' / 4');
    setBi($('prPhase'), M.TEXT.phaseDemo, { n: b.i });
    setBi($('prHint'), M.TEXT.hintListen);
  } else if (b.k === 'hum') {
    bi2($('hdrPhase'), '哼鸣 ' + b.i + ' / 4', 'Humming ' + b.i + ' / 4');
    setBi($('prPhase'), M.TEXT.phaseHum, { n: b.i });
    setBi($('prHint'), M.TEXT.hintHum);
  } else {
    bi2($('hdrPhase'), '发音 ' + b.i + ' / 4', 'Pronuncia ' + b.i + ' / 4');
    setBi($('prPhase'), M.TEXT.phaseRead, { n: b.i });
    setBi($('prHint'), M.TEXT.hintRead);
  }
  hideTimer();
  waitBadge(true);
  renderDots();
}

function renderDots() {
  $('dots').innerHTML = BEATS.map((b, i) =>
    '<i class="' + (i < S.bi ? 'done' : (i === S.bi ? 'now' : '')) + '"></i>').join('');
}

/* 一段的执行顺序：
 *   示范段：只在第 1 次前播一条「接下来听到四次示范读音」→ 连续 4 次词语音频（中间不再插提示）
 *   哼/读段：语音「请进行第 N 次哼鸣/发音」→ 15 秒倒计时 */
async function runBeat() {
  const run = ++RUN;
  const b = BEATS[S.bi];
  renderBeat();

  if (b.k === 'demo') {
    /* 四次示范共用一条提示，且只在第一次播放前出现一次 */
    if (b.i === 1) {
      await vo('demo1', run); if (run !== RUN) return;
    }
    waitBadge(false);
    const w = S.words[S.wi];
    await playUrl(aud(w), 1.6, run); if (run !== RUN) return;
    /* 连续播放：中间不留 450ms 停顿，也不再插第 2/3/4 次提示 */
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
  show('s-wordend', true);
  reveal($('wordendBox'), false);
  reveal($('wordendWait'), true);
  const run = ++RUN;
  vo('wordend', run).then(() => {
    if (run !== RUN) return;
    reveal($('wordendWait'), false);
    reveal($('wordendBox'), true);
  });
}

function nextWord() {
  S.wi++;
  S.bi = 0;
  log('next_word');
  show('s-practice');
  runBeat();
}

/* 本词结束页的「试听」：按顺序演示一次 示范音 → 词语音频 → 第一次哼鸣 */
async function trialSeq() {
  const run = ++RUN;
  const w = S.words[S.wi];
  reveal($('wordendBox'), true);
  await vo('demo1', run); if (run !== RUN) return;
  await playUrl(aud(w), 1.6, run); if (run !== RUN) return;
  await wait(400, run); if (run !== RUN) return;
  await vo('hum1', run);
}

function toTrainEnd() {
  hideTimer();
  show('s-trainend', true);
  reveal($('btnTrainDone'), false);
  log('train_end');
  const run = ++RUN;
  vo('trainend', run).then(() => {
    if (run !== RUN) return;
    reveal($('btnTrainDone'), true);
  });
}

/* ================= 完成页 ================= */
function toFinal() {
  show('s-final');
  stopVideo();   /* 训练结束即停录：否则完成页停留期间分片会继续增长，备份进度永远收敛不了 */
  setBi($('finalInst'), M.TEXT.finalInst);
  const vn = M.fileName(S.name, S.group, S.set, 'video') + '.webm';
  txt($('videoName'), vn);
  $('btnParts').onclick = () => vupDownloadParts();
  $('btnResync').onclick = () => vupVerify();
  setTimeout(() => { vupFlush(true); vupRender(); }, 500);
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

  /* 上传入口：单独一个按钮跳转，同时把链接原文摆出来供复制 */
  const up = M.UPLOAD_URL || '';
  txt($('uploadLink'), up);
  $('btnUpload').href = up;
  $('btnCopyLink').onclick = () => copy(up);
  $('btnUpload').onclick = () => { log('upload_open'); };
  $('btnCheckin').onclick = onCheckin;
  txt($('finalId'), '会话 ID / ID sessione: ' + S.sid);
  log('step_final');
  const run = ++RUN;
  /* 两条语音接力：⑱「下载视频 → 重命名 → 发邮件 → 点已完成打卡」 ⑲「本次训练结束，谢谢」 */
  (async () => {
    await vo('final', run); if (run !== RUN) return;
    await wait(500, run); if (run !== RUN) return;
    await vo('end', run);
  })();
}

function onCheckin() {
  if (S.checked) return;
  S.checked = true;
  $('btnCheckin').disabled = true;
  bi2($('btnCheckin'), '打卡已记录', 'Presenza registrata');
  log('checkin');
  pushSession();
  stopVideo();
}

/* ================= 视频云端备份（分片自动上传） ================= */
/* 背景：整段视频 720p 约 60~110 MB，海外学生一次性下载极易中断。
 * 做法：录制时每 30 秒（6 个 5 秒 chunk）打包成一片，串行 POST 到后端、存进老师的 Google Drive。
 * 单片 3~4 MB，失败自动重试 4 次；完成页可核对云端实存片数并补传缺片。 */
const UP_CHUNKS = 6;          /* 每片几个 5 秒 chunk（= 30 秒） */
const UP_RETRY = 4;           /* 单片最多重试次数 */
const VUP = {
  api: '', folder: '', base: '',
  buf: [], queue: [], next: 1, total: 0,
  sent: {}, fail: [], busy: false, bytes: 0, chunkCount: 0, marks: []
};
const pad3 = (n) => ('000' + n).slice(-3);

function vupInit() {
  VUP.api = S.api || '';
  VUP.base = M.fileName(S.name, S.group, S.set, 'video');
  VUP.folder = VUP.base + '_' + (S.date || new Date().toISOString().slice(0, 10));
  VUP.buf = []; VUP.queue = []; VUP.next = 1; VUP.total = 0;
  VUP.sent = {}; VUP.fail = []; VUP.busy = false; VUP.bytes = 0;
  VUP.chunkCount = 0; VUP.marks = [];
  if (S.debug) window.__V8 = { S: S, VUP: VUP, vupTotal: vupTotal };   /* 调试钩子：只在 ?debug=1 时暴露 */
}

function onVideoData(e) {
  if (!e.data || !e.data.size) return;
  S.chunks.push(e.data);
  VUP.buf.push(e.data);
  if (VUP.buf.length >= UP_CHUNKS) vupFlush(false);
  else if (S.vrec && S.vrec.state === 'inactive') vupFlush(true);   /* 停录后的最后一小片 */
}

function vupFlush(force) {
  if (!VUP.buf.length) return;
  if (!force && VUP.buf.length < UP_CHUNKS) return;
  const idx = VUP.next++;
  const blob = new Blob(VUP.buf, { type: 'video/webm' });
  /* 记下这一片对应 S.chunks 的区间：以后补传/分卷下载都按它取，绝不靠"每片 6 个"去推算 */
  VUP.marks.push({ i: idx, from: VUP.chunkCount, to: VUP.chunkCount + VUP.buf.length });
  VUP.chunkCount += VUP.buf.length;
  VUP.buf = [];
  VUP.total = Math.max(VUP.total, idx);
  VUP.queue.push({ i: idx, blob: blob, try: 0 });
  vupPump();
  vupRender();
}

function blobB64(blob) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => { const s = String(fr.result || ''); res(s.slice(s.indexOf(',') + 1)); };
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(blob);
  });
}

function vupSend(job) {
  return blobB64(job.blob).then((b64) => fetch(VUP.api, {
    method: 'POST', mode: 'no-cors',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'upload', folder: VUP.folder, mime: 'video/webm',
      name: VUP.base + '_part' + pad3(job.i) + '.webm',
      data: b64, size: job.blob.size
    })
  })).then(() => true).catch(() => false);
}

function vupPump() {
  if (VUP.busy || !VUP.api) { vupRender(); return; }
  const job = VUP.queue[0];
  if (!job) { vupRender(); return; }
  VUP.busy = true;
  vupSend(job).then((ok) => {
    VUP.busy = false;
    if (ok) {
      VUP.sent[job.i] = job.blob.size;
      VUP.bytes += job.blob.size;
      VUP.queue.shift();
      vupRender();
      vupPump();
    } else {
      job.try += 1;
      if (job.try >= UP_RETRY) {
        VUP.fail.push(job.i);
        VUP.queue.shift();
        vupRender();
        vupPump();
      } else {
        vupRender();
        setTimeout(vupPump, 900 * job.try);
      }
    }
  });
}

function vupTotal() { return Math.max(VUP.total, Math.ceil(S.chunks.length / UP_CHUNKS)); }

function vupRender() {
  const el = $('vUpStat');
  if (!el) return;
  if (!VUP.api) { el.textContent = '未连接后台 · 不上传云端 / Nessun backend'; el.className = 'upstat warn'; return; }
  const total = vupTotal(), done = Object.keys(VUP.sent).length;
  if (!total) { el.textContent = '云端备份：等待录制…'; el.className = 'upstat'; return; }
  if (done >= total) {
    el.textContent = '✓ 已自动备份到老师云端 ' + done + '/' + total + ' 片（' + (VUP.bytes / 1048576).toFixed(1) + ' MB）';
    el.className = 'upstat ok';
    return;
  }
  if (VUP.fail.length) {
    el.textContent = '⚠ 云端已存 ' + done + '/' + total + ' 片，' + VUP.fail.length + ' 片失败 · 点下方「检查云端备份」补传';
    el.className = 'upstat warn';
    return;
  }
  el.textContent = '⏳ 云端备份中 ' + done + '/' + total + ' 片 · 请保持本页打开…';
  el.className = 'upstat';
}

function jsonpVfiles(folder) {
  return new Promise((resolve) => {
    const cb = 'vf_' + Date.now() + '_' + Math.floor(Math.random() * 1e4);
    const sc = document.createElement('script');
    let done = false;
    const fin = (d) => {
      if (done) return; done = true; clearTimeout(tm);
      try { delete window[cb]; } catch (e) { window[cb] = undefined; }
      sc.remove(); resolve(d);
    };
    const tm = setTimeout(() => fin(null), 25000);
    window[cb] = (d) => fin(d || null);
    sc.onerror = () => fin(null);
    sc.src = VUP.api + '?action=vfiles&folder=' + encodeURIComponent(folder) + '&callback=' + cb + '&_=' + Date.now();
    document.body.appendChild(sc);
  });
}

function vupVerify() {
  if (!VUP.api) { toast('未配置后台 / Nessun backend'); return Promise.resolve(false); }
  const total = vupTotal();
  if (!total) { toast('还没有视频 / Nessun video'); return Promise.resolve(false); }
  toast('正在核对云端… / Verifica…');
  return jsonpVfiles(VUP.folder).then((d) => {
    if (!d || !d.ok) { toast('查不到云端备份，请稍后再试 / Riprova'); return false; }
    const have = {};
    (d.parts || []).forEach((n) => { have[n] = 1; });
    VUP.sent = {};
    (d.parts || []).forEach((n) => { VUP.sent[n] = 1; });
    VUP.bytes = Number(d.bytes) || 0;   /* 以云端实际占用为准，避免补传后重复累加 */
    VUP.total = total;
    VUP.fail = [];
    const miss = [];
    for (let i = 1; i <= total; i++) if (!have[i]) miss.push(i);
    if (!miss.length) { vupRender(); toast('云端备份完整 / Backup completo'); return true; }
    let pushed = 0;
    miss.forEach((i) => {
      const mk = VUP.marks.find((m) => m.i === i);
      const seg = mk ? S.chunks.slice(mk.from, mk.to) : S.chunks.slice((i - 1) * UP_CHUNKS, i * UP_CHUNKS);
      if (!seg.length) return;
      VUP.queue.push({ i: i, blob: new Blob(seg, { type: 'video/webm' }), try: 0 });
      pushed++;
    });
    VUP.fail = miss.slice();
    vupRender();
    vupPump();
    toast('正在补传 ' + pushed + ' 片 / Reinvio ' + pushed);
    return false;
  });
}

function vupDownloadParts() {
  stopVideo();
  setTimeout(() => {
    const n = VUP.marks.length || Math.ceil(S.chunks.length / UP_CHUNKS);
    if (!n) { toast('还没有可下载的视频 / Nessun video'); return; }
    const base = M.fileName(S.name, S.group, S.set, 'video');
    toast('共 ' + n + ' 卷，正在逐个下载 / ' + n + ' parti');
    for (let i = 0; i < n; i++) {
      const mk = VUP.marks.find((m) => m.i === i + 1);
      const seg = mk ? S.chunks.slice(mk.from, mk.to) : S.chunks.slice(i * UP_CHUNKS, (i + 1) * UP_CHUNKS);
      if (!seg.length) continue;
      setTimeout(() => download(new Blob(seg, { type: 'video/webm' }), base + '_part' + pad3(i + 1) + '.webm'), i * 1500);
    }
  }, 500);
}

/* ================= 媒体（录像） ================= */
function pickVideoMime() {
  const list = ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm'];
  for (const m of list) if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
  return '';
}
async function startMedia() {
  vupInit();
  const LOWQ = String(Q.get('q') || '').toLowerCase() === 'low';   /* ?q=low：480p/550k 省流量 */
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    video: LOWQ
      ? { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } }
      : { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24 } }
  });
  S.stream = stream;
  const mime = pickVideoMime();
  S.vrec = new MediaRecorder(stream, mime
    ? { mimeType: mime, videoBitsPerSecond: LOWQ ? 550000 : 900000, audioBitsPerSecond: 128000 }
    : { videoBitsPerSecond: LOWQ ? 550000 : 900000 });
  S.vrec.ondataavailable = onVideoData;
  S.vrec.start(5000);
  $('recPill').classList.remove('hidden');
}
function stopVideo() {
  if (S.vrec && S.vrec.state !== 'inactive') { try { S.vrec.stop(); } catch (e) {} }
  const rp = $('recPill'); if (rp) rp.classList.add('hidden');   /* 停录后收掉"录像中"指示 */
  setTimeout(() => vupFlush(true), 800);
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
/* 启动时探一次后端：连不上就在页脚亮红灯，避免「学生做完了、后台没记录」这种哑失败 */
function probeApi(attempt) {
  const retry = attempt || 0;
  const pill = $('apiPill');
  const hint = $('assetHint');
  if (!pill) return;
  if (!S.api) {
    pill.textContent = '未配置后台 / Nessun backend';
    pill.className = 'api-pill bad';
    return;
  }
  pill.textContent = '后台检测中… / Verifica…';
  pill.className = 'api-pill';
  const cb = 'hb_' + Date.now() + '_' + Math.floor(Math.random() * 1e4);
  const sc = document.createElement('script');
  let done = false;
  // GAS 冷启动常需十几秒，20 秒超时 + 失败重试一次，避免把"慢"误判成"断线"
  const TIMEOUT = 20000;
  const fin = (ok, why) => {
    if (done) return;
    done = true;
    clearTimeout(tm);
    try { delete window[cb]; } catch (e) { window[cb] = undefined; }
    sc.remove();
    if (ok) {
      pill.textContent = '后台已连接 / Backend OK';
      pill.className = 'api-pill ok';
      return;
    }
    if (retry === 0) { probeApi(1); return; }   // 第一次失败：重试一次
    // 两次都没回：用中性色提示"较慢"，不吓人；写入走独立通道，记录仍会保存
    pill.textContent = '后台响应较慢 / Backend slow';
    pill.className = 'api-pill';
    if (hint) {
      hint.textContent = '⚠ 后台响应较慢（' + why + '），记录仍会继续保存';
      hint.classList.remove('ok');
    }
  };
  const tm = setTimeout(() => fin(false, '响应超时'), TIMEOUT);
  window[cb] = (d) => fin(!!(d && d.ok), '返回异常');
  sc.onerror = () => fin(false, '脚本加载失败');
  sc.src = S.api + '?action=ping&callback=' + cb + '&_=' + Date.now();
  document.body.appendChild(sc);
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

/* ================= 启动 ================= */
function boot() {
  fit();
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', () => setTimeout(fit, 200));
  txt($('verTag'), M.VERSION + ' · ' + M.voiceName(S.voice) + ' ' + S.voice.toUpperCase() +
    ' · ' + (S.vlang === 'it' ? 'IT' : '中文'));
  S.words = M.wordsOf(S.set);
  $('inDate').value = new Date().toISOString().slice(0, 10);
  show('s-start');

  $('btnSkipBeat').onclick = () => { S.skips++; log('skip_beat'); advance(); };

  $('btnStart').onclick = onStart;
  $('btnPreDone').onclick = () => { log('pre_done'); S.wi = 0; toIntro(); };
  $('btnIntroGo').onclick = () => { log('intro_go'); startTrain(); };
  $('btnNextWord').onclick = nextWord;
  $('btnTrial').onclick = trialSeq;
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
  bi2($('btnStart'), '正在申请摄像头和麦克风…', 'Richiesta di accesso a microfono e videocamera…');
  try {
    await startMedia();
  } catch (e) {
    txt($('startErr'), '没有拿到摄像头/麦克风权限（' + (e && e.name) + '）。请允许权限后刷新页面。 / Permesso negato: consenti l\'accesso e ricarica la pagina.');
    $('btnStart').disabled = false;
    bi2($('btnStart'), '开始', 'Inizia');
    return;
  }
  bi2($('btnStart'), '开始', 'Inizia');
  pushSession();
  log('login');
  probeApi();
  toPre();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

})();
