/* 教师端逻辑：词语表、六套顺序、测试套、保存与链接生成 */
(function () {
'use strict';

const H = window.HumConfig;
const GAS_KEY = 'humming_gas_url';            // 旧缓存，仅作最后兜底
const GAS_KEY_OVERRIDE = 'humming_gas_url_override';  // 教师手动改过的地址
let CFG = H.defaultConfig();
/* 内置地址优先，避免浏览器缓存里残留的旧部署地址把新地址顶掉 */
let GAS_URL = H.DEFAULT_API || localStorage.getItem(GAS_KEY_OVERRIDE) || localStorage.getItem(GAS_KEY) || '';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bi = (zh, it) => '<span class="zh">' + zh + '</span><span class="it">' + it + '</span>';

function toast(msg, ms) {
  const el = $('toast'); el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add('hidden'), ms || 3000);
}

/* ---------- 通信 ---------- */
function gasPost(action, payload) {
  if (!GAS_URL) return Promise.resolve({ ok: false, offline: true });
  return fetch(GAS_URL, {
    method: 'POST', mode: 'no-cors',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(Object.assign({ action: action }, payload || {}))
  }).then(() => ({ ok: true })).catch((e) => ({ ok: false, error: String(e) }));
}
function gasJsonp(params) {
  return new Promise((resolve, reject) => {
    if (!GAS_URL) return reject(new Error('no url'));
    const cb = 'cb_' + Date.now() + '_' + Math.floor(Math.random() * 1e6);
    const q = new URLSearchParams(Object.assign({}, params, { callback: cb }));
    const sc = document.createElement('script');
    const timer = setTimeout(() => { cleanup(); reject(new Error('timeout')); }, 20000);
    function cleanup() { clearTimeout(timer); try { delete window[cb]; } catch (e) { window[cb] = undefined; } if (sc.parentNode) sc.parentNode.removeChild(sc); }
    window[cb] = (d) => { cleanup(); resolve(d); };
    sc.onerror = () => { cleanup(); reject(new Error('network')); };
    sc.src = GAS_URL + '?' + q.toString();
    document.head.appendChild(sc);
  });
}
function setConn(state, text) {
  const el = $('connBadge');
  el.className = 'conn-badge' + (state ? ' ' + state : '');
  el.innerHTML = text;
}

/* ---------- 词语表 ---------- */
function wordRow(w, i, kind) {
  const audio = kind === 'test'
    ? '<td><input class="w-audio" type="text" value="' + esc(w.audio) + '" placeholder="audio/test/01.wav"></td>'
    : '<td><input class="w-audio-f" type="text" value="' + esc(w.audioF) + '" placeholder="audio/f/01.mp3"></td>' +
      '<td><input class="w-audio-m" type="text" value="' + esc(w.audioM) + '" placeholder="audio/m/01.mp3"></td>';
  return '<tr data-i="' + i + '">' +
    '<td><input class="w-id" type="number" value="' + w.id + '"></td>' +
    '<td><input class="w-text" type="text" value="' + esc(w.text) + '"></td>' +
    '<td><input class="w-pinyin" type="text" value="' + esc(w.pinyin) + '"></td>' +
    '<td><input class="w-it" type="text" value="' + esc(w.it) + '"></td>' +
    audio +
    '</tr>';
}

function renderWords() {
  $('wordRows').innerHTML = CFG.words.map((w, i) => wordRow(w, i, 'formal')).join('');
  $('testWordRows').innerHTML = CFG.testWords.map((w, i) => wordRow(w, i, 'test')).join('');
  updateAudioWarn();
}

function updateAudioWarn() {
  const pick = (sel) => Array.from(document.querySelectorAll(sel));
  const f = pick('#wordRows .w-audio-f'), m = pick('#wordRows .w-audio-m'), t = pick('#testWordRows .w-audio');
  const missF = f.length ? f.filter((i) => !i.value.trim()).length : CFG.words.filter((w) => !w.audioF && !w.audio).length;
  const missM = m.length ? m.filter((i) => !i.value.trim()).length : CFG.words.filter((w) => !w.audioM && !w.audio).length;
  const missT = t.length ? t.filter((i) => !i.value.trim()).length : CFG.testWords.filter((w) => !w.audio).length;
  const el = $('audioWarn');
  if (!missF && !missM && !missT) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.innerHTML = bi(
    '示范音缺失：女声 ' + missF + ' 个、男声 ' + missM + ' 个、测试 ' + missT + ' 个。缺的词会用浏览器机器朗读顶替（音质不适合声调判断）。',
    'Audio mancante: ' + missF + ' femminile, ' + missM + ' maschile, ' + missT + ' di prova. Per le parole mancanti si usa la voce sintetica del browser.'
  );
}

function collectWords(rowsId, target, kind) {
  const rows = Array.from(document.querySelectorAll('#' + rowsId + ' tr'));
  return rows.map((tr, i) => {
    const w = {
      id: Number(tr.querySelector('.w-id').value) || (i + 1),
      text: tr.querySelector('.w-text').value.trim(),
      pinyin: tr.querySelector('.w-pinyin').value.trim(),
      it: tr.querySelector('.w-it').value.trim(),
      image: (target && target[i] ? target[i].image : '') || ''
    };
    if (kind === 'test') {
      w.audio = tr.querySelector('.w-audio').value.trim();
      w.audioF = ''; w.audioM = '';
    } else {
      w.audioF = tr.querySelector('.w-audio-f').value.trim();
      w.audioM = tr.querySelector('.w-audio-m').value.trim();
      w.audio = '';
    }
    return w;
  }).filter((w) => w.text);
}

function refreshCfgFromInputs() {
  CFG.words = collectWords('wordRows', CFG.words, 'formal');
  CFG.testWords = collectWords('testWordRows', CFG.testWords, 'test');
  document.querySelectorAll('.set-editor').forEach((el, i) => {
    const target = i === H.TEST_INDEX ? CFG.testSet : CFG.sets[i];
    const words = i === H.TEST_INDEX ? CFG.testWords : CFG.words;
    H.PHASES.forEach((p) => {
      const inp = el.querySelector('.set-input[data-phase="' + p + '"]');
      if (inp) target[p] = H.parseOrderText(inp.value, words);
    });
  });
}

/* ---------- 六套顺序（每套前测/训练/后测三份） ---------- */
function renderSets() {
  const items = CFG.sets.map((s, i) => ({ set: s, i: i }))
    .concat([{ set: CFG.testSet, i: H.TEST_INDEX }]);
  $('setEditors').innerHTML = items.map(({ set, i }) => {
    const isTest = i === H.TEST_INDEX;
    const label = isTest ? '测试 / TEST' : 'T' + (i + 1);
    const voice = isTest ? '4 词试跑' : (set.voice === 'male' ? '男声 / voce maschile' : '女声 / voce femminile');
    const rows = H.PHASES.map((p) =>
      '<div class="ord-row">' +
        '<span class="ord-label">' + H.PHASE_LABEL[p] + '</span>' +
        '<input class="set-input" data-phase="' + p + '" type="text" value="' + esc((set[p] || []).join(',')) + '">' +
        '<span class="ord-state">—</span>' +
      '</div>').join('');
    return '<div class="set-editor" data-i="' + i + '">' +
      '<div class="set-head"><span><b>' + label + '</b> · ' + voice + '</span>' +
      '<span class="set-state">—</span></div>' +
      rows +
      '<div class="set-preview"></div></div>';
  }).join('');
  updateSetPreviews();
}

function checkOrder(order, words) {
  if (!order.length) return { ok: false, msg: '空 / vuoto' };
  const invalid = order.filter((id) => !words.some((x) => x.id === id));
  const seen = {}; const dup = [];
  order.forEach((id) => { if (seen[id]) dup.push(id); seen[id] = 1; });
  const missing = words.filter((x) => !seen[x.id]).map((x) => x.id);
  if (invalid.length) return { ok: false, msg: '无效 ' + invalid.join(',') };
  if (dup.length) return { ok: false, msg: '重复 ' + dup.join(',') };
  if (missing.length) return { ok: false, msg: '缺 ' + missing.length + ' 个' };
  return { ok: true };
}

function updateSetPreviews() {
  document.querySelectorAll('.set-editor').forEach((el, i) => {
    const words = i === H.TEST_INDEX ? CFG.testWords : CFG.words;
    let badCount = 0;
    let trainNames = [];

    H.PHASES.forEach((p) => {
      const inp = el.querySelector('.set-input[data-phase="' + p + '"]');
      if (!inp) return;
      const order = H.parseOrderText(inp.value, words);
      const v = checkOrder(order, words);
      const badge = el.querySelector('.ord-row .set-input[data-phase="' + p + '"]')
        ? inp.parentElement.querySelector('.ord-state') : null;
      if (badge) {
        if (v.ok) { badge.className = 'ord-state ok'; badge.textContent = '完整 ' + order.length; }
        else { badge.className = 'ord-state bad'; badge.textContent = v.msg; badCount++; }
      }
      if (p === 'train') {
        trainNames = order.map((id) => { const w = words.find((x) => x.id === id); return w ? w.text : '?'; });
      }
    });

    const badge = el.querySelector('.set-state');
    if (badCount) { badge.className = 'set-state bad'; badge.textContent = badCount + ' 处不完整'; }
    else { badge.className = 'set-state ok'; badge.textContent = '三种顺序都完整'; }

    el.querySelector('.set-preview').innerHTML = '<span class="tiny">训练顺序：</span>' + trainNames.slice(0, 16).join(' · ');
  });
}

/* ---------- 设置 ---------- */
function fillSettings() {
  $('tGasUrl').value = GAS_URL;
  $('tEmail').value = CFG.email || '';
  $('tCycles').value = CFG.cycles;
  $('tDemoPlays').value = CFG.demoPlays;
}
function collectSettings() {
  CFG.email = $('tEmail').value.trim();
  CFG.cycles = Math.max(1, Number($('tCycles').value) || 4);
  CFG.demoPlays = Math.max(1, Number($('tDemoPlays').value) || 4);
}

/* ---------- 链接 ---------- */
function makeLinks() {
  refreshCfgFromInputs();
  collectSettings();
  CFG = H.normalizeConfig(CFG);
  if (!GAS_URL) {
    $('linkList').innerHTML = '<div class="err">' + bi('请先填写并测试 Apps Script 网址，否则学生端读不到词表。', 'Inserisci prima l\'URL di Apps Script.') + '</div>';
    return;
  }
  const base = location.origin + location.pathname.replace(/teacher\.html$/i, 'index.html');
  const all = [0, 1, 2, 3, 4, 5, H.TEST_INDEX];
  $('linkList').innerHTML = all.map((i) => {
    const isTest = i === H.TEST_INDEX;
    const vb = H.validateBlock(CFG, i);
    const url = isTest
      ? base + '?api=' + encodeURIComponent(GAS_URL) + '&order=test&set=test'
      : base + '?api=' + encodeURIComponent(GAS_URL) + '&order=' + (i + 1);
    const warn = vb.ok ? ''
      : ' <span class="set-state bad">' + vb.bad.map((x) => H.PHASE_LABEL[x.phase] + ' ' + x.v.msg).join(' / ') + '</span>';
    const label = isTest ? '测试 / TEST (4 词)' : 'T' + (i + 1) + ' · ' + (CFG.sets[i].voice === 'male' ? '男声' : '女声');
    const n = H.setWords(CFG, i, 'train').length;
    return '<div class="link-row"><div class="link-label">' + label + ' <span class="tiny">(' + n + ' 词)</span>' + warn + '</div>' +
      '<input class="link-input" readonly value="' + esc(url) + '">' +
      '<button class="btn copy-btn" data-url="' + esc(url) + '">复制 / Copia</button></div>';
  }).join('');
  Array.from(document.querySelectorAll('.copy-btn')).forEach((b) => {
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.dataset.url); toast('已复制 / Copiato'); }
      catch (e) { b.previousElementSibling.select(); document.execCommand('copy'); toast('已复制 / Copiato'); }
    };
  });
}

