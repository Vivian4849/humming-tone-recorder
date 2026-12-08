/* 教师端逻辑：词语表、六套顺序、保存与链接生成 */
(function () {
'use strict';

const H = window.HumConfig;
const GAS_KEY = 'humming_gas_url';
let CFG = H.defaultConfig();
let GAS_URL = localStorage.getItem(GAS_KEY) || H.DEFAULT_API || '';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bi = (zh, it) => '<span class="zh">' + zh + '</span><span class="it">' + it + '</span>';

function toast(msg, ms) {
  const el = $('toast'); el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add('hidden'), ms || 3200);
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
  const el = $('connBadge'); el.className = 'conn-badge' + (state ? ' ' + state : ''); el.innerHTML = text;
}

/* ---------- 词语表 ---------- */
function renderWords() {
  $('wordRows').innerHTML = CFG.words.map((w, i) =>
    '<tr data-i="' + i + '">' +
    '<td><input class="w-id" type="number" value="' + w.id + '"></td>' +
    '<td><input class="w-text" type="text" value="' + esc(w.text) + '"></td>' +
    '<td><input class="w-pinyin" type="text" value="' + esc(w.pinyin) + '"></td>' +
    '<td><input class="w-it" type="text" value="' + esc(w.it) + '"></td>' +
    '<td><input class="w-image" type="text" value="' + esc(w.image) + '" placeholder="https://…"></td>' +
    '<td><input class="w-audio" type="text" value="' + esc(w.audio) + '" placeholder="https://…"></td>' +
    '</tr>').join('');
}
function collectWords() {
  const rows = Array.from(document.querySelectorAll('#wordRows tr'));
  return rows.map((tr, i) => ({
    id: Number(tr.querySelector('.w-id').value) || (i + 1),
    text: tr.querySelector('.w-text').value.trim(),
    pinyin: tr.querySelector('.w-pinyin').value.trim(),
    it: tr.querySelector('.w-it').value.trim(),
    image: tr.querySelector('.w-image').value.trim(),
    audio: tr.querySelector('.w-audio').value.trim()
  })).filter((w) => w.text);
}

/* ---------- 六套顺序 ---------- */
function renderSets() {
  $('setEditors').innerHTML = CFG.sets.map((s, i) =>
    '<div class="set-editor" data-i="' + i + '">' +
    '<div class="set-head"><strong>第 ' + (i + 1) + ' 套</strong><span class="set-state" id="setState' + i + '"></span></div>' +
    '<input class="set-input" type="text" value="' + esc(s.order.join(',')) + '" placeholder="例如：1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16">' +
    '<div class="set-preview" id="setPreview' + i + '"></div>' +
    '</div>').join('');
  updateSetPreviews();
}
function refreshCfgFromInputs() {
  CFG.words = collectWords();
  CFG.sets = Array.from(document.querySelectorAll('.set-editor')).map((el, i) => ({
    id: i + 1,
    name: '第' + (i + 1) + '套',
    order: H.parseOrderText(el.querySelector('.set-input').value, CFG.words)
  }));
}
function updateSetPreviews() {
  const words = collectWords();
  const byId = {};
  words.forEach((w) => { byId[w.id] = w; });
  Array.from(document.querySelectorAll('.set-editor')).forEach((el, i) => {
    const order = H.parseOrderText(el.querySelector('.set-input').value, words);
    const missing = words.filter((w) => !order.includes(w.id)).map((w) => w.id);
    const dup = order.filter((id, idx) => order.indexOf(id) !== idx);
    let state = '', cls = '';
    if (!order.length) { state = '未设置 / Non impostato'; cls = 'bad'; }
    else if (missing.length) { state = '缺 ' + missing.length + ' 个编号 / Mancano ' + missing.length; cls = 'bad'; }
    else if (dup.length) { state = '有重复 / Duplicati'; cls = 'bad'; }
    else if (order.length !== words.length) { state = '数量不符 / Numero errato'; cls = 'bad'; }
    else { state = '完整 / Completo'; cls = 'ok'; }
    const badge = $('setState' + i);
    if (badge) { badge.textContent = state; badge.className = 'set-state ' + cls; }
    const preview = $('setPreview' + i);
    if (preview) {
      const seq = order.map((id) => (byId[id] ? byId[id].text : '?' + id));
      preview.innerHTML = seq.length ? bi('顺序：' + seq.join(' → '), 'Ordine: ' + seq.join(' → ')) : '';
    }
  });
}

/* ---------- 设置 ---------- */
function fillSettings() {
  $('tEmail').value = CFG.email || '';
  $('tCycles').value = CFG.cycles;
  $('tDemoPlays').value = CFG.demoPlays;
  $('tRule').value = CFG.rule;
}
function collectSettings() {
  CFG.email = $('tEmail').value.trim();
  CFG.cycles = Math.max(1, Math.min(20, Number($('tCycles').value) || 4));
  CFG.demoPlays = Math.max(1, Math.min(20, Number($('tDemoPlays').value) || 4));
  CFG.rule = $('tRule').value.trim() || H.DEFAULT_RULE;
}

/* ---------- 链接 ---------- */
function makeLinks() {
  refreshCfgFromInputs();
  collectSettings();
  CFG = H.normalizeConfig(CFG);
  if (!GAS_URL) {
    $('linkList').innerHTML = '<div class="err">' + bi('请先填写并测试 Apps Script 网址，否则学生端读不到词表。', 'Inserisci e testa prima l\'URL di Apps Script.') + '</div>';
    return;
  }
  const base = location.origin + location.pathname.replace(/teacher\.html$/i, 'index.html');
  $('linkList').innerHTML = CFG.sets.map((s, i) => {
    const v = H.validateSet(CFG, i);
    const url = base + '?api=' + encodeURIComponent(GAS_URL) + '&set=' + (i + 1);
    const warn = v.ok ? '' : ' <span class="set-state bad">顺序未完成 / Ordine incompleto</span>';
    return '<div class="link-row"><div class="link-label">第 ' + (i + 1) + ' 套 / Set ' + (i + 1) + warn + '</div>' +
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

/* ---------- 事件 ---------- */
document.querySelectorAll('.tab').forEach((t) => {
  t.onclick = () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.remove('on'));
    document.querySelectorAll('.tabpane').forEach((x) => x.classList.remove('active'));
    t.classList.add('on');
    $('tab-' + t.dataset.tab).classList.add('active');
  };
});

$('wordRows').addEventListener('input', () => { updateSetPreviews(); });

$('btnAddWord').onclick = () => {
  CFG.words = collectWords();
  const nextId = CFG.words.reduce((m, w) => Math.max(m, w.id), 0) + 1;
  CFG.words.push({ id: nextId, text: '', pinyin: '', it: '', image: '', audio: '' });
  renderWords();
  updateSetPreviews();
};

$('setEditors').addEventListener('input', (e) => {
  if (e.target.classList.contains('set-input')) updateSetPreviews();
});

$('btnFillNatural').onclick = () => {
  const words = collectWords();
  document.querySelectorAll('.set-editor').forEach((el, i) => {
    const input = el.querySelector('.set-input');
    if (!input.value.trim()) input.value = words.map((w) => w.id).join(',');
  });
  updateSetPreviews();
  toast('已用编号原顺序填充空白的套 / Set vuoti riempiti con ordine naturale');
};

$('btnBulkImport').onclick = () => {
  const words = collectWords();
  const lines = $('bulkOrders').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) { toast('请先粘贴六行顺序 / Incolla prima le sei righe'); return; }
  const editors = Array.from(document.querySelectorAll('.set-editor'));
  lines.slice(0, 6).forEach((line, i) => {
    const order = H.parseOrderText(line, words);
    if (order.length && editors[i]) editors[i].querySelector('.set-input').value = order.join(',');
  });
  updateSetPreviews();
  toast('已导入 ' + Math.min(lines.length, 6) + ' 套 / Importati ' + Math.min(lines.length, 6) + ' set');
};

$('btnTestConn').onclick = async () => {
  const u = $('tGasUrl').value.trim();
  if (!u) { $('tConnResult').innerHTML = bi('请先填写网址。', 'Inserisci prima l\'URL.'); return; }
  GAS_URL = u; localStorage.setItem(GAS_KEY, u);
  $('tConnResult').innerHTML = bi('测试中…', 'Test in corso…');
  try {
    const r = await gasJsonp({ action: 'ping' });
    if (!r || !r.ok) throw new Error('bad');
    setConn('ok', '已连接 / Connesso');
    $('tConnResult').innerHTML = bi('连接成功。', 'Connessione riuscita.');
  } catch (e) {
    setConn('warn', '未连接 / Non connesso');
    $('tConnResult').innerHTML = bi('连接失败：检查网址是否为"任何人可访问"的 Web 应用。', 'Connessione non riuscita: verifica che l\'app Web sia accessibile a "chiunque".');
  }
};

$('btnInitSheet').onclick = async () => {
  if (!GAS_URL) { toast('请先测试连接 / Prima testa la connessione'); return; }
  await gasPost('init', {});
  $('tConnResult').innerHTML = bi('已发送初始化请求：脚本会自动建好三个工作表，稍等几秒后到表格里确认。', 'Richiesta inviata: il foglio verrà creato automaticamente.');
};

$('btnLoadConfig').onclick = async () => {
  if (!GAS_URL) { toast('请先测试连接 / Prima testa la connessione'); return; }
  try {
    const r = await gasJsonp({ action: 'getConfig' });
    if (r && r.config && r.config.words) {
      CFG = H.normalizeConfig(r.config);
      renderWords(); renderSets(); fillSettings();
      $('tConnResult').innerHTML = bi('已读取云端设置。', 'Impostazioni caricate dal cloud.');
    } else {
      $('tConnResult').innerHTML = bi('云端还没有保存过设置。', 'Nessuna impostazione salvata nel cloud.');
    }
  } catch (e) {
    $('tConnResult').innerHTML = bi('读取失败。', 'Caricamento non riuscito.');
  }
};

$('btnSaveConfig').onclick = async () => {
  refreshCfgFromInputs();
  collectSettings();
  CFG = H.normalizeConfig(CFG);
  const bad = CFG.sets.map((s, i) => H.validateSet(CFG, i)).filter((v) => !v.ok).length;
  const r = await gasPost('saveConfig', { config: CFG, pass: $('tPass').value.trim() });
  localStorage.setItem('humming_config_backup', JSON.stringify(CFG));
  if (r.offline) {
    $('tSaveResult').innerHTML = bi('未连接云端，只保存到了本机浏览器。', 'Senza cloud: salvato solo localmente.');
    toast('未连接云端，仅保存本机 / Solo locale');
    return;
  }
  $('tSaveResult').innerHTML = bi('正在回读校验…', 'Verifica in corso…');
  setTimeout(async () => {
    try {
      const chk = await gasJsonp({ action: 'getConfig' });
      const got = chk && chk.config && chk.config.words ? chk.config.words.length : 0;
      const ok = got === CFG.words.length;
      $('tSaveResult').innerHTML = bi(
        (ok ? '已保存并校验通过：云端有 ' + got + ' 个词。' : '保存后回读到 ' + got + ' 个词，与本地 ' + CFG.words.length + ' 不一致，请再保存一次。') + (bad ? '（有 ' + bad + ' 套顺序还不完整）' : ''),
        (ok ? 'Salvato e verificato: ' + got + ' parole nel cloud.' : 'Riletti ' + got + ' parole, attesi ' + CFG.words.length + '. Riprova a salvare.') + (bad ? ' (' + bad + ' set incompleti)' : '')
      );
    } catch (e) {
      $('tSaveResult').innerHTML = bi('已发送保存请求，但回读失败（可能是网络或部署权限）。', 'Richiesta inviata, ma verifica non riuscita.');
    }
  }, 1500);
};

$('btnExport').onclick = () => {
  refreshCfgFromInputs(); collectSettings();
  const blob = new Blob([JSON.stringify(CFG, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'humming-config-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
};

$('btnMakeLinks').onclick = makeLinks;

/* ---------- 启动 ---------- */
function boot() {
  $('tGasUrl').value = GAS_URL;
  const backup = localStorage.getItem('humming_config_backup');
  if (backup) { try { CFG = H.normalizeConfig(JSON.parse(backup)); } catch (e) {} }
  renderWords(); renderSets(); fillSettings();
  if (GAS_URL) {
    setConn('ok', '已连接 / Connesso');
    if (!backup) {
      gasJsonp({ action: 'getConfig' }).then((r) => {
        if (r && r.config && r.config.words) {
          CFG = H.normalizeConfig(r.config);
          renderWords(); renderSets(); fillSettings();
        }
      }).catch(() => setConn('warn', '未连接 / Non connesso'));
    }
  } else {
    setConn('warn', '未连接 / Non connesso');
  }
}
boot();
})();
