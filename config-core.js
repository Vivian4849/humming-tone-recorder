/* 共享配置核心：教师端与学生端共用，保证词表与顺序解析一致
 * 每套含三种顺序：pre（前测）/ train（训练，第 3-4 步）/ post（后测）
 * 数据来源：《词语顺序表》Toneviz 汉语声调训练，18 种排列两两不同
 */
(function (global) {
  'use strict';

  const DEFAULT_RULE = '{姓名}_{组别}_{T编号}_{Pre/Post}';

  /* 已部署的 Apps Script 后端地址（教师端会自动预填，学生链接里也会带上）*/
  const DEFAULT_API = 'https://script.google.com/macros/s/AKfycbxRrGt0e6YyAai9TDsG-1DsHIPUHJnI6QspaMqutNNe845663nyjB1dTiTNkf_yGxwL-w/exec';

  /* 学生最后一页显示的收件邮箱（云端配置里留空时用这个） */
  const DEFAULT_EMAIL = 'xiangling.jiang01@unipa.it';

  const DEFAULT_WORDS = [
    { id: 1, text: '飞机', pinyin: 'fei ji', it: 'aereo' },
    { id: 2, text: '中国', pinyin: 'zhong guo', it: 'Cina' },
    { id: 3, text: '中午', pinyin: 'zhong wu', it: 'mezzogiorno' },
    { id: 4, text: '医院', pinyin: 'yi yuan', it: 'ospedale' },
    { id: 5, text: '明天', pinyin: 'ming tian', it: 'domani' },
    { id: 6, text: '同学', pinyin: 'tong xue', it: 'compagno di classe' },
    { id: 7, text: '苹果', pinyin: 'ping guo', it: 'mela' },
    { id: 8, text: '学校', pinyin: 'xue xiao', it: 'scuola' },
    { id: 9, text: '老师', pinyin: 'lao shi', it: 'insegnante' },
    { id: 10, text: '女儿', pinyin: 'nü er', it: 'figlia' },
    { id: 11, text: '水果', pinyin: 'shui guo', it: 'frutta' },
    { id: 12, text: '米饭', pinyin: 'mi fan', it: 'riso' },
    { id: 13, text: '睡衣', pinyin: 'shui yi', it: 'pigiama' },
    { id: 14, text: '大人', pinyin: 'da ren', it: 'adulto' },
    { id: 15, text: '电脑', pinyin: 'dian nao', it: 'computer' },
    { id: 16, text: '电视', pinyin: 'dian shi', it: 'televisione' }
  ];

  /* 测试套 4 词（?order=test 试跑用），训练顺序固定 1→4 */
  const DEFAULT_TEST_WORDS = [
    { id: 1, text: '妈妈', pinyin: 'ma ma', it: 'mamma' },
    { id: 2, text: '骑马', pinyin: 'qi ma', it: 'cavalcare un cavallo' },
    { id: 3, text: '马慢', pinyin: 'ma man', it: 'il cavallo è lento' },
    { id: 4, text: '骂马', pinyin: 'ma ma', it: 'sgridare il cavallo' }
  ];

  /* 内置示范音：按编号一一对应 audio/f/01.mp3 … audio/m/16.mp3（男女声各一套）
     来源：终稿素材_F / 终稿素材_M（正式训练录音源文件）
     测试套：audio/test/01.wav … 04.wav（妈妈 / 骑马 / 马慢 / 骂马）
     用相对路径，页面部署在哪个域名下都能读到。 */
  DEFAULT_WORDS.forEach((w) => {
    const k = ('0' + w.id).slice(-2);
    w.audioF = 'audio/f/' + k + '.mp3';
    w.audioM = 'audio/m/' + k + '.mp3';
  });
  DEFAULT_TEST_WORDS.forEach((w) => {
    w.audio = 'audio/test/' + ('0' + w.id).slice(-2) + '.wav';
  });

  /* 六套三种顺序，逐字抄自《词语顺序表》第三节「每套三种顺序明细」 */
  const DEFAULT_ORDERS = [
    { /* T1 女声 */
      pre:   [14, 13, 10, 11, 7, 8, 9, 16, 12, 6, 4, 2, 15, 5, 1, 3],
      train: [1, 8, 11, 16, 9, 15, 5, 4, 6, 3, 13, 7, 10, 12, 2, 14],
      post:  [2, 14, 13, 9, 8, 12, 11, 15, 1, 4, 7, 5, 16, 6, 3, 10]
    },
    { /* T2 男声 */
      pre:   [14, 3, 9, 5, 11, 8, 16, 12, 6, 1, 10, 15, 2, 13, 4, 7],
      train: [3, 16, 1, 15, 10, 13, 9, 5, 6, 4, 14, 7, 11, 2, 8, 12],
      post:  [2, 4, 6, 13, 10, 5, 3, 7, 1, 12, 15, 16, 11, 9, 14, 8]
    },
    { /* T3 女声 */
      pre:   [8, 13, 11, 7, 9, 16, 12, 10, 14, 2, 6, 15, 3, 4, 1, 5],
      train: [1, 16, 3, 6, 14, 5, 7, 13, 12, 4, 10, 8, 2, 11, 9, 15],
      post:  [3, 11, 12, 7, 13, 14, 6, 9, 10, 2, 15, 16, 5, 4, 8, 1]
    },
    { /* T4 男声 */
      pre:   [3, 4, 12, 1, 8, 6, 15, 10, 7, 14, 11, 2, 13, 16, 9, 5],
      train: [10, 11, 8, 9, 3, 6, 16, 15, 2, 5, 13, 14, 4, 12, 7, 1],
      post:  [3, 6, 11, 16, 1, 15, 5, 10, 4, 13, 9, 14, 12, 8, 7, 2]
    },
    { /* T5 女声 */
      pre:   [4, 3, 10, 12, 16, 11, 15, 9, 8, 2, 5, 1, 6, 14, 7, 13],
      train: [3, 14, 1, 12, 13, 16, 6, 8, 2, 11, 5, 10, 7, 9, 15, 4],
      post:  [9, 5, 14, 11, 2, 3, 10, 12, 7, 6, 1, 8, 4, 15, 16, 13]
    },
    { /* T6 男声 */
      pre:   [9, 15, 12, 6, 1, 14, 2, 11, 4, 5, 16, 3, 13, 7, 10, 8],
      train: [13, 10, 8, 12, 3, 9, 5, 6, 2, 11, 14, 16, 7, 15, 4, 1],
      post:  [5, 2, 8, 9, 16, 11, 12, 4, 3, 10, 13, 15, 6, 1, 14, 7]
    }
  ];

  const TEST_ORDERS = { pre: [1, 2, 3, 4], train: [1, 2, 3, 4], post: [1, 2, 3, 4] };

  const TEST_INDEX = 6;
  const PHASES = ['pre', 'train', 'post'];

  function cloneWords(list) {
    return (list || []).map((w) => ({
      id: Number(w.id), text: String(w.text || ''), pinyin: String(w.pinyin || ''),
      it: String(w.it || ''), image: String(w.image || ''),
      audio: String(w.audio || ''),
      audioF: String(w.audioF || ''), audioM: String(w.audioM || '')
    }));
  }

  /* 云端旧配置里没有 audioF/audioM：按词语文字对上默认表，把内置音频补回去 */
  function fillAudio(words, defaults) {
    (words || []).forEach((w) => {
      const d = (defaults || []).find((x) => String(x.text).trim() === String(w.text).trim());
      if (!d) return;
      if (!w.audioF && d.audioF) w.audioF = d.audioF;
      if (!w.audioM && d.audioM) w.audioM = d.audioM;
      if (!w.audio && d.audio) w.audio = d.audio;
    });
  }

  /* 按这一套的示范声取对应音频；voice='test' 用测试套音频 */
  function resolveAudio(w, voice) {
    if (!w) return '';
    if (voice === 'test') return w.audio || w.audioF || '';
    if (voice === 'male') return w.audioM || w.audio || '';
    return w.audioF || w.audio || '';
  }

  function defaultConfig() {
    return {
      version: 4,
      email: DEFAULT_EMAIL,
      cycles: 4,
      demoPlays: 4,
      rule: DEFAULT_RULE,
      words: cloneWords(DEFAULT_WORDS),
      testWords: cloneWords(DEFAULT_TEST_WORDS),
      sets: [1, 2, 3, 4, 5, 6].map((n) => ({
        id: n,
        name: 'T' + n,
        voice: n % 2 ? 'female' : 'male',
        pre: DEFAULT_ORDERS[n - 1].pre.slice(),
        train: DEFAULT_ORDERS[n - 1].train.slice(),
        post: DEFAULT_ORDERS[n - 1].post.slice()
      })),
      testSet: {
        id: 'test', name: 'TEST', voice: 'test',
        pre: TEST_ORDERS.pre.slice(), train: TEST_ORDERS.train.slice(), post: TEST_ORDERS.post.slice()
      }
    };
  }

  function normalizeOrder(order) {
    if (!Array.isArray(order)) return [];
    return order.map((x) => Number(x)).filter((x) => isFinite(x) && x > 0);
  }

  /* 兼容旧结构：单个 order 字段 → 三种顺序共用 */
  function pickOrders(src) {
    const legacy = normalizeOrder(src.order);
    const out = {};
    PHASES.forEach((p) => {
      const v = normalizeOrder(src[p]);
      out[p] = v.length ? v : legacy.slice();
    });
    return out;
  }

  function sameWords(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    return a.every((w, i) => Number(w.id) === Number(b[i].id) && String(w.text) === String(b[i].text));
  }

  function normalizeConfig(c) {
    const d = defaultConfig();
    if (!c || typeof c !== 'object') return d;

    // 兼容第一版（testWords/trainWords 混在一起）
    let words = Array.isArray(c.words) && c.words.length ? cloneWords(c.words) : null;
    if (!words && Array.isArray(c.trainWords)) words = cloneWords(c.trainWords);
    if (!words) words = d.words;

    const testWords = Array.isArray(c.testWords) && c.testWords.length
      ? cloneWords(c.testWords) : d.testWords;

    /* 旧配置没有 audioF/audioM 时，按词名补回内置示范音 */
    fillAudio(words, d.words);
    fillAudio(testWords, d.testWords);

    const wordsAreDefault = sameWords(words, d.words);
    const testAreDefault = sameWords(testWords, d.testWords);

    /* v4 起每套存 three orders。更早的版本只有一份 order（=训练顺序），
       若词表仍是默认 16 词，直接升级成《词语顺序表》的三份顺序，
       否则会让前测/后测错用训练顺序。 */
    const legacy = !(Number(c.version) >= 4);

    let sets;
    if (Array.isArray(c.sets) && c.sets.length) {
      sets = [1, 2, 3, 4, 5, 6].map((n, i) => {
        const src = c.sets[i] || {};
        const o = (legacy && wordsAreDefault)
          ? { pre: d.sets[i].pre.slice(), train: d.sets[i].train.slice(), post: d.sets[i].post.slice() }
          : pickOrders(src);
        return {
          id: n,
          name: 'T' + n,
          voice: src.voice || (n % 2 ? 'female' : 'male'),
          pre: o.pre, train: o.train, post: o.post
        };
      });
    } else {
      // 没有顺序信息时：只有词表仍是默认 16 词才套用默认六套，否则留空等教师填
      sets = [1, 2, 3, 4, 5, 6].map((n, i) => {
        const src = wordsAreDefault ? d.sets[i] : { pre: [], train: [], post: [] };
        return {
          id: n, name: 'T' + n, voice: n % 2 ? 'female' : 'male',
          pre: src.pre.slice(), train: src.train.slice(), post: src.post.slice()
        };
      });
    }

    let testSet;
    if (c.testSet && typeof c.testSet === 'object') {
      const o = (legacy && testAreDefault) ? TEST_ORDERS : pickOrders(c.testSet);
      testSet = { id: 'test', name: 'TEST', voice: 'test', pre: o.pre.slice(), train: o.train.slice(), post: o.post.slice() };
    } else {
      const src = testAreDefault ? TEST_ORDERS : { pre: [], train: [], post: [] };
      testSet = { id: 'test', name: 'TEST', voice: 'test', pre: src.pre.slice(), train: src.train.slice(), post: src.post.slice() };
    }

    return {
      version: 4,
      email: String(c.email || DEFAULT_EMAIL),
      cycles: Math.max(1, Number(c.cycles) || d.cycles),
      demoPlays: Math.max(1, Number(c.demoPlays) || d.demoPlays),
      rule: String(c.rule || DEFAULT_RULE),
      words: words,
      testWords: testWords,
      sets: sets,
      testSet: testSet
    };
  }

  /* ---------- 套的取用（0-5 正式，6 测试） ---------- */
  function setAt(cfg, i) { return i === TEST_INDEX ? cfg.testSet : cfg.sets[i]; }
  function wordsOf(cfg, i) { return i === TEST_INDEX ? cfg.testWords : cfg.words; }
  function setLabel(cfg, i) { return i === TEST_INDEX ? 'TEST' : 'T' + (i + 1); }
  function voiceOf(cfg, i) { const s = setAt(cfg, i); return s && s.voice ? s.voice : 'female'; }

  function orderOf(cfg, i, phase) {
    const set = setAt(cfg, i);
    if (!set) return [];
    return (set[phase || 'train'] || []).slice();
  }

  /* phase: 'pre' | 'train' | 'post'，默认 train */
  function setWords(cfg, i, phase) {
    const ph = PHASES.indexOf(phase) >= 0 ? phase : 'train';
    const order = orderOf(cfg, i, ph);
    const byId = {};
    wordsOf(cfg, i).forEach((w) => { byId[w.id] = w; });
    return order.map((id) => byId[id]).filter(Boolean);
  }

  /* 校验单一阶段 */
  function validateSet(cfg, i, phase) {
    const ph = PHASES.indexOf(phase) >= 0 ? phase : 'train';
    const set = setAt(cfg, i);
    if (!set) return { ok: false, msg: '套不存在' };
    const words = wordsOf(cfg, i);
    const order = set[ph] || [];
    if (!order.length) return { ok: false, msg: '顺序为空 / vuoto' };
    const valid = {};
    words.forEach((w) => { valid[w.id] = true; });
    const seen = {};
    const dup = [];
    const bad = [];
    order.forEach((id) => {
      if (!valid[id]) bad.push(id);
      if (seen[id]) dup.push(id);
      seen[id] = true;
    });
    const missing = words.filter((w) => !seen[w.id]).map((w) => w.id);
    if (bad.length) return { ok: false, msg: '含不存在的编号：' + bad.join(',') };
    if (dup.length) return { ok: false, msg: '有重复编号：' + dup.join(',') };
    if (missing.length) return { ok: false, msg: '缺 ' + missing.length + ' 个编号：' + missing.join(',') };
    return { ok: true };
  }

  /* 校验一套的三个阶段 */
  function validateBlock(cfg, i) {
    const bad = PHASES.map((p) => ({ phase: p, v: validateSet(cfg, i, p) })).filter((x) => !x.v.ok);
    return { ok: bad.length === 0, bad: bad };
  }

  function parseOrderText(text, words) {
    const raw = String(text || '').trim();
    if (!raw) return [];
    const tokens = raw.split(/[,，;；\s]+/).filter(Boolean);
    const byText = {};
    (words || []).forEach((w) => { byText[String(w.text).trim()] = Number(w.id); });
    const out = [];
    for (const t of tokens) {
      const n = Number(t);
      if (isFinite(n) && n > 0) { out.push(n); continue; }
      const hit = byText[t] || byText[t.replace(/[^\u4e00-\u9fa5]/g, '')];
      if (hit) out.push(hit);
    }
    return out;
  }

  /* ---------- 文件名 ---------- */
  function safeName(s) {
    return String(s == null ? '' : s).trim().replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '');
  }
  function tLabel(i) { return i === TEST_INDEX ? 'TEST' : 'T' + (i + 1); }
  function fileName(name, group, i, kind) {
    const n = safeName(name) || '未命名';
    const g = safeName(group) || '无组别';
    const t = tLabel(i);
    if (kind === 'humming') return n + '_' + g + '_Humming_' + t;
    if (kind === 'pre') return n + '_' + g + '_' + t + '_Pre';
    if (kind === 'post') return n + '_' + g + '_' + t + '_Post';
    if (kind === 'video') return n + '_' + g + '_' + t + '_Video';
    return n + '_' + g + '_' + t;
  }

  const PHASE_LABEL = { pre: '前测', train: '训练', post: '后测' };

  global.HumConfig = {
    DEFAULT_RULE, DEFAULT_API, DEFAULT_EMAIL, DEFAULT_WORDS, DEFAULT_TEST_WORDS, DEFAULT_ORDERS,
    TEST_ORDERS, TEST_INDEX, PHASES, PHASE_LABEL,
    defaultConfig, normalizeConfig, validateSet, validateBlock, setWords, orderOf,
    parseOrderText, cloneWords, setAt, wordsOf, setLabel, voiceOf, fileName, tLabel, safeName,
    resolveAudio, fillAudio
  };
})(window);
