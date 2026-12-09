/**
 * 汉语哼鸣语音练习采集系统 — Google Apps Script 后端
 * ============================================================
 * 部署步骤（只需做一次）：
 * 1. 打开 https://script.google.com ，新建项目，把本文件内容全部粘贴进去。
 * 2. 点"部署"→"新建部署"→ 类型选"Web 应用"：
 *      执行身份：我（me）
 *      有权访问者：任何人（Anyone）
 *    部署后复制 Web 应用网址（形如 https://script.google.com/macros/s/xxxx/exec）。
 * 3. 把网址填到 teacher.html（教师端）里，点"测试连接"，再点"初始化表格"。
 * 4. 首次运行时 Google 会要求授权，用自己的账号同意即可。
 *
 * 数据存到哪里：
 *   - 脚本会自动新建一个 Google 表格"汉语哼鸣采集数据"，含 3 个工作表：
 *     会话 / 行为日志 / 设置。
 *   - 在云端硬盘新建总文件夹"汉语哼鸣录音"，每位学生一个子文件夹（按姓名）。
 *
 * 注意：本脚本以"我"的身份执行，学生不需要谷歌账号。
 */

var PROP_SHEET = 'HUMMING_SHEET_ID';
var PROP_FOLDER = 'HUMMING_FOLDER_ID';

var HEAD_SESSION = ['会话ID', '姓名', '日期', '组别', '套号', '登录时间', '第一步', '第二步', '第三步', '第四步', '第五步', '打卡时间', '结束时间', '总时长毫秒', '离开次数', '离开总毫秒'];
var HEAD_LOG = ['时间戳', '会话ID', '姓名', '日期', '组别', '套号', '事件', '步骤', '词语', '循环', '次数', '说明', '页面可见', '已用毫秒'];

