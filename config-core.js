/* 共享配置核心：教师端与学生端共用，保证词表与顺序解析一致 */
(function (global) {
  'use strict';

  const DEFAULT_RULE = '{编号}_{姓名}_{阶段}_{词语}_{词序}_{循环}_{次数}_{时间}';

  /* 已部署的 Apps Script 后端地址（教师端会自动预填，学生链接里也会带上）*/
  const DEFAULT_API = 'https://script.google.com/macros/s/AKfycbww6M2rHGRzQWAiyi32ebaRDwI_hPZzJwChZ8eo-PvkeSw-JiEEJ6tW7q8mRBzagO9RTw/exec';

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

  function cloneWords(list) {
    return list.map((w) => ({ id: Number(w.id), text: String(w.text || ''), pinyin: String(w.pinyin || ''), it: String(w.it || ''), image: String(w.image || ''), audio: String(w.audio || '') }));
  }

  function emptySets(words) {
    return [1, 2, 3, 4, 5, 6].map((n) => ({
      id: n, name: '第' + n + '套 / Set ' + n,
      order: n === 1 ? words.map((w) => Number(w.id)) : []
    }));
  }

  function defaultConfig() {
    const words = cloneWords(DEFAULT_WORDS);
    return {
      version: 2,
      email: '',
      cycles: 4,
      demoPlays: 4,
      rule: DEFAULT_RULE,
      words: words,
      sets: emptySets(words)
    };
  }

  function normalizeOrder(order) {
    if (!Array.isArray(order)) return [];
    return order.map((x) => Number(x)).filter((x) => isFinite(x) && x > 0);
  }

  function normalizeConfig(c) {
    const d = defaultConfig();
    if (!c || typeof c !== 'object') return d;

    // 兼容第一版配置（testWords / trainWords）
    let words = Array.isArray(c.words) ? c.words : null;
    if (!words) {
      const pool = [];
      const seen = {};
      (Array.isArray(c.trainWords) ? c.trainWords : []).concat(Array.isArray(c.testWords) ? c.testWords : []).forEach((w) => {
        const key = String(w && (w.zh || w.text) || '');
        if (key && !seen[key]) { seen[key] = 1; pool.push({ id: pool.length + 1, text: key, pinyin: '', it: (w && w.it) || '', image: (w && w.image) || '', audio: (w && w.audio) || '' }); }
      });
      words = pool.length ? pool : d.words;
    }
    words = cloneWords(words).filter((w) => w.text);

    let sets = Array.isArray(c.sets) && c.sets.length ? c.sets.map((s, i) => ({
      id: Number(s.id) || i + 1,
      name: s.name || ('第' + (Number(s.id) || i + 1) + '套'),
      order: normalizeOrder(s.order)
    })) : null;
    if (!sets) {
      sets = emptySets(words);
      if (Array.isArray(c.trainWords) && c.trainWords.length) {
        sets[0].order = words.map((w) => w.id);
      }
    }
    while (sets.length < 6) sets.push({ id: sets.length + 1, name: '第' + (sets.length + 1) + '套', order: [] });
    sets = sets.slice(0, 6);

    return {
      version: 2,
      email: String(c.email || ''),
      cycles: Math.max(1, Math.min(20, Number(c.cycles) || 4)),
      demoPlays: Math.max(1, Math.min(20, Number(c.demoPlays) || 4)),
      rule: String(c.rule || DEFAULT_RULE),
      words: words.length ? words : d.words,
      sets: sets
    };
  }

  function validateSet(config, setIndex) {
    const set = config.sets[setIndex];
    if (!set) return { ok: false, msg: '找不到这一套 / Set non trovato' };
    if (!set.order.length) return { ok: false, msg: '这一套还没有设置词语顺序 / Ordine non ancora impostato' };
    const ids = config.words.map((w) => w.id);
    const used = {};
    for (const id of set.order) {
      if (!ids.includes(id)) return { ok: false, msg: '顺序里出现了不存在的词语编号 ' + id + ' / ID inesistente: ' + id };
      if (used[id]) return { ok: false, msg: '编号 ' + id + ' 重复出现 / ID duplicato: ' + id };
      used[id] = 1;
    }
    const missing = ids.filter((id) => !used[id]);
    if (missing.length) return { ok: false, msg: '还缺少词语编号：' + missing.join('、') + ' / ID mancanti: ' + missing.join(', ') };
    return { ok: true };
  }

  function setWords(config, setIndex) {
    const set = config.sets[setIndex];
    if (!set) return [];
    const byId = {};
    config.words.forEach((w) => { byId[w.id] = w; });
    return set.order.map((id) => byId[id]).filter(Boolean);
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

  global.HumConfig = {
    DEFAULT_RULE, DEFAULT_API, DEFAULT_WORDS, defaultConfig, normalizeConfig,
    validateSet, setWords, parseOrderText, cloneWords
  };
})(window);