/* ---------- 启动 ---------- */
function boot() {
  fillSettings();
  renderWords();
  renderSets();

  // tabs
  document.querySelectorAll('.tab').forEach((t) => {
    t.onclick = () => {
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === t));
      document.querySelectorAll('.tabpane').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + t.dataset.tab));
    };
  });

  $('tGasUrl').onchange = () => {
    GAS_URL = $('tGasUrl').value.trim();
    try {
      localStorage.setItem(GAS_KEY_OVERRIDE, GAS_URL);
      localStorage.removeItem(GAS_KEY);
    } catch (e) {}
  };
  $('tEmail').oninput = () => { CFG.email = $('tEmail').value.trim(); };
  $('tCycles').oninput = () => { CFG.cycles = Math.max(1, Number($('tCycles').value) || 4); };
  $('tDemoPlays').oninput = () => { CFG.demoPlays = Math.max(1, Number($('tDemoPlays').value) || 4); };

  $('btnAddWord').onclick = () => {
    refreshCfgFromInputs();
    CFG.words.push({ id: CFG.words.length + 1, text: '', pinyin: '', it: '', image: '', audio: '', audioF: '', audioM: '' });
    renderWords();
  };

  $('wordRows').oninput = updateAudioWarn;
  $('testWordRows').oninput = updateAudioWarn;
  $('setEditors').oninput = updateSetPreviews;

  $('btnFillNatural').onclick = () => {
    refreshCfgFromInputs();
    document.querySelectorAll('.set-editor').forEach((el, i) => {
      const words = i === H.TEST_INDEX ? CFG.testWords : CFG.words;
      el.querySelectorAll('.set-input').forEach((input) => {
        if (input.value.trim()) return;
        input.value = words.map((w) => w.id).join(',');
      });
    });
    updateSetPreviews();
    toast('已填充空白顺序 / Campi vuoti riempiti');
  };

  $('btnResetOrders').onclick = () => {
    if (!confirm('确定把六套顺序恢复成《词语顺序表》里的默认值？/ Ripristinare gli ordini predefiniti?')) return;
    const d = H.defaultConfig();
    CFG.sets = d.sets;
    CFG.testSet = d.testSet;
    renderSets();
    toast('已恢复默认 / Ripristinato');
  };

  $('btnBulkImport').onclick = () => {
    refreshCfgFromInputs();
    const lines = $('bulkOrders').value.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!lines.length) { toast('请先粘贴顺序 / Incolla gli ordini'); return; }
    const editors = Array.from(document.querySelectorAll('.set-editor'));
    if (lines.length === 18) {
      /* 18 行 = 6 套 × 3（前测/训练/后测，顺序固定） */
      let k = 0;
      editors.forEach((el) => {
        H.PHASES.forEach((p) => {
          el.querySelector('.set-input[data-phase="' + p + '"]').value = lines[k++] || '';
        });
      });
      updateSetPreviews();
      toast('已导入 18 行（每套前测/训练/后测）/ Importate 18 righe');
      return;
    }
    /* 其他情况：一行一套，只填训练顺序 */
    editors.forEach((el, i) => {
      if (i >= lines.length) return;
      el.querySelector('.set-input[data-phase="train"]').value = lines[i];
    });
    updateSetPreviews();
    toast('已导入 ' + lines.length + ' 行到训练顺序 / Importate ' + lines.length + ' righe (train)');
  };

  $('btnTestConn').onclick = async () => {
    $('tGasUrl').onchange();
    $('tConnResult').innerHTML = bi('正在连接…', 'Connessione…');
    try {
      const r = await gasJsonp({ action: 'ping' });
      if (r && r.ok) {
        setConn('ok', '已连接 / Connesso');
        $('tConnResult').innerHTML = bi('连接成功，后端可用。', 'Connessione riuscita.');
      } else {
        setConn('warn', '异常 / Errore');
        $('tConnResult').innerHTML = bi('返回异常：' + JSON.stringify(r), 'Risposta: ' + JSON.stringify(r));
      }
    } catch (e) {
      setConn('warn', '未连接 / Non connesso');
      $('tConnResult').innerHTML = bi('连不上。检查网址是否以 /exec 结尾、部署权限是否设为"任何人"。', 'Impossibile connettersi: controlla che l\'URL finisca con /exec e che l\'accesso sia "Chiunque".');
    }
  };

  $('btnInitSheet').onclick = async () => {
    await gasPost('init', {});
    toast('已发送初始化请求 / Richiesta inviata');
    $('tConnResult').innerHTML = bi('已请求初始化：去 Google 云端硬盘看是否出现"汉语哼鸣采集数据"表格。', 'Richiesta inviata: controlla il foglio "汉语哼鸣采集数据" su Drive.');
  };

  $('btnLoadConfig').onclick = async () => {
    $('tGasUrl').onchange();
    $('tConnResult').innerHTML = bi('正在读取云端设置…', 'Caricamento…');
    try {
      const r = await gasJsonp({ action: 'getConfig' });
      if (r && r.config && r.config.words) {
        CFG = H.normalizeConfig(r.config);
        fillSettings(); renderWords(); renderSets();
        setConn('ok', '已连接 / Connesso');
        $('tConnResult').innerHTML = bi('已读取云端设置（' + CFG.words.length + ' 词 / ' + CFG.sets.length + ' 套）。', 'Impostazioni caricate.');
      } else {
        $('tConnResult').innerHTML = bi('云端还没有保存过设置，先用默认值。', 'Nessuna impostazione salvata: uso i valori predefiniti.');
      }
    } catch (e) {
      $('tConnResult').innerHTML = bi('读取失败，可能是网址或权限问题。', 'Caricamento fallito.');
    }
  };

  $('btnSaveConfig').onclick = async () => {
    refreshCfgFromInputs();
    collectSettings();
    CFG = H.normalizeConfig(CFG);
    const bad = [0, 1, 2, 3, 4, 5, H.TEST_INDEX].filter((i) => !H.validateBlock(CFG, i).ok).length;
    $('tSaveResult').innerHTML = bi('正在保存…', 'Salvataggio…');
    const r = await gasPost('saveConfig', { config: CFG, pass: $('tPass').value });
    try { localStorage.setItem('humming_config_backup', JSON.stringify(CFG)); } catch (e) {}
    if (r.offline) {
      $('tSaveResult').innerHTML = bi('未连接云端，只存到了本机浏览器。', 'Solo locale: cloud non connesso.');
      toast('仅保存本机 / Solo locale');
      return;
    }
    // 回读校验
    let verified = false;
    try {
      const back = await gasJsonp({ action: 'getConfig' });
      if (back && back.config) {
        const c = H.normalizeConfig(back.config);
        verified = (c.email === CFG.email) &&
          H.PHASES.every((p) => c.sets[0][p].join(',') === CFG.sets[0][p].join(','));
      }
    } catch (e) {}
    $('tSaveResult').innerHTML = bi(
      (verified ? '已保存并回读校验通过。' : '已提交（回读校验没成功，可能刚写入有延迟，刷新后再点"读取云端设置"确认）。') +
      (bad ? '另有 ' + bad + ' 套顺序还不完整。' : ''),
      verified ? 'Salvato e verificato.' : 'Inviato (verifica in sospeso).'
    );
    toast(verified ? '已保存并校验 / Salvato' : '已提交 / Inviato');
  };

  $('btnExport').onclick = () => {
    refreshCfgFromInputs();
    collectSettings();
    const blob = new Blob([JSON.stringify(H.normalizeConfig(CFG), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'humming-config.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };

  $('btnMakeLinks').onclick = makeLinks;

  // 启动时尝试读取云端
  if (GAS_URL) {
    gasJsonp({ action: 'getConfig' }).then((r) => {
      if (r && r.config && r.config.words) {
        CFG = H.normalizeConfig(r.config);
        fillSettings(); renderWords(); renderSets();
        setConn('ok', '已连接 / Connesso');
      }
    }).catch(() => setConn('warn', '未连接 / Non connesso'));
  } else {
    setConn('warn', '未连接 / Non connesso');
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

})();