function doGet(e) {
  var p = e && e.parameter ? e.parameter : {};
  var action = p.action || '';
  var cb = /^[A-Za-z0-9_]+$/.test(p.callback || '') ? p.callback : 'callback';
  var data;
  try {
    if (action === 'ping') {
      data = { ok: true, msg: 'connected', time: new Date().toISOString() };
    } else if (action === 'selftest') {
      /* 诊断：真的往「行为日志」写一行，再把写入前后的行数报出来。
       * 用 GET 是为了让浏览器能读到返回值（学生端写入用的是 POST，读不到响应）。 */
      var ssT = getSheet();
      var shT = getSub('行为日志', HEAD_LOG);
      var before = Math.max(0, shT.getLastRow() - 1);
      appendLog({ ts: new Date().toISOString(), event: 'selftest_write', detail: '自检页手动写入', visible: '是' });
      var after = Math.max(0, shT.getLastRow() - 1);
      data = {
        ok: true, sheetName: ssT.getName(), sheetId: ssT.getId(), sheetUrl: ssT.getUrl(),
        before: before, after: after, wrote: after > before, time: new Date().toISOString()
      };
    } else if (action === 'listbooks') {
      /* 诊断：列出云端硬盘里名字含「哼鸣」的 Google 表格（不含回收站） */
      var it = DriveApp.searchFiles('mimeType = "application/vnd.google-apps.spreadsheet" and trashed = false');
      var books = [], guard = 0;
      while (it.hasNext() && guard < 200) {
        guard++;
        var f = it.next();
        var nm = f.getName();
        if (nm.indexOf('哼鸣') !== -1) books.push({ id: f.getId(), name: nm, url: f.getUrl() });
      }
      data = {
        ok: true, books: books,
        boundSheetId: PropertiesService.getScriptProperties().getProperty(PROP_SHEET) || ''
      };
    } else if (action === 'bind') {
      /* 把脚本改绑到指定表格：?action=bind&sheet=<表格ID> 或 ?action=bind&sheet=auto
       * auto = 自动挑名字里带「采集数据1」的表；找不到就挑第一张含「哼鸣」的 */
      var target = String(p.sheet || '').trim();
      var props3 = PropertiesService.getScriptProperties();
      if (target === 'auto') {
        var it3 = DriveApp.searchFiles('mimeType = "application/vnd.google-apps.spreadsheet" and trashed = false');
        var hit1 = null, hitAny = null, g3 = 0;
        while (it3.hasNext() && g3 < 200) {
          g3++;
          var f3 = it3.next(), n3 = f3.getName();
          if (!hit1 && n3.indexOf('采集数据1') !== -1) hit1 = f3;
          if (!hitAny && n3.indexOf('哼鸣') !== -1) hitAny = f3;
        }
        target = (hit1 || hitAny) ? (hit1 || hitAny).getId() : '';
      }
      if (!target) {
        data = { ok: false, msg: '没找到目标表格；请用 ?action=bind&sheet=<表格ID> 明确指定' };
      } else {
        var ssB = SpreadsheetApp.openById(target);
        props3.setProperty(PROP_SHEET, target);
        initSheets();
        var shLog = ssB.getSheetByName('行为日志');
        var shSes = ssB.getSheetByName('会话');
        data = {
          ok: true, sheetName: ssB.getName(), sheetId: target, sheetUrl: ssB.getUrl(),
          logRows: shLog ? Math.max(0, shLog.getLastRow() - 1) : 0,
          sessionRows: shSes ? Math.max(0, shSes.getLastRow() - 1) : 0,
          msg: '已改绑，之后的写入都会进这张表'
        };
      }
    } else if (action === 'getConfig') {
      data = { ok: true, config: readConfig() };
    } else if (action === 'whoami') {
      /* 诊断：返回当前脚本绑定的表格名称/ID/工作表清单；只读，不会新建表格 */
      var props = PropertiesService.getScriptProperties();
      var sid = props.getProperty(PROP_SHEET) || '';
      data = { ok: true, boundSheetId: sid, folderId: props.getProperty(PROP_FOLDER) || '' };
      if (sid) {
        try {
          var ss = SpreadsheetApp.openById(sid);
          data.sheetName = ss.getName();
          data.sheetUrl = ss.getUrl();
          data.sheets = ss.getSheets().map(function (x) { return x.getName(); });
          data.lastRows = {};
          for (var i = 0; i < ss.getSheets().length; i++) {
            var sh = ss.getSheets()[i];
            data.lastRows[sh.getName()] = Math.max(0, sh.getLastRow() - 1);
          }
          var logSh = ss.getSheetByName('行为日志');
          if (logSh && logSh.getLastRow() > 1) {
            data.lastLogAt = String(logSh.getRange(logSh.getLastRow(), 1).getValue());
            data.lastLogEvent = String(logSh.getRange(logSh.getLastRow(), 7).getValue());
          }
        } catch (err) {
          data.error = String(err && err.message || err);
        }
      } else {
        data.hint = '脚本属性里没有 HUMMING_SHEET_ID：下次写入会自动新建一个叫「汉语哼鸣采集数据」的表格';
      }
      try { data.bound = !!SpreadsheetApp.getActiveSpreadsheet(); } catch (e2) { data.bound = false; }
      data.serverTime = new Date().toISOString();
      data.scriptId = ScriptApp.getScriptId();
    } else {
      data = { ok: false, msg: 'unknown action' };
    }
  } catch (err) {
    data = { ok: false, msg: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(cb + '(' + JSON.stringify(data) + ')')
    .setMimeType(ContentService.MimeType.JAVASCRIPT);
}

function doPost(e) {
  var payload = {};
  try { payload = JSON.parse(e && e.postData ? e.postData.contents : '{}'); } catch (err) { payload = {}; }
  var action = payload.action || '';
  try {
    if (action === 'init') initSheets();
    else if (action === 'log') appendLog(payload.record || {});
    else if (action === 'session') upsertSession(payload.row || {});
    else if (action === 'upload') saveAudio(payload);
    else if (action === 'saveConfig') {
      if (checkPass(payload.pass)) writeConfig(payload.config || {});
      else appendLog({ ts: new Date().toISOString(), event: 'save_rejected', detail: 'wrong passcode' });
    }
  } catch (err) {
    try { appendLog({ ts: new Date().toISOString(), event: 'server_error', detail: action + ': ' + (err && err.message || err) }); } catch (ignore) {}
  }
  return ContentService.createTextOutput('ok');
}

/* ---------- 教师口令 ---------- */
// 默认口令 humming2026；可在 项目设置 → 脚本属性 里新增 TEACHER_PASS 改成自己的。
function checkPass(pass) {
  var props = PropertiesService.getScriptProperties();
  var expect = props.getProperty('TEACHER_PASS');
  if (!expect) {
    expect = 'humming2026';
    props.setProperty('TEACHER_PASS', expect);
  }
  return String(pass || '') === String(expect);
}

/* ---------- 表格基础 ---------- */
function getSheet() {
  var props = PropertiesService.getScriptProperties();

  /* 1) 脚本属性里明确指定的表格（教师端可以手动指定；指向已删除的表就丢弃） */
  var id = props.getProperty(PROP_SHEET);
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (e) { props.deleteProperty(PROP_SHEET); }
  }

  /* 2) 如果这个 Apps Script 是「绑定在某张表格里」的（表格 → 扩展程序 → Apps Script），
   *    优先写回它自己所在的那张表。否则会悄悄新建一张空表，数据就"不见了"。 */
  try {
    var active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) { props.setProperty(PROP_SHEET, active.getId()); return active; }
  } catch (e) { /* 独立脚本会抛错，忽略 */ }

  /* 3) 独立脚本又没有绑定时，才兜底新建 */
  var ss = SpreadsheetApp.create('汉语哼鸣采集数据');
  props.setProperty(PROP_SHEET, ss.getId());
  return ss;
}

// 取工作表；缺少的列自动补到表头末尾（兼容旧版表格）
function getSub(name, headers) {
  var ss = getSheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sh.setFrozenRows(1);
    return sh;
  }
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var current = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v); });
  var missing = [];
  for (var i = 0; i < headers.length; i++) {
    if (current.indexOf(headers[i]) === -1) missing.push(headers[i]);
  }
  if (missing.length) {
    sh.getRange(1, current.length + 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
  }
  return sh;
}

