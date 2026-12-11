/* v8 素材与文案清单（所有外部素材只在这里登记，换素材不用改流程代码）
 * 路径约定：
 *   词语示范音  女声 assets/audio/words/f/<编号>.mp3   男声 assets/audio/words/m/<编号>.mp3
 *               正式 01–16，测试 t01–t04（扩展名 .wav）
 *   指导语      assets/audio/vo/zh/<序号>_<键名>.mp3
 *               assets/audio/vo/it/<序号>_<键名>.mp3      缺文件时自动用浏览器中文朗读占位
 *               序号 01–19 与页面上的「第 N 段」一一对应（见 VO_SEG）
 * 套号与示范音性别：T1 / T3 / T5 = 女声(f)，T2 / T4 / T6 = 男声(m)
 */
(function (global) {
  'use strict';

  const VERSION = 'v8.11';
  const API = 'https://script.google.com/macros/s/AKfycbxRrGt0e6YyAai9TDsG-1DsHIPUHJnI6QspaMqutNNe845663nyjB1dTiTNkf_yGxwL-w/exec';
  const EMAIL = 'xiangling.jiang01@unipa.it';
  /* 视频上传入口（OneDrive / SharePoint 共享文件夹） */
  const UPLOAD_URL = 'https://unipa-my.sharepoint.com/:f:/g/personal/xiangling_jiang01_unipa_it/IgDoh51fUDKxRKwC5xPlgGoeAcl3wWlDFLu89H4vN0lwpPU';

  /* 正式 16 词（拼音带声调；it 为意大利语释义） */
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

  /* 测试套 4 词（框架默认用它；示范音暂时沿用已录好的 4 条 wav） */
  const TEST_WORDS = [
    { id: 1, text: '妈妈', pinyin: 'mā ma',  it: 'mamma',                   tag: 't01', ext: '.wav' },
    { id: 2, text: '骑马', pinyin: 'qí mǎ',  it: 'cavalcare un cavallo',    tag: 't02', ext: '.wav' },
    { id: 3, text: '马慢', pinyin: 'mǎ màn', it: 'il cavallo è lento',      tag: 't03', ext: '.wav' },
    { id: 4, text: '骂马', pinyin: 'mà mǎ',  it: 'sgridare il cavallo',     tag: 't04', ext: '.wav' }
  ];

  function attach(list) {
    list.forEach((w) => {
      const k = w.tag || ('0' + w.id).slice(-2);
      const e = w.ext || '.mp3';
      /* 同一个词有两条示范音：f = 女声，m = 男声；用哪条由套号决定 */
      w.audio = {
        f: 'assets/audio/words/f/' + k + e,
        m: 'assets/audio/words/m/' + k + e
      };
    });
    return list;
  }
  attach(WORDS);
  attach(TEST_WORDS);

  /* 套号 → 示范音性别（奇数女声、偶数男声）；测试套默认女声，可用 ?voice=m 临时切 */
  const VOICE_OF_SET = { 1: 'f', 2: 'm', 3: 'f', 4: 'm', 5: 'f', 6: 'm' };

  /* 去掉拼音的声调符号（只去调号，ü 上的两点保留：nǚ → nü） */
  function noTone(py) {
    const s = String(py || '');
    if (!s) return '';
    const U = '\u0001';
    return s
      .replace(/[üǖǘǚǜ]/g, U)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(U).join('ü');
  }

  /* 六套训练顺序（与《词语顺序表》Toneviz 一致；本版先用 T1 的 16 词顺序） */
  const ORDERS = [
    [1, 8, 11, 16, 9, 15, 5, 4, 6, 3, 13, 7, 10, 12, 2, 14],
    [3, 16, 1, 15, 10, 13, 9, 5, 6, 4, 14, 7, 11, 2, 8, 12],
    [1, 16, 3, 6, 14, 5, 7, 13, 12, 4, 10, 8, 2, 11, 9, 15],
    [10, 11, 8, 9, 3, 6, 16, 15, 2, 5, 13, 14, 4, 12, 7, 1],
    [3, 14, 1, 12, 13, 16, 6, 8, 2, 11, 5, 10, 7, 9, 15, 4],
    [13, 10, 8, 12, 3, 9, 5, 6, 2, 11, 14, 16, 7, 15, 4, 1]
  ];

  /* ---------------- 语音指导语（01–19，编号即页面上的「第 N 段」） ----------------
   * n    : 段号，决定文件名前缀
   * key  : 流程里的调用名
   * dur  : 实测时长（秒），只作缺文件时的超时兜底
   * sc   : 出现位置（给素材清单用）
   */
  const VO_SEG = [
    { n: '01', key: 'pre',      dur: 19, sc: '前测页（每个被试 1 次）',
      zh: '现在进行前测。请大家朗读屏幕上显示的词语，用手机自带的录音软件录音。录完之后，按照屏幕上显示的文件名重命名，保存在手机里。录好以后，点击屏幕下方的按钮，进入训练。',
      it: 'Ora iniziamo il pre-test. Leggi ad alta voce le parole sullo schermo e registra con l\'app di registrazione del telefono. Al termine, rinomina il file con il nome indicato sullo schermo e salvalo sul telefono. Quando hai finito, premi il pulsante in basso per iniziare l\'allenamento.' },

    { n: '02', key: 'intro',    dur: 40, sc: '训练说明页（三段图标）',
      zh: '接下来我们将进行哼鸣和发音练习。听到词语之后，你们有十五秒的时间进行声调的哼鸣，然后有十五秒的时间进行发音，你需要在15秒之内完成两次声调哼鸣，两次发音；倒计时会显示在画面的右上方。每个词语需要哼鸣四次、发音四次，每一段开始之前都会有单独的语音提示。在我提示开始之前，请不要进行任何操作。现在请打开手机自带录音APP并全程保持录音状态，直到所有的训练结束。',
      it: 'Ora iniziamo l\'esercizio di humming e di pronuncia. Dopo aver ascoltato la parola, avete quindici secondi per il humming del tono, poi quindici secondi per la pronuncia: dovete completare due humming e due pronunce entro quei quindici secondi; il conto alla rovescia è in alto a destra. Per ogni parola farete quattro humming e quattro pronunce, e ogni fase è preceduta da un segnale vocale separato. Prima che io dia il via, non fate nulla. Ora aprite l\'app di registrazione del telefono e tenetela attiva fino alla fine dell\'allenamento.' },

    { n: '03', key: 'demo1',    dur: 5,  sc: '每词示范段开始前 · 只播一次',
      zh: '接下来你们将听到四次这个词语的示范读音。', it: 'Ora ascolterete quattro volte la pronuncia di questa parola.' },
    { n: '04', key: 'demo2',    dur: 3,  sc: '已停用：第 2 次示范直接播音频',
      zh: '请听第二次示范音。', it: 'Ascolta il modello. Seconda volta.' },
    { n: '05', key: 'demo3',    dur: 3,  sc: '已停用：第 3 次示范直接播音频',
      zh: '请听第三次示范音。', it: 'Ascolta il modello. Terza volta.' },
    { n: '06', key: 'demo4',    dur: 3,  sc: '已停用：第 4 次示范直接播音频',
      zh: '请听第四次示范音。', it: 'Ascolta il modello. Quarta volta.' },

    { n: '07', key: 'hum1',     dur: 3,  sc: '每词第 5 段 · 第 1 组 · 哼鸣',
      zh: '请进行第一次哼鸣。', it: 'Primo humming.' },
    { n: '08', key: 'read1',    dur: 3,  sc: '每词第 6 段 · 第 1 组 · 发音',
      zh: '请进行第一次发音。', it: 'Prima pronuncia.' },
    { n: '09', key: 'hum2',     dur: 3,  sc: '每词第 7 段 · 第 2 组 · 哼鸣',
      zh: '请进行第二次哼鸣。', it: 'Secondo humming.' },
    { n: '10', key: 'read2',    dur: 3,  sc: '每词第 8 段 · 第 2 组 · 发音',
      zh: '请进行第二次发音。', it: 'Seconda pronuncia.' },
    { n: '11', key: 'hum3',     dur: 3,  sc: '每词第 9 段 · 第 3 组 · 哼鸣',
      zh: '请进行第三次哼鸣。', it: 'Terzo humming.' },
    { n: '12', key: 'read3',    dur: 3,  sc: '每词第 10 段 · 第 3 组 · 发音',
      zh: '请进行第三次发音。', it: 'Terza pronuncia.' },
    { n: '13', key: 'hum4',     dur: 3,  sc: '每词第 11 段 · 第 4 组 · 哼鸣',
      zh: '请进行第四次哼鸣。', it: 'Quarto humming.' },
    { n: '14', key: 'read4',    dur: 3,  sc: '每词第 12 段 · 第 4 组 · 发音',
      zh: '请进行第四次发音。', it: 'Quarta pronuncia.' },

    { n: '15', key: 'wordend',  dur: 6,  sc: '本词结束页（每个词 1 次）',
      zh: '本词练习结束，接下来请点击下一个词进行练习。',
      it: 'Questa parola è terminata: premi il pulsante della prossima parola per continuare.' },

    { n: '16', key: 'trainend', dur: 6,  sc: '训练结束页（每个被试 1 次）',
      zh: '训练到此结束，请大家点击完成训练，进入下一步。',
      it: 'L\'allenamento è concluso: premi il pulsante per passare al passo successivo.' },

    { n: '17', key: 'post',     dur: 17, sc: '后测页（每个被试 1 次）',
      zh: '现在进行后测。请大家朗读屏幕上显示的词语，用手机自带的录音软件录音，录完之后按照屏幕上显示的文件名重命名，保存在手机里，然后点击屏幕下方的按钮。',
      it: 'Ora il post-test. Leggi le parole sullo schermo e registra con l\'app di registrazione del telefono; rinomina il file con il nome indicato, salvalo e poi premi il pulsante in basso.' },

    { n: '18', key: 'final',    dur: 29, sc: '完成页 · 下载视频 / 上传链接 / 备选发邮件 / 打卡',
      zh: '请点击页面的「下载视频」按钮，将录制好的视频按照规定重命名，通过「打开上传页面」这个链接上传你们的视频素材。如果你们没有办法通过这个链接上传，请将视频文件发送到老师的邮箱，或者上传到 Google Drive 上之后，将下载链接跟其他的音频文件一起发送到老师的邮箱。然后点击「已完成打卡」按钮。',
      it: 'Premi il pulsante «Scarica il video», rinomina il video come indicato e caricalo tramite il link «Apri la pagina di caricamento». Se non riesci a caricarlo tramite questo link, invia il file video all\'email dell\'insegnante; oppure caricalo su Google Drive e invia il link di condivisione, insieme agli altri file audio, all\'email dell\'insegnante. Infine premi il pulsante «Presenza confermata».' },

    { n: '19', key: 'end',      dur: 7,  sc: '完成页 · 结束语',
      zh: '本次训练到此全部结束，大家可以关闭系统。谢谢大家！',
      it: 'La sessione è terminata: puoi chiudere la pagina. Grazie!' }
  ];

  /* 目录里的语言子目录：it=意大利语（当前默认）/ zh=中文（?vo=zh 排练用） */
  const VO_LANGS = ['zh', 'it'];
  const VO = {};
  VO_SEG.forEach((s) => {
    VO[s.key] = {
      n: s.n, key: s.key, dur: s.dur, sc: s.sc, zh: s.zh, it: s.it,
      file: 'assets/audio/vo/zh/' + s.n + '_' + s.key + '.mp3',
      files: {
        zh: 'assets/audio/vo/zh/' + s.n + '_' + s.key + '.mp3',
        it: 'assets/audio/vo/it/' + s.n + '_' + s.key + '.mp3'
      }
    };
  });

  /* 页面上显示的说明文字（语音之外的字幕，全部中意双语） */
  const TEXT = {
    preInst: {
      zh: '请大家朗读下面的词语，用手机自带录音设备进行录音；完成之后将录音文件按照要求命名并保存在手机上。',
      it: 'Leggi ad alta voce le parole, registra con il telefono e salva il file con il nome indicato.'
    },
    introInst: {
      zh: '接下来是哼鸣与发音练习：听到词语后，先用 15 秒哼鸣声调，再用 15 秒发音（每段 15 秒内要完成 2 次）；每个词哼鸣 4 次、发音 4 次。',
      it: 'Ora l\'esercizio di humming e pronuncia: dopo la parola, 15 secondi di humming e poi 15 secondi di pronuncia (2 volte in ogni fase); 4 humming e 4 pronunce per ogni parola.'
    },
    introNote: {
      zh: '请打开手机自带的录音 APP，从此刻起全程保持录音，直到训练结束。',
      it: 'Apri l\'app di registrazione del telefono e lasciala attiva da adesso fino alla fine dell\'allenamento.'
    },
    wordendHint: {
      zh: '本词练习结束，请点击「下一个词」继续。',
      it: 'Parola conclusa: premi «Prossima parola» per continuare.'
    },
    trialBtn: {
      zh: '试听一次流程',
      it: 'Prova: ascolta il modello → primo humming'
    },
    postInst: {
      zh: '请大家朗读下面的词语，用手机自带录音设备进行录音；完成之后将录音文件按照要求命名并保存在手机上。',
      it: 'Leggi ad alta voce le parole, registra con il telefono e salva il file con il nome indicato.'
    },
    finalInst: {
      zh: '请点击页面的「下载视频」按钮，将录制好的视频按照规定重命名，通过「打开上传页面」这个链接上传你们的视频素材。如果你们没有办法通过这个链接上传，请将视频文件发送到老师的邮箱，或者上传到 Google Drive 上之后，将下载链接跟其他的音频文件一起发送到老师的邮箱。然后点击「已完成打卡」按钮。',
      it: 'Premi il pulsante «Scarica il video», rinomina il video come indicato e caricalo tramite il link «Apri la pagina di caricamento». Se non riesci a caricarlo tramite questo link, invia il file video all\'email dell\'insegnante; oppure caricalo su Google Drive e invia il link di condivisione, insieme agli altri file audio, all\'email dell\'insegnante. Infine premi il pulsante «Presenza confermata».'
    },
    hintListen: {
      zh: '只听，不动口；示范音放完自动进入下一次。',
      it: 'Solo ascolto: non parlare. Dopo il modello si passa al successivo.'
    },
    hintHum: {
      zh: '用鼻子哼出这个词的声调旋律，只哼不出字。15 秒内连续哼 2 次。',
      it: 'Produci la melodia del tono con il naso (a bocca chiusa), senza articolare la parola. Due volte in 15 secondi.'
    },
    hintRead: {
      zh: '把这个词清楚地读出来。15 秒内连续读 2 次。',
      it: 'Pronuncia la parola in modo chiaro. Due volte in 15 secondi.'
    },
    phaseDemo: { zh: '第{n}次示范音', it: 'Modello n. {n}' },
    phaseHum: { zh: '第{n}次哼鸣', it: 'Humming n. {n}' },
    phaseRead: { zh: '第{n}次发音', it: 'Pronuncia n. {n}' }
  };

  global.V8Media = {
    VERSION, API, EMAIL, UPLOAD_URL, WORDS, TEST_WORDS, ORDERS, VO, VO_SEG, VO_LANGS, TEXT, VOICE_OF_SET, noTone,
    /* 取某条指导语在指定语言下的文件路径 */
    voFile(key, lang) {
      const v = VO[key];
      if (!v) return '';
      return v.files[lang === 'it' ? 'it' : 'zh'];
    },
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
    /* 这一套用哪条示范音：奇数套女声、偶数套男声；测试套默认女声 */
    voiceOf(set) {
      if (String(set) === 'test') return 'f';
      return VOICE_OF_SET[Number(set) || 1] || 'f';
    },
    voiceName(v) { return v === 'm' ? '男声' : '女声'; },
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
