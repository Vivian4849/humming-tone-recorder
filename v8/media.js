/* v8 素材与文案清单（所有外部素材只在这里登记，换素材不用改流程代码）
 * 路径约定：
 *   词语示范音  assets/audio/words/<编号>.mp3     测试套 t01–t04
 *   词语图片    assets/img/<编号>.png              缺省则显示虚线占位框
 *   指导语      assets/audio/vo/<键名>.mp3
 */
(function (global) {
  'use strict';

  const VERSION = 'v8';
  const API = 'https://script.google.com/macros/s/AKfycbxRrGt0e6YyAai9TDsG-1DsHIPUHJnI6QspaMqutNNe845663nyjB1dTiTNkf_yGxwL-w/exec';
  const EMAIL = 'xiangling.jiang01@unipa.it';

  /* 正式 16 词（拼音带声调；it 为意大利语释义，lang=zh 时隐藏） */
  const WORDS = [
    { id: 1,  text: '飞机', pinyin: 'fēi jī',     it: 'aereo' },
    { id: 2,  text: '中国', pinyin: 'zhōng guó',  it: 'Cina' },
    { id: 3,  text: '中午', pinyin: 'zhōng wǔ',   it: 'mezzogiorno' },
    { id: 4,  text: '医院', pinyin: 'yī yuàn',    it: 'ospedale' },
    { id: 5,  text: '明天', pinyin: 'míng tiān',  it: 'domani' },
    { id: 6,  text: '同学', pinyin: 'tóng xué',   it: 'compagno di classe' },
    { id: 7,  text: '苹果', pinyin: 'píng guǒ',   it: 'mela' },
    { id: 8,  text: '学校', pinyin: 'xué xiào',   it: 'scuola' },
    { id: 9,  text: '老师', pinyin: 'lǎo shī',    it: 'insegnante' },
    { id: 10, text: '女儿', pinyin: 'nǚ ér',      it: 'figlia' },
    { id: 11, text: '水果', pinyin: 'shuǐ guǒ',   it: 'frutta' },
    { id: 12, text: '米饭', pinyin: 'mǐ fàn',     it: 'riso' },
    { id: 13, text: '睡衣', pinyin: 'shuì yī',    it: 'pigiama' },
    { id: 14, text: '大人', pinyin: 'dà rén',     it: 'adulto' },
    { id: 15, text: '电脑', pinyin: 'diàn nǎo',   it: 'computer' },
    { id: 16, text: '电视', pinyin: 'diàn shì',   it: 'televisione' }
  ];

  /* 测试套 4 词（框架默认用它） */
  const TEST_WORDS = [
    { id: 1, text: '妈妈', pinyin: 'mā ma',  it: 'mamma',                    tag: 't01' },
    { id: 2, text: '骑马', pinyin: 'qí mǎ',  it: 'cavalcare un cavallo',     tag: 't02' },
    { id: 3, text: '马慢', pinyin: 'mǎ màn', it: 'il cavallo è lento',       tag: 't03' },
    { id: 4, text: '骂马', pinyin: 'mà mǎ',  it: 'sgridare il cavallo',      tag: 't04' }
  ];

  function attach(list, prefix) {
    list.forEach((w) => {
      const k = w.tag || ('0' + w.id).slice(-2);
      w.img = 'assets/img/' + k + '.png';
      w.audio = 'assets/audio/words/' + k + '.mp3';
    });
    return list;
  }
  attach(WORDS, '');
  attach(TEST_WORDS, '');

  /* 六套训练顺序（与《词语顺序表》Toneviz 一致；本版先用 T1 的 16 词顺序） */
  const ORDERS = [
    [1, 8, 11, 16, 9, 15, 5, 4, 6, 3, 13, 7, 10, 12, 2, 14],
    [3, 16, 1, 15, 10, 13, 9, 5, 6, 4, 14, 7, 11, 2, 8, 12],
    [1, 16, 3, 6, 14, 5, 7, 13, 12, 4, 10, 8, 2, 11, 9, 15],
    [10, 11, 8, 9, 3, 6, 16, 15, 2, 5, 13, 14, 4, 12, 7, 1],
    [3, 14, 1, 12, 13, 16, 6, 8, 2, 11, 5, 10, 7, 9, 15, 4],
    [13, 10, 8, 12, 3, 9, 5, 6, 2, 11, 14, 16, 7, 15, 4, 1]
  ];

  /* 指导语：file 为真实素材路径，dur 为预计时长（秒，素材缺失时用它兜底推进流程） */
  const VO = {
    pre: {
      file: 'assets/audio/vo/pre.mp3', dur: 26,
      zh: '请大家朗读下面的词语，用手机自带录音设备进行录音，完成之后将录音文件按照要求命名并保存在手机上。',
      it: 'Leggi le parole qui sotto e registra con il registratore del telefono; poi salva il file con il nome indicato.'
    },
    demo4: {
      file: 'assets/audio/vo/demo4.mp3', dur: 9,
      zh: '请大家收听这个词语的朗读示范音，你们将听到四次朗读。',
      it: 'Ascolta il modello di questa parola: lo sentirai quattro volte.'
    },
    intro: {
      file: 'assets/audio/vo/intro.mp3', dur: 38,
      zh: '接下来我们将进行哼鸣和发音练习。在听到词语之后，你们会有 15 秒的时间进行声调的哼鸣，和 15 秒的发音；倒计时会显示在画面的右上方。倒计时结束之前，你们需要进行两次哼鸣和两次发音。每一轮我都会有单独的语音提示。在我说开始之前，请不要进行任何操作。',
      it: 'Ora iniziamo l\'esercizio di humming e pronuncia: dopo aver ascoltato la parola avrai 15 secondi per il humming del tono e 15 secondi per la pronuncia. Il conto alla rovescia è in alto a destra. Prima che dica «iniziamo», non fare nulla.'
    },
    listen: {
      file: 'assets/audio/vo/listen.mp3', dur: 3,
      zh: '请听示范音。', it: 'Ascolta il modello.'
    },
    hum1: { file: 'assets/audio/vo/hum1.mp3', dur: 3, zh: '请进行第一次哼鸣。', it: 'Primo humming.' },
    hum2: { file: 'assets/audio/vo/hum2.mp3', dur: 3, zh: '请进行第二次哼鸣。', it: 'Secondo humming.' },
    hum3: { file: 'assets/audio/vo/hum3.mp3', dur: 3, zh: '请进行第三次哼鸣。', it: 'Terzo humming.' },
    hum4: { file: 'assets/audio/vo/hum4.mp3', dur: 3, zh: '请进行第四次哼鸣。', it: 'Quarto humming.' },
    read1: { file: 'assets/audio/vo/read1.mp3', dur: 3, zh: '请进行第一次发音。', it: 'Prima pronuncia.' },
    read2: { file: 'assets/audio/vo/read2.mp3', dur: 3, zh: '请进行第二次发音。', it: 'Seconda pronuncia.' },
    read3: { file: 'assets/audio/vo/read3.mp3', dur: 3, zh: '请进行第三次发音。', it: 'Terza pronuncia.' },
    read4: { file: 'assets/audio/vo/read4.mp3', dur: 3, zh: '请进行第四次发音。', it: 'Quarta pronuncia.' },
    wordend: {
      file: 'assets/audio/vo/wordend.mp3', dur: 7,
      zh: '本词练习结束，接下来请点击下一个词进行练习。',
      it: 'Fine di questa parola: premi il pulsante per la parola successiva.'
    },
    trainend: {
      file: 'assets/audio/vo/trainend.mp3', dur: 6,
      zh: '训练到此结束，请大家点击完成训练，进入下一步。',
      it: 'Allenamento concluso: premi «Concludi» per passare al passo successivo.'
    },
    post: {
      file: 'assets/audio/vo/post.mp3', dur: 26,
      zh: '请大家朗读下面的词语，用手机自带录音设备进行录音，完成之后将录音文件按照要求命名并保存在手机上。',
      it: 'Leggi le parole qui sotto e registra con il registratore del telefono; poi salva il file con il nome indicato.'
    },
    final: {
      file: 'assets/audio/vo/final.mp3', dur: 26,
      zh: '请大家点击完成打卡，然后找到系统录制好的视频文件，将文件重命名之后发送到我的邮箱。本次训练到此全部结束，大家可以关闭系统。谢谢！',
      it: 'Premi «Confermo» per la presenza, poi scarica il video, rinominalo e invialo alla mia email. L\'allenamento è terminato: grazie!'
    }
  };

  /* 页面上需要显示的说明文字（语音之外的字幕） */
  const TEXT = {
    preInst: {
      zh: '请大家朗读下面的词语，用手机自带录音设备进行录音；完成之后将录音文件按照要求命名并保存在手机上。',
      it: 'Leggi ad alta voce le parole, registra con il telefono e salva il file con il nome indicato.'
    },
    demoInst: {
      zh: '请收听这个词语的朗读示范音，你们将听到四次朗读。',
      it: 'Ascolta il modello: lo sentirai quattro volte.'
    },
    introInst: {
      zh: '在听到词语之后，你们会有 15 秒的时间进行哼鸣和 15 秒的发音；倒计时在右上方。每一轮都有单独的语音提示，在提示「开始」之前请不要操作。',
      it: 'Dopo la parola: 15 secondi di humming e 15 di pronuncia; il conto alla rovescia è in alto a destra. Attendi il segnale vocale.'
    },
    postInst: {
      zh: '请大家朗读下面的词语，用手机自带录音设备进行录音；完成之后将录音文件按照要求命名并保存在手机上。',
      it: 'Leggi ad alta voce le parole, registra con il telefono e salva il file con il nome indicato.'
    },
    finalInst: {
      zh: '训练已全部结束。请先点击完成打卡，然后下载系统录好的视频，重命名后连同前测、后测录音一起发到下面的邮箱。',
      it: 'Allenamento terminato. Conferma la presenza, scarica il video registrato, rinominalo e invialo insieme alle registrazioni pre/post.'
    },
    hintListen: { zh: '先听一遍示范音，听完马上进入哼鸣。', it: 'Ascolta il modello, poi inizia il humming.' },
    hintHum: { zh: '用 m 哼出这个词的声调旋律，只哼不出字。', it: 'Canticchia la melodia del tono con «m».' },
    hintRead: { zh: '把词语清楚地读出来。', it: 'Pronuncia la parola in modo chiaro.' },
    phaseListen: { zh: '请听示范音', it: 'Ascolta' },
    phaseHum: { zh: '第{n}次哼鸣', it: 'Humming {n}' },
    phaseRead: { zh: '第{n}次发音', it: 'Pronuncia {n}' }
  };

  /* ---------- 素材位清单（驱动「素材清单」面板 + 底栏提示） ---------- */
  function buildSlots(words) {
    const out = [];
    words.forEach((w) => {
      out.push({
        type: '词语图片', path: w.img, use: '词「' + w.text + '」居中大图',
        spec: 'PNG/透明底 · 正方形或 3:2 · 长边 ≥1200px', word: w.text, required: false
      });
    });
    words.forEach((w) => {
      out.push({
        type: '词语示范音', path: w.audio, use: '词「' + w.text + '」示范读音（示范 4 次 / 每次练习听 1 次）',
        spec: 'MP3 44.1kHz 单声道 · 只念一遍 · 0.6–1.5 秒', word: w.text, required: true
      });
    });
    Object.keys(VO).forEach((k) => {
      out.push({
        type: '语音指导语', path: VO[k].file, use: '「' + VO[k].zh.slice(0, 16) + '…」',
        spec: 'MP3 44.1kHz 单声道 · 语速稍慢 · 约 ' + VO[k].dur + ' 秒', key: k, required: true
      });
    });
    return out;
  }

  global.V8Media = {
    VERSION, API, EMAIL, WORDS, TEST_WORDS, ORDERS, VO, TEXT, buildSlots,
    /* set: 'test' | 1..6 */
    wordsOf(set) {
      if (String(set) === 'test') return TEST_WORDS.slice();
      const n = Math.max(1, Math.min(6, Number(set) || 1));
      const order = ORDERS[n - 1];
      const byId = {};
      WORDS.forEach((w) => { byId[w.id] = w; });
      return order.map((id) => byId[id]).filter(Boolean);
    },
    setLabel(set) { return String(set) === 'test' ? 'TEST' : 'T' + (Number(set) || 1); },
    fileName(name, group, set, kind) {
      const n = String(name || '').trim().replace(/[\\/:*?"<>|\s]/g, '') || '未命名';
      const g = String(group || '').trim().replace(/[\\/:*?"<>|\s]/g, '') || '无组别';
      const t = this.setLabel(set);
      if (kind === 'pre') return n + '_' + g + '_' + t + '_Pre';
      if (kind === 'post') return n + '_' + g + '_' + t + '_Post';
      if (kind === 'video') return n + '_' + g + '_' + t + '_Video';
      return n + '_' + g + '_' + t;
    }
  };
})(window);