// 按表头名写一行，列顺序变化也不会错位
function appendByHeader(sh, obj) {
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v).trim(); });
  var row = head.map(function (h) { return obj[h] !== undefined ? obj[h] : ''; });
  sh.appendRow(row);
}

function initSheets() {
  getSub('会话', HEAD_SESSION);
  getSub('行为日志', HEAD_LOG);
  getSub('设置', ['键', '值']);
  ensureFolder();
}

/* ---------- 日志 ---------- */
// 前端可能用中文或英文字段名，两种都认
function pick(o, keys) {
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k];
  }
  return '';
}

function appendLog(r) {
  var sh = getSub('行为日志', HEAD_LOG);
  appendByHeader(sh, {
    '时间戳': pick(r, ['时间戳', 'ts', 'time']) || new Date().toISOString(),
    '会话ID': pick(r, ['会话ID', 'sessionId', 'session']),
    '姓名': pick(r, ['姓名', 'name']),
    '日期': pick(r, ['日期', 'date']),
    '组别': pick(r, ['组别', 'group']),
    '套号': pick(r, ['套号', 'set']),
    '事件': pick(r, ['事件', 'event']),
    '步骤': pick(r, ['步骤', 'step']),
    '词语': pick(r, ['词语', 'word']),
    '循环': pick(r, ['循环', 'cycle']),
    '次数': pick(r, ['次数', 'attempt']),
    '说明': pick(r, ['说明', '顺序', 'detail']),
    '页面可见': pick(r, ['页面可见', 'visible']),
    '已用毫秒': pick(r, ['已用毫秒', 'elapsedMs'])
  });
}

function upsertSession(r) {
  var sessionId = pick(r, ['会话ID', 'sessionId', 'session']);
  if (!sessionId) return;
  var sh = getSub('会话', HEAD_SESSION);
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var data = sh.getDataRange().getValues();
  var rowIdx = -1;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(sessionId)) { rowIdx = i + 1; break; }
  }
  var head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v).trim(); });
  var values = {
    '会话ID': sessionId,
    '姓名': pick(r, ['姓名', 'name']),
    '日期': pick(r, ['日期', 'date']),
    '组别': pick(r, ['组别', 'group']),
    '套号': pick(r, ['套号', 'set']),
    '登录时间': pick(r, ['登录时间', 'loginTime']),
    '第一步': pick(r, ['第一步', 'step1']),
    '第二步': pick(r, ['第二步', 'step2']),
    '第三步': pick(r, ['第三步', 'step3']),
    '第四步': pick(r, ['第四步', 'step4']),
    '第五步': pick(r, ['第五步', 'step5']),
    '打卡时间': pick(r, ['打卡时间', 'checkin']),
    '结束时间': pick(r, ['结束时间', 'endTime']),
    '总时长毫秒': pick(r, ['总时长毫秒', 'totalMs']),
    '离开次数': pick(r, ['离开次数', 'hiddenCount']),
    '离开总毫秒': pick(r, ['离开总毫秒', 'hiddenMs'])
  };
  var row = head.map(function (h) { return values[h] !== undefined ? values[h] : ''; });
  if (rowIdx > 0) sh.getRange(rowIdx, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
}

/* ---------- 设置 ---------- */
function readConfig() {
  var sh = getSub('设置', ['键', '值']);
  var data = sh.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === 'config') {
      try { return JSON.parse(String(data[i][1])); } catch (e) { return {}; }
    }
  }
  return {};
}

function writeConfig(cfg) {
  var sh = getSub('设置', ['键', '值']);
  var data = sh.getDataRange().getValues();
  var rowIdx = -1;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === 'config') { rowIdx = i + 1; break; }
  }
  var json = JSON.stringify(cfg);
  if (rowIdx > 0) sh.getRange(rowIdx, 2).setValue(json);
  else sh.appendRow(['config', json]);
  if (json.length > 45000) {
    appendLog({ ts: new Date().toISOString(), event: 'config_too_large', detail: String(json.length) });
  }
}

/* ---------- 云端硬盘 ---------- */
function ensureFolder() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(PROP_FOLDER);
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { props.deleteProperty(PROP_FOLDER); }
  }
  var folders = DriveApp.getFoldersByName('汉语哼鸣录音');
  var root = folders.hasNext() ? folders.next() : DriveApp.createFolder('汉语哼鸣录音');
  props.setProperty(PROP_FOLDER, root.getId());
  return root;
}

function saveAudio(payload) {
  var folderName = String(payload.folder || 'unknown').replace(/[\\/:*?"<>|]/g, '_');
  var fileName = String(payload.name || 'audio.webm').replace(/[\\/:*?"<>|]/g, '_');
  var root = ensureFolder();
  var subs = root.getFoldersByName(folderName);
  var studentFolder = subs.hasNext() ? subs.next() : root.createFolder(folderName);
  var bytes = Utilities.base64Decode(String(payload.data || ''));
  var blob = Utilities.newBlob(bytes, payload.mime || 'audio/webm', fileName);
  studentFolder.createFile(blob);
}
