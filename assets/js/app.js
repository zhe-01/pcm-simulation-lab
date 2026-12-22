/*
 * app.js — PCM 互动实训台：视图切换、参数联动、实验日志、自测与工具函数
 * 纯前端，无第三方依赖；可直接通过 file:// 打开。
 */
(function () {
  'use strict';

  var PCM = window.PCMLab;
  var Charts = window.PCMCharts;

  if (!PCM || !Charts) {
    console.error('PCM LAB: 计算内核或图表模块未加载。');
    return;
  }

  var VIEWS = ['lab', 'companding', 'compare', 'quiz', 'guide'];
  var STORAGE_KEY = 'pcm-lab-log-v1';
  var MAX_LOG = 30;
  var FS = 8000;
  var F0 = 440;
  var NSAMP = 16000;
  var LETTERS = ['A', 'B', 'C', 'D'];
  var SUP_UNICODE = {
    '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³',
    '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹'
  };

  var QUESTIONS = [
    {
      question: '对最高频率为 f_h 的带限信号进行抽样，抽样频率 F_s 至少应达到多少，才能由样点无失真地恢复原信号？',
      options: ['f_h', '2f_h', '4f_h', 'f_h / 2'],
      answer: 1,
      explain: '奈奎斯特抽样定理要求 F_s ≥ 2f_h。本实训信号最高频率 f_h = 440 Hz，而 F_s = 8000 Hz，远高于 880 Hz，因此抽样不会产生混叠。'
    },
    {
      question: '标准电话语音按 F_s = 8 kHz 抽样、均匀量化 8 bit，编码码率是多少？',
      options: ['32 kbps', '48 kbps', '64 kbps', '128 kbps'],
      answer: 2,
      explain: '码率 R = N · F_s = 8 bit × 8000 样点/s = 64 000 bps = 64 kbps。这也是实训中 8 bit 档的码率。'
    },
    {
      question: '满幅正弦信号经均匀量化后，理论量化信噪比 SQNR 的常用近似式是？',
      options: ['SQNR ≈ 6.02N + 1.76 dB', 'SQNR ≈ 6.02N dB', 'SQNR ≈ 1.76N + 6.02 dB', 'SQNR ≈ 20 lg N dB'],
      answer: 0,
      explain: '均匀量化台阶 Δ = 2/2^N，量化噪声方差为 Δ²/12；满幅正弦平均功率为 1/2，代入得到 SQNR ≈ 6.02N + 1.76 dB。'
    },
    {
      question: '满幅正弦信号经均匀量化，位数从 8 bit 提高到 10 bit，理论 SQNR 约提高多少？',
      options: ['3 dB', '6.02 dB', '12.04 dB', '20 dB'],
      answer: 2,
      explain: 'SQNR 随 N 每增加 1 bit 提高 6.02 dB。增加 2 bit，所以约提高 2 × 6.02 = 12.04 dB；实训中 8 bit→10 bit 的仿真 SQNR 从 50.23 dB 升到 62.21 dB。'
    },
    {
      question: '保持 8 bit 均匀量化不变，把信号幅度 A 从 1.0 降到 0.1，SQNR 大约如何变化？',
      options: ['提高约 20 dB', '降低约 20 dB', '保持不变', '降低约 10 dB'],
      answer: 1,
      explain: '信号功率随 A² 下降，而量化噪声功率基本不变（信号仍覆盖多个台阶），因此 SQNR 下降约 20 lg(1/0.1) = 20 dB。实训中 A=0.1 时均匀量化 SQNR 为 29.77 dB。'
    },
    {
      question: '通信系统中采用 A 律压扩，相对于均匀量化的主要目的是什么？',
      options: [
        '提高满幅信号的量化信噪比',
        '改善小信号的量化信噪比、扩展动态范围',
        '提高抽样频率以消除混叠',
        '减少编码位数，使码率低于 64 kbps'
      ],
      answer: 1,
      explain: 'A 律压扩采用“小信号细、大信号粗”的非均匀量化，使小信号也有足够多的量化台阶，从而改善小信号 SQNR、扩展输入动态范围；代价是满幅 SQNR 下降，码率不变。'
    },
    {
      question: '本实训版 A 律 8 bit 码字的位分配方式，以及它可用的段落号分别是？',
      options: [
        '1 位符号 + 3 位段落 + 4 位段内码；段号 0–6，段号 7 保留',
        '1 位符号 + 7 位幅度；无段落划分',
        '4 位符号 + 4 位幅度；段号 0–15',
        '2 位符号 + 2 位段落 + 4 位段内码；段号 0–3'
      ],
      answer: 0,
      explain: '实训附录的编码表把 8 bit 分成：符号位 S（1 bit）、段落号 seg（3 bit）、段内电平（4 bit）。压缩器只产生 seg = 0–6，seg = 7（111）保留未用；这也是本页 A 律数值与实训参考输出完全一致的原因。'
    },
    {
      question: '在 A = 0.1 的小信号条件下，实训结果中 8 bit A 律与 8 bit 均匀量化的 SQNR 关系是？',
      options: [
        'A 律 38.59 dB，高于均匀 29.77 dB',
        'A 律 29.77 dB，低于均匀 38.59 dB',
        '二者都约为 50.23 dB',
        'A 律 38.57 dB，低于均匀 50.23 dB'
      ],
      answer: 0,
      explain: 'A = 0.1 时，8 bit A 律 SQNR 为 38.59 dB，而 8 bit 均匀量化为 29.77 dB，提高约 8.82 dB。注意选项 D 是满幅 A=1 时的情形。'
    }
  ];

  var state = {
    view: 'lab',
    amplitude: 1,
    bits: 8,
    mode: 'uniform',
    probeValue: 0.1,
    sim: null,
    log: [],
    quizAnswers: [],
    quizSubmitted: false,
    rawC: ''
  };

  var sweeps = {
    amplitude: PCM.amplitudeSweep({ fs: FS, f0: F0, samples: NSAMP }),
    bits: PCM.bitsSweep({ fs: FS, f0: F0, samples: NSAMP }),
    reference: PCM.referenceTable(FS)
  };

  var dom = {};
  var queuedRender = false;
  var toastTimer = null;
  var resizeTimer = null;

  /* ------------------------------------------------------------------ */
  /* 基础工具                                                           */
  /* ------------------------------------------------------------------ */

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function trimFixed(value, digits) {
    return value.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '');
  }

  function formatFixed2(value) {
    return Number.isFinite(value) ? value.toFixed(2) : '∞';
  }

  function formatSigned(value, digits) {
    if (Math.abs(value) < 0.5 * Math.pow(10, -digits)) return (0).toFixed(digits);
    return (value > 0 ? '+' : '−') + Math.abs(value).toFixed(digits);
  }

  function formatRate(rate) {
    return Number.isInteger(rate) ? String(rate) : rate.toFixed(1);
  }

  function superscript(value) {
    return String(value).split('').map(function (ch) {
      return SUP_UNICODE[ch] || ch;
    }).join('');
  }

  function formatPower(value) {
    if (!(value > 0)) return '0';
    if (value >= 0.001 && value < 1000) return trimFixed(value, 4);
    var exp = Math.floor(Math.log10(value));
    var mant = value / Math.pow(10, exp);
    if (mant >= 9.995) {
      mant /= 10;
      exp += 1;
    }
    return mant.toFixed(2) + '×10' + superscript(exp);
  }

  function gcd(a, b) {
    while (b) {
      var t = a % b;
      a = b;
      b = t;
    }
    return a;
  }

  /** 把 1/64、1/32 这类阈值写成分数形式。 */
  function fractionText(value) {
    if (value === 0) return '0';
    if (value === 1) return '1';
    var denom = 1024;
    var num = Math.round(value * denom);
    if (Math.abs(value - num / denom) > 1e-9) return trimFixed(value, 4);
    var g = gcd(num, denom);
    return (num / g) + '/' + (denom / g);
  }

  function timeNowText() {
    var d = new Date();
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  function timeText(ts) {
    var d = new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  function dateTimeText(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  function prefersReducedMotion() {
    return typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function toast(message) {
    if (!dom.toast) return;
    dom.toast.textContent = message;
    dom.toast.classList.add('is-visible');
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      dom.toast.classList.remove('is-visible');
    }, 2400);
  }

  function setRangeFill(range) {
    if (!range) return;
    var min = Number(range.min);
    var max = Number(range.max);
    var value = Number(range.value);
    var pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
    range.style.setProperty('--pct', clamp(pct, 0, 100).toFixed(1) + '%');
  }

  function downloadText(filename, text, mime, addBom) {
    try {
      var parts = addBom === false ? [text] : ['\ufeff', text];
      var blob = new Blob(parts, { type: (mime || 'text/plain') + ';charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1000);
      return true;
    } catch (error) {
      console.error(error);
      toast('下载失败，请检查浏览器是否允许下载文件。');
      return false;
    }
  }

  function copyText(text) {
    return new Promise(function (resolve, reject) {
      function fallback() {
        var area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', 'readonly');
        area.style.position = 'fixed';
        area.style.top = '-1000px';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.focus();
        area.select();
        var ok = false;
        try {
          ok = document.execCommand('copy');
        } catch (error) {
          ok = false;
        }
        area.remove();
        if (ok) resolve();
        else reject(new Error('copy command failed'));
      }

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(resolve).catch(fallback);
      } else {
        fallback();
      }
    });
  }

  function effectiveBits() {
    return state.mode === 'alaw' ? 8 : state.bits;
  }

  /* ------------------------------------------------------------------ */
  /* 缓存 DOM                                                           */
  /* ------------------------------------------------------------------ */

  function cacheDom() {
    // 实验台
    dom.ampRange = document.getElementById('amp-range');
    dom.ampNumber = document.getElementById('amp-number');
    dom.ampChips = Array.prototype.slice.call(document.querySelectorAll('.amp-chip'));
    dom.modeRadios = Array.prototype.slice.call(document.querySelectorAll('input[name="quant-mode"]'));
    dom.bitsRange = document.getElementById('bits-range');
    dom.bitsValue = document.getElementById('bits-value');
    dom.bitsSection = document.getElementById('bits-section');
    dom.bitsChips = Array.prototype.slice.call(document.querySelectorAll('.bits-chip'));
    dom.bitsHint = document.getElementById('bits-hint');
    dom.runLab = document.getElementById('run-lab');
    dom.resetLab = document.getElementById('reset-lab');
    dom.liveStatusText = document.getElementById('live-status-text');
    dom.metrics = document.getElementById('metrics');
    dom.metricSqnr = document.getElementById('metric-sqnr');
    dom.metricSqnrNote = document.getElementById('metric-sqnr-note');
    dom.metricTheory = document.getElementById('metric-theory');
    dom.metricTheoryUnit = document.getElementById('metric-theory-unit');
    dom.metricTheoryNote = document.getElementById('metric-theory-note');
    dom.metricBits = document.getElementById('metric-bits');
    dom.metricBitsNote = document.getElementById('metric-bits-note');
    dom.metricRate = document.getElementById('metric-rate');
    dom.metricRateNote = document.getElementById('metric-rate-note');
    dom.chartWaveform = document.getElementById('chart-waveform');
    dom.chartHistogram = document.getElementById('chart-histogram');
    dom.waveformMeta = document.getElementById('waveform-meta');
    dom.sampleTableBody = document.getElementById('sample-table-body');
    dom.histSignal = document.getElementById('hist-signal');
    dom.histNoise = document.getElementById('hist-noise');
    dom.histMaxerr = document.getElementById('hist-maxerr');
    dom.labInsight = document.getElementById('lab-insight');
    dom.logCount = document.getElementById('log-count');
    dom.logEmpty = document.getElementById('log-empty');
    dom.logList = document.getElementById('log-list');
    dom.logExport = document.getElementById('log-export');
    dom.logClear = document.getElementById('log-clear');

    // A 律压扩
    dom.probeRange = document.getElementById('probe-range');
    dom.probeNumber = document.getElementById('probe-number');
    dom.probeChips = Array.prototype.slice.call(document.querySelectorAll('.probe-chip'));
    dom.probeCode = document.getElementById('probe-code');
    dom.probeBits = document.getElementById('probe-bits');
    dom.probeX = document.getElementById('probe-x');
    dom.probeSign = document.getElementById('probe-sign');
    dom.probeSeg = document.getElementById('probe-seg');
    dom.probeSegRange = document.getElementById('probe-seg-range');
    dom.probeLevel = document.getElementById('probe-level');
    dom.probeStep = document.getElementById('probe-step');
    dom.probeQ = document.getElementById('probe-q');
    dom.probeErr = document.getElementById('probe-err');
    dom.probeNote = document.getElementById('probe-note');
    dom.compandingMeta = document.getElementById('companding-meta');
    dom.chartCompanding = document.getElementById('chart-companding');
    dom.segmentsTableBody = document.getElementById('segments-table-body');

    // 规律对比
    dom.chartSweep = document.getElementById('chart-sweep');
    dom.chartBits = document.getElementById('chart-bits');
    dom.referenceTableBody = document.getElementById('reference-table-body');
    dom.copyCsv = document.getElementById('copy-csv');
    dom.downloadCsv = document.getElementById('download-csv');
    dom.validationList = document.getElementById('validation-list');
    dom.validationSummary = document.getElementById('validation-summary');

    // 自测
    dom.quizList = document.getElementById('quiz-list');
    dom.quizSubmit = document.getElementById('quiz-submit');
    dom.quizReset = document.getElementById('quiz-reset');
    dom.quizScore = document.getElementById('quiz-score');
    dom.quizAnswered = document.getElementById('quiz-answered');
    dom.quizAccuracy = document.getElementById('quiz-accuracy');
    dom.quizProgress = document.getElementById('quiz-progress');
    dom.quizProgressFill = document.getElementById('quiz-progress-fill');
    dom.quizHint = document.getElementById('quiz-hint');
    dom.quizFeedback = document.getElementById('quiz-feedback');

    // 指南
    dom.cCode = document.getElementById('c-code');
    dom.cLineCount = document.getElementById('c-line-count');
    dom.copyCCode = document.getElementById('copy-c-code');
    dom.downloadCCode = document.getElementById('download-c-code');

    dom.toast = document.getElementById('toast');
    dom.year = document.getElementById('year');
  }

  /* ------------------------------------------------------------------ */
  /* 视图切换                                                           */
  /* ------------------------------------------------------------------ */

  function applyView(view) {
    state.view = view;
    Array.prototype.forEach.call(document.querySelectorAll('[data-view-panel]'), function (panel) {
      panel.hidden = panel.dataset.viewPanel !== view;
    });
    Array.prototype.forEach.call(document.querySelectorAll('.nav-btn[data-view]'), function (button) {
      var active = button.dataset.view === view;
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
  }

  function parseLocation() {
    var hash = (window.location.hash || '').replace(/^#/, '');
    if (VIEWS.indexOf(hash) !== -1) return { view: hash, targetId: null };
    if (hash) {
      var el = document.getElementById(hash);
      if (el) {
        var panel = el.closest ? el.closest('[data-view-panel]') : null;
        if (panel && VIEWS.indexOf(panel.dataset.viewPanel) !== -1) {
          return { view: panel.dataset.viewPanel, targetId: hash };
        }
        if (el.classList && el.classList.contains('guide-card')) {
          return { view: 'guide', targetId: hash };
        }
      }
      if (hash.indexOf('guide-') === 0) return { view: 'guide', targetId: hash };
    }
    return { view: 'lab', targetId: null };
  }

  function drawChartsForCurrentView() {
    if (state.view === 'lab') {
      if (state.sim) {
        Charts.drawWaveform(dom.chartWaveform, state.sim, { windowSamples: 80 });
        Charts.drawErrorHistogram(dom.chartHistogram, state.sim);
      }
    } else if (state.view === 'companding') {
      Charts.drawCompanding(dom.chartCompanding, { probeMagnitude: Math.abs(state.probeValue) });
    } else if (state.view === 'compare') {
      Charts.drawAmplitudeSweep(dom.chartSweep, sweeps.amplitude, { markerAmplitude: 0.1 });
      Charts.drawBitsSweep(dom.chartBits, sweeps.bits, {
        markerBits: state.mode === 'alaw' ? 8 : state.bits
      });
    }
  }

  function showView(view, options) {
    var o = options || {};
    if (VIEWS.indexOf(view) === -1) view = 'lab';
    applyView(view);
    if (o.updateHash !== false) {
      try {
        window.history.replaceState(null, '', '#' + view);
      } catch (error) {
        window.location.hash = view;
      }
    }
    drawChartsForCurrentView();
    if (o.scroll !== false) {
      window.scrollTo(0, 0);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 实验台：控件同步与计算                                             */
  /* ------------------------------------------------------------------ */

  function syncLabControls() {
    dom.ampRange.value = String(state.amplitude);
    dom.ampNumber.value = trimFixed(state.amplitude, 2);
    setRangeFill(dom.ampRange);
    dom.ampChips.forEach(function (chip) {
      var active = Math.abs(Number(chip.dataset.amp) - state.amplitude) < 0.005;
      chip.classList.toggle('is-active', active);
    });

    dom.modeRadios.forEach(function (radio) {
      radio.checked = radio.value === state.mode;
    });

    var isAlaw = state.mode === 'alaw';
    dom.bitsSection.classList.toggle('is-disabled', isAlaw);
    dom.bitsRange.disabled = isAlaw;
    dom.bitsRange.value = isAlaw ? '8' : String(state.bits);
    setRangeFill(dom.bitsRange);
    dom.bitsValue.textContent = isAlaw
      ? '8 bit（固定）'
      : state.bits + ' bit';
    dom.bitsChips.forEach(function (chip) {
      var active = !isAlaw && Number(chip.dataset.bits) === state.bits;
      chip.classList.toggle('is-active', active);
      chip.disabled = isAlaw;
    });
    dom.bitsHint.textContent = isAlaw
      ? 'A 律码固定 8 bit（1 符号 + 3 段落 + 4 电平），码率 64 kbps。'
      : '均匀量化：步长 Δ = 2 / 2^N，码率 R = N · Fs。';
  }

  function syncProbeUI() {
    dom.probeRange.value = String(state.probeValue);
    dom.probeNumber.value = trimFixed(state.probeValue, 4);
    setRangeFill(dom.probeRange);
    dom.probeChips.forEach(function (chip) {
      var active = Math.abs(Number(chip.dataset.probe) - state.probeValue) < 0.0005;
      chip.classList.toggle('is-active', active);
    });
  }

  function requestSimRender() {
    if (queuedRender) return;
    queuedRender = true;
    window.requestAnimationFrame(function () {
      queuedRender = false;
      computeAndRenderDOM();
    });
  }

  function setAmplitudeFrom(raw) {
    var value = parseFloat(raw);
    if (!Number.isFinite(value)) value = state.amplitude;
    value = clamp(value, 0.01, 1);
    state.amplitude = Math.round(value * 100) / 100;
    syncLabControls();
    requestSimRender();
  }

  function setBitsFrom(raw) {
    if (state.mode === 'alaw') return;
    var value = parseInt(raw, 10);
    if (!Number.isFinite(value)) value = state.bits;
    state.bits = Math.round(clamp(value, 4, 12));
    syncLabControls();
    requestSimRender();
  }

  function setProbeFrom(raw, source) {
    var value = parseFloat(raw);
    if (!Number.isFinite(value)) {
      syncProbeUI();
      return;
    }
    value = clamp(value, -1, 1);
    if (source === 'range' || source === 'chip') {
      value = Math.round(value * 1000) / 1000;
    }
    state.probeValue = value;
    syncProbeUI();
    renderExplorer(value);
    if (state.view === 'companding') {
      Charts.drawCompanding(dom.chartCompanding, { probeMagnitude: Math.abs(value) });
    }
  }

  function computeAndRenderDOM() {
    var sim = PCM.simulate({
      amplitude: state.amplitude,
      bits: effectiveBits(),
      mode: state.mode,
      fs: FS,
      f0: F0,
      samples: NSAMP
    });
    state.sim = sim;
    renderLab(sim);
    renderExplorer(state.probeValue);
    drawChartsForCurrentView();
    if (dom.liveStatusText) {
      dom.liveStatusText.textContent = '已实时更新 · ' + timeNowText();
    }
  }

  function renderLab(sim) {
    var isAlaw = sim.mode === 'alaw';
    var modeLabel = isAlaw ? 'A 律压扩' : '均匀量化';

    // 指标卡
    dom.metricSqnr.textContent = formatFixed2(sim.sqnrDb);
    dom.metricBits.textContent = String(sim.bits);
    dom.metricRate.textContent = formatRate(sim.bitrateKbps);

    if (isAlaw) {
      dom.metricSqnrNote.textContent = 'A 律压扩 · 非线性量化';
      dom.metricTheory.textContent = '—';
      dom.metricTheoryUnit.hidden = true;
      dom.metricTheoryNote.textContent = '压扩量化无 6.02N + 1.76 闭式';
      dom.metricBitsNote.textContent = 'A 律 8 bit（1 + 3 + 4）';
      dom.metricRateNote.textContent = '固定码率 R = 8 × Fs';
    } else {
      var delta = sim.sqnrDb - sim.sqnrTheoryDb;
      dom.metricSqnrNote.textContent = '与理论值相差 ' + (delta >= 0 ? '+' : '−') +
        Math.abs(delta).toFixed(2) + ' dB';
      dom.metricTheory.textContent = formatFixed2(sim.sqnrTheoryDb);
      dom.metricTheoryUnit.hidden = false;
      dom.metricTheoryNote.textContent = sim.amplitude < 1
        ? '满幅式 6.02N + 1.76 + 20lgA'
        : '闭式估计 6.02N + 1.76';
      dom.metricBitsNote.textContent = '均匀量化';
      dom.metricRateNote.textContent = 'R = N × Fs';
    }

    dom.waveformMeta.textContent = isAlaw
      ? 'A 律 · 8 bit'
      : '均匀 · ' + sim.bits + ' bit';

    // 样点明细：前 8 点
    var rows = [];
    var count = Math.min(8, sim.x.length);
    for (var k = 0; k < count; k++) {
      var x = sim.x[k];
      var q = sim.q[k];
      rows.push(
        '<tr>' +
        '<td>' + k + '</td>' +
        '<td>' + (k / sim.fs * 1000).toFixed(3) + '</td>' +
        '<td class="num-strong">' + x.toFixed(5) + '</td>' +
        '<td class="num-strong">' + q.toFixed(5) + '</td>' +
        '<td>' + formatSigned(x - q, 5) + '</td>' +
        '</tr>'
      );
    }
    dom.sampleTableBody.innerHTML = rows.join('');

    // 误差统计
    var maxErr = 0;
    for (var i = 0; i < sim.x.length; i++) {
      var e = Math.abs(sim.x[i] - sim.q[i]);
      if (e > maxErr) maxErr = e;
    }
    dom.histSignal.textContent = formatPower(sim.signalPower);
    dom.histSignal.title = '归一化平均功率 ' + sim.signalPower.toPrecision(5);
    dom.histNoise.textContent = formatPower(sim.noisePower);
    dom.histNoise.title = '归一化平均功率 ' + sim.noisePower.toPrecision(5);
    dom.histMaxerr.textContent = formatPower(maxErr);
    dom.histMaxerr.title = '最大绝对误差 ' + maxErr.toPrecision(5);

    // 动态结论
    var ampText = trimFixed(sim.amplitude, 2);
    var bitsText = String(sim.bits);
    var sqnrText = formatFixed2(sim.sqnrDb);
    var rateText = formatRate(sim.bitrateKbps);
    var html;

    if (isAlaw) {
      var uniform8 = PCM.simulate({
        mode: 'uniform', amplitude: sim.amplitude, bits: 8,
        fs: sim.fs, f0: sim.f0, samples: sim.samples
      });
      var diff = sim.sqnrDb - uniform8.sqnrDb;
      var comparison;
      if (Math.abs(diff) < 0.005) {
        comparison = '与同样幅度的 8 bit 均匀量化（<b>' + formatFixed2(uniform8.sqnrDb) +
          ' dB</b>）基本持平';
      } else if (diff > 0) {
        comparison = '比同样幅度的 8 bit 均匀量化（<b>' + formatFixed2(uniform8.sqnrDb) +
          ' dB</b>）高 <b>' + formatFixed2(diff) + ' dB</b>';
      } else {
        comparison = '比同样幅度的 8 bit 均匀量化（<b>' + formatFixed2(uniform8.sqnrDb) +
          ' dB</b>）低 <b>' + formatFixed2(-diff) + ' dB</b>';
      }
      var alawTail;
      if (diff > 0.005) {
        alawTail = '两者码率都是 64 kbps——A 律把更多量化精度分配给了小幅度的信号。';
      } else if (diff < -0.005) {
        alawTail = '两者码率都是 64 kbps——这是 A 律为改善小信号而付出的满幅精度代价。';
      } else {
        alawTail = '两者码率都是 64 kbps。';
      }
      html = '<b>A = ' + ampText + '，A 律 8 bit</b>：仿真 SQNR = <b>' + sqnrText +
        ' dB</b>，' + comparison + '。' + alawTail;
    } else {
      var theoryDiff = Math.abs(sim.sqnrDb - sim.sqnrTheoryDb);
      var alaw8 = PCM.simulate({
        mode: 'alaw', amplitude: sim.amplitude, bits: 8,
        fs: sim.fs, f0: sim.f0, samples: sim.samples
      });
      var diffA = alaw8.sqnrDb - sim.sqnrDb;
      var tail;
      if (Math.abs(diffA) < 0.005) {
        tail = '若改用 A 律 8 bit（64 kbps），SQNR 为 <b>' + formatFixed2(alaw8.sqnrDb) + ' dB</b>，与当前基本持平。';
      } else if (diffA > 0) {
        tail = '若改用 A 律 8 bit（64 kbps），SQNR 为 <b>' + formatFixed2(alaw8.sqnrDb) +
          ' dB</b>，比当前高 <b>' + formatFixed2(diffA) + ' dB</b>。';
        if (sim.bits === 8) tail += '在相同 8 bit 码率下，A 律对小信号更友好。';
      } else {
        tail = '若改用 A 律 8 bit（64 kbps），SQNR 为 <b>' + formatFixed2(alaw8.sqnrDb) +
          ' dB</b>，比当前低 <b>' + formatFixed2(-diffA) + ' dB</b>。';
        if (sim.bits === 8) tail += '在相同 8 bit 码率下，这是 A 律为改善小信号而让出的满幅精度。';
      }
      var theoryExpr = sim.amplitude < 1
        ? '6.02N + 1.76 + 20lgA'
        : '6.02N + 1.76';
      html = '<b>A = ' + ampText + '，' + bitsText + ' bit 均匀量化</b>：仿真 SQNR = <b>' +
        sqnrText + ' dB</b>，与理论式 ' + theoryExpr + '（<b>' + formatFixed2(sim.sqnrTheoryDb) +
        ' dB</b>）相差 <b>' + theoryDiff.toFixed(2) + ' dB</b>。码率 R = ' + bitsText +
        ' × 8 kHz = <b>' + rateText + ' kbps</b>。' + tail;
    }
    dom.labInsight.innerHTML = html;

    // 同步给对比页的读图提示 / 无障碍文本（若存在）
    if (dom.chartWaveform) {
      dom.chartWaveform.setAttribute('aria-label',
        modeLabel + '，A = ' + ampText + '，' + bitsText + ' bit；原信号与重建信号的时域波形');
    }
    if (dom.chartHistogram) {
      dom.chartHistogram.setAttribute('aria-label',
        modeLabel + '，A = ' + ampText + '，' + bitsText + ' bit；量化误差分布直方图');
    }
  }

  function renderExplorer(value) {
    var code = PCM.alawCompress(value);
    var q = PCM.alawExpand(code);
    var sign = (code >> 7) & 1;
    var seg = (code >> 4) & 7;
    var level = code & 15;
    var thr = PCM.ALAW_THRESHOLDS;
    var lo = thr[seg];
    var hi = thr[seg + 1];
    var step = (hi - lo) / 16;
    var hex = '0x' + code.toString(16).toUpperCase().padStart(2, '0');

    dom.probeCode.textContent = hex;

    var bitLabels = ['S', '段2', '段1', '段0', '电3', '电2', '电1', '电0'];
    var bitClasses = ['sign', 'seg', 'seg', 'seg', 'level', 'level', 'level', 'level'];
    var bitsHtml = '';
    for (var i = 0; i < 8; i++) {
      var bit = (code >> (7 - i)) & 1;
      bitsHtml += '<span class="bit ' + bitClasses[i] + '">' +
        '<span class="bit-label">' + bitLabels[i] + '</span>' +
        '<span class="bit-value">' + bit + '</span>' +
        '</span>';
    }
    dom.probeBits.innerHTML = bitsHtml;
    dom.probeBits.setAttribute('aria-label',
      '码字 ' + hex + '，二进制 ' + code.toString(2).padStart(8, '0'));

    dom.probeX.textContent = value.toFixed(5);
    dom.probeSign.textContent = value === 0 ? '1（零按正）' : (sign ? '1（正）' : '0（负）');
    dom.probeSeg.textContent = String(seg);
    dom.probeSegRange.textContent = fractionText(lo) + ' ≤ |x| ' +
      (seg === 6 ? '≤ ' : '< ') + fractionText(hi);
    dom.probeLevel.textContent = level + ' / 15';
    dom.probeStep.textContent = fractionText(step);
    dom.probeQ.textContent = q.toFixed(6);
    dom.probeErr.textContent = formatSigned(value - q, 6);

    var note;
    if (value === 0) {
      note = 'x = 0 时，实训代码按 value ≥ 0 处理，因此符号位 S = 1；重建值 q = 1/2048 ≈ 0.000488。';
    } else if (Math.abs(value) >= 1) {
      note = '|x| = 1 落在第 6 段最高电平；实训编码表的段号 7 保留未用，因此重建值为 0.984375。';
    } else {
      note = '负值只改变符号位 S：压缩曲线与 |x| 相同。试探一个小幅度（如 0.01），观察它落入更细的段落。';
    }
    dom.probeNote.textContent = note;
    dom.compandingMeta.textContent = '|x| = ' + Math.abs(value).toFixed(2);
  }

  /* ------------------------------------------------------------------ */
  /* 实验日志                                                           */
  /* ------------------------------------------------------------------ */

  function validLogEntry(entry) {
    return !!entry &&
      (entry.mode === 'uniform' || entry.mode === 'alaw') &&
      Number.isFinite(entry.amplitude) &&
      Number.isFinite(entry.bits) &&
      Number.isFinite(entry.sqnr) &&
      Number.isFinite(entry.rate) &&
      Number.isFinite(entry.time);
  }

  function loadLogFromStorage() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        state.log = parsed.filter(validLogEntry).slice(0, MAX_LOG);
      }
    } catch (error) {
      // file:// 或隐私模式可能禁用 localStorage，这里静默降级。
      state.log = [];
    }
  }

  function saveLogToStorage() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.log.slice(0, MAX_LOG)));
    } catch (error) {
      // 忽略存储失败；当前会话内日志仍然可用。
    }
  }

  function renderLog() {
    var count = state.log.length;
    dom.logCount.textContent = count + ' 条';
    var hasEntries = count > 0;
    dom.logEmpty.hidden = hasEntries;
    dom.logList.hidden = !hasEntries;
    dom.logExport.disabled = !hasEntries;
    dom.logClear.disabled = !hasEntries;

    dom.logList.innerHTML = '';
    state.log.forEach(function (entry, index) {
      var li = document.createElement('li');
      li.className = 'log-item';

      var main = document.createElement('div');
      main.className = 'log-main';

      var title = document.createElement('div');
      title.className = 'log-title';
      var tag = document.createElement('span');
      tag.className = 'log-tag' + (entry.mode === 'alaw' ? ' alaw' : '');
      tag.textContent = (entry.mode === 'alaw' ? 'A 律' : '均匀') + ' · ' + entry.bits + ' bit';
      title.appendChild(tag);
      var titleText = document.createElement('span');
      titleText.textContent = 'A = ' + trimFixed(entry.amplitude, 2);
      title.appendChild(titleText);

      var sub = document.createElement('div');
      sub.className = 'log-sub';
      sub.textContent = timeText(entry.time) + ' · ' + formatRate(entry.rate) + ' kbps';

      main.appendChild(title);
      main.appendChild(sub);

      var sqnr = document.createElement('div');
      sqnr.className = 'log-sqnr';
      sqnr.textContent = formatFixed2(entry.sqnr);
      var unit = document.createElement('small');
      unit.textContent = 'dB';
      sqnr.appendChild(unit);

      li.appendChild(main);
      li.appendChild(sqnr);
      li.title = '第 ' + (count - index) + ' 条记录';
      dom.logList.appendChild(li);
    });
  }

  function recordRun() {
    computeAndRenderDOM();
    var sim = state.sim;
    if (!sim) return;
    var now = new Date();
    state.log.unshift({
      time: now.getTime(),
      mode: sim.mode,
      amplitude: sim.amplitude,
      bits: sim.bits,
      sqnr: sim.sqnrDb,
      rate: sim.bitrateKbps
    });
    if (state.log.length > MAX_LOG) state.log.length = MAX_LOG;
    saveLogToStorage();
    renderLog();

    // 指标卡轻微高亮
    if (dom.metrics) {
      var cards = Array.prototype.slice.call(dom.metrics.querySelectorAll('.metric'));
      cards.forEach(function (card) { card.classList.remove('is-flash'); });
      void dom.metrics.offsetWidth;
      cards.forEach(function (card) { card.classList.add('is-flash'); });
      window.setTimeout(function () {
        cards.forEach(function (card) { card.classList.remove('is-flash'); });
      }, 720);
    }

    if (dom.liveStatusText) {
      dom.liveStatusText.textContent = '已记录本次实验 · ' + timeText(now.getTime());
    }
    toast('已记录第 ' + state.log.length + ' 条：' +
      (sim.mode === 'alaw' ? 'A 律' : '均匀') + ' ' + sim.bits + ' bit，SQNR ' +
      formatFixed2(sim.sqnrDb) + ' dB');
  }

  function exportLogCsv() {
    if (!state.log.length) return;
    var lines = ['time,mode,amplitude,bits,sqnr_dB,rate_kbps'];
    state.log.slice().reverse().forEach(function (entry) {
      lines.push([
        dateTimeText(entry.time),
        entry.mode,
        trimFixed(entry.amplitude, 2),
        entry.bits,
        formatFixed2(entry.sqnr),
        formatRate(entry.rate)
      ].join(','));
    });
    if (downloadText('pcm_lab_log.csv', lines.join('\n') + '\n', 'text/csv', true)) {
      toast('已导出 ' + state.log.length + ' 条日志到 pcm_lab_log.csv');
    }
  }

  function clearLog() {
    if (!state.log.length) return;
    state.log = [];
    saveLogToStorage();
    renderLog();
    toast('实验日志已清空');
  }

  /* ------------------------------------------------------------------ */
  /* A 律压扩：分段表                                                   */
  /* ------------------------------------------------------------------ */

  function buildSegmentsTable() {
    var tbody = dom.segmentsTableBody;
    if (!tbody) return;
    var thr = PCM.ALAW_THRESHOLDS;
    tbody.innerHTML = '';
    for (var seg = 0; seg < 7; seg++) {
      var lo = thr[seg];
      var hi = thr[seg + 1];
      var step = (hi - lo) / 16;
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td>' + seg + '</td>' +
        '<td>' + seg.toString(2).padStart(3, '0') + '</td>' +
        '<td>' + fractionText(lo) + ' ≤ |x| ' + (seg === 6 ? '≤ ' : '< ') + fractionText(hi) + '</td>' +
        '<td>' + fractionText(step) + '</td>' +
        '<td>16</td>';
      tbody.appendChild(tr);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 规律对比：参考表、自动校验、CSV                                    */
  /* ------------------------------------------------------------------ */

  function findReference(group, bits) {
    return sweeps.reference.find(function (row) {
      if (row.group !== group) return false;
      if (bits === undefined) return true;
      return row.bits === bits;
    });
  }

  function buildReferenceTable() {
    var tbody = dom.referenceTableBody;
    if (!tbody) return;
    tbody.innerHTML = '';
    sweeps.reference.forEach(function (row) {
      var tr = document.createElement('tr');
      var dotColor = row.mode === 'uniform' ? 'var(--amber)' : 'var(--cyan)';
      tr.innerHTML =
        '<td><span class="cell-group"><span class="series-dot" style="background:' + dotColor + '"></span>' +
        row.groupLabel + '</span></td>' +
        '<td>' + trimFixed(row.amplitude, 2) + '</td>' +
        '<td>' + row.bits + '</td>' +
        '<td' + (row.theory === null ? ' class="muted"' : '') + '>' +
        (row.theory === null ? '—' : row.theory.toFixed(2)) + '</td>' +
        '<td class="sim-' + row.mode + '">' + row.sim.toFixed(2) + '</td>' +
        '<td>' + formatRate(row.rate) + '</td>';
      tbody.appendChild(tr);
    });
  }

  function buildValidations() {
    var uniformRows = sweeps.reference.filter(function (row) { return row.group === 'uniform'; });
    var fullAlaw = findReference('alaw_full');
    var smallUniform = findReference('uniform8_small');
    var smallAlaw = findReference('alaw8_small');
    var eight = findReference('uniform', 8);
    var expectedUniform = { 4: '25.21', 6: '38.30', 8: '50.23', 10: '62.21', 12: '74.79' };
    var refOk = uniformRows.every(function (row) {
      return row.sim.toFixed(2) === expectedUniform[row.bits];
    }) &&
      fullAlaw.sim.toFixed(2) === '38.57' &&
      smallUniform.sim.toFixed(2) === '29.77' &&
      smallAlaw.sim.toFixed(2) === '38.59';

    var maxDeviation = 0;
    uniformRows.forEach(function (row) {
      maxDeviation = Math.max(maxDeviation, Math.abs(row.sim - row.theory));
    });
    var theoryOk = maxDeviation < 1;

    var bitRows = sweeps.bits;
    var firstBit = bitRows[0];
    var lastBit = bitRows[bitRows.length - 1];
    var slopeTheory = (lastBit.theory - firstBit.theory) / (lastBit.bits - firstBit.bits);
    var increasing = bitRows.every(function (row, index) {
      return index === 0 || row.sim > bitRows[index - 1].sim;
    });
    var slopeOk = Math.abs(slopeTheory - 6.02) < 0.001 && increasing;

    var smallGain = smallAlaw.sim - smallUniform.sim;
    var gainOk = smallGain > 8 && smallAlaw.sim > smallUniform.sim;

    var checks = [
      {
        ok: eight.rate === 64 && FS === 8000,
        title: '标准条件与码率',
        detail: 'Fs = 8 000 Hz，f0 = 440 Hz，N = 16 000 点；8 bit × 8 kHz = ' +
          formatRate(eight.rate) + ' kbps。'
      },
      {
        ok: theoryOk,
        title: '均匀量化与闭式估计一致',
        detail: '4/6/8/10/12 bit 的仿真 SQNR 与 6.02N + 1.76 dB 的偏差均小于 1 dB（最大 ' +
          maxDeviation.toFixed(2) + ' dB）。'
      },
      {
        ok: slopeOk,
        title: '位数每增加 1 bit，SQNR 约提升 6 dB',
        detail: '理论斜率 ' + slopeTheory.toFixed(2) + ' dB/bit；仿真值从 ' +
          firstBit.sim.toFixed(2) + ' dB 单调递增到 ' + lastBit.sim.toFixed(2) + ' dB。'
      },
      {
        ok: refOk,
        title: '参考结果与实训 C 程序一致',
        detail: '4/6/8/10/12 bit 均匀量化、A 律满幅 A=1、小信号 A=0.1 共 8 项，保留两位小数后全部吻合。'
      },
      {
        ok: gainOk,
        title: 'A 律在小信号下显著占优',
        detail: 'A = 0.1 时：A 律 ' + smallAlaw.sim.toFixed(2) + ' dB，均匀 ' +
          smallUniform.sim.toFixed(2) + ' dB，提高 ' + smallGain.toFixed(2) + ' dB。'
      }
    ];

    var okCount = checks.filter(function (check) { return check.ok; }).length;
    dom.validationSummary.textContent = okCount + ' / ' + checks.length + ' 通过';
    dom.validationSummary.className = 'badge ' + (okCount === checks.length ? 'lime' : 'amber');

    dom.validationList.innerHTML = '';
    checks.forEach(function (check) {
      var li = document.createElement('li');
      li.className = 'check-item ' + (check.ok ? 'is-ok' : 'is-fail');
      li.setAttribute('aria-label', (check.ok ? '通过' : '未通过') + '：' + check.title + '。' + check.detail);

      var mark = document.createElement('span');
      mark.className = 'check-mark';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = check.ok ? '✓' : '!';

      var body = document.createElement('div');
      body.className = 'check-body';
      var title = document.createElement('b');
      title.className = 'check-title';
      title.textContent = check.title;
      var detail = document.createElement('span');
      detail.className = 'check-detail';
      detail.textContent = check.detail;
      body.appendChild(title);
      body.appendChild(detail);

      li.appendChild(mark);
      li.appendChild(body);
      dom.validationList.appendChild(li);
    });
  }

  /* ------------------------------------------------------------------ */
  /* 实训自测                                                           */
  /* ------------------------------------------------------------------ */

  function buildQuiz() {
    if (!dom.quizList) return;
    dom.quizList.innerHTML = '';
    QUESTIONS.forEach(function (question, qi) {
      var article = document.createElement('article');
      article.className = 'question';
      article.dataset.q = String(qi);

      var fieldset = document.createElement('fieldset');
      fieldset.className = 'q-fieldset';

      var legend = document.createElement('legend');
      legend.className = 'sr-only';
      legend.textContent = '第 ' + (qi + 1) + ' 题';

      var head = document.createElement('div');
      head.className = 'q-head';
      var num = document.createElement('span');
      num.className = 'q-num';
      num.setAttribute('aria-hidden', 'true');
      num.textContent = pad2(qi + 1);
      var text = document.createElement('p');
      text.className = 'q-text';
      text.textContent = question.question;
      head.appendChild(num);
      head.appendChild(text);

      var options = document.createElement('div');
      options.className = 'options';
      question.options.forEach(function (optionText, oi) {
        var label = document.createElement('label');
        label.className = 'option';
        var input = document.createElement('input');
        input.type = 'radio';
        input.name = 'quiz-q' + (qi + 1);
        input.value = String(oi);
        var mark = document.createElement('span');
        mark.className = 'option-mark';
        mark.setAttribute('aria-hidden', 'true');
        mark.textContent = LETTERS[oi];
        var span = document.createElement('span');
        span.className = 'option-text';
        span.textContent = optionText;
        label.appendChild(input);
        label.appendChild(mark);
        label.appendChild(span);
        options.appendChild(label);
      });

      var explain = document.createElement('div');
      explain.className = 'q-explain';
      explain.hidden = true;
      var explainTitle = document.createElement('b');
      explainTitle.textContent = '解析';
      var explainText = document.createElement('p');
      explainText.textContent = question.explain;
      explain.appendChild(explainTitle);
      explain.appendChild(explainText);

      fieldset.appendChild(legend);
      fieldset.appendChild(head);
      fieldset.appendChild(options);
      fieldset.appendChild(explain);
      article.appendChild(fieldset);
      dom.quizList.appendChild(article);
    });
    state.quizAnswers = new Array(QUESTIONS.length).fill(-1);
  }

  function syncQuizProgress() {
    if (!dom.quizSubmit) return;
    var total = QUESTIONS.length;
    var answered = 0;
    state.quizAnswers.forEach(function (answer) {
      if (answer >= 0) answered += 1;
    });
    dom.quizAnswered.textContent = '已作答 ' + answered + ' / ' + total;
    dom.quizProgressFill.style.width = (total ? answered / total * 100 : 0) + '%';
    dom.quizProgress.setAttribute('aria-valuenow', String(answered));
    if (!state.quizSubmitted) {
      dom.quizSubmit.disabled = answered < total;
      if (answered === 0) {
        dom.quizHint.textContent = '选择每道题的选项，全部作答后提交。';
      } else if (answered < total) {
        dom.quizHint.textContent = '还有 ' + (total - answered) + ' 题未作答。';
      } else {
        dom.quizHint.textContent = '已全部作答，点击「提交并查看解析」。';
      }
    }
  }

  function resetQuiz(showToast) {
    state.quizAnswers = new Array(QUESTIONS.length).fill(-1);
    state.quizSubmitted = false;
    if (dom.quizList) {
      Array.prototype.forEach.call(dom.quizList.querySelectorAll('.question'), function (card) {
        card.classList.remove('is-locked');
        Array.prototype.forEach.call(card.querySelectorAll('input'), function (input) {
          input.disabled = false;
          input.checked = false;
        });
        Array.prototype.forEach.call(card.querySelectorAll('.option'), function (option) {
          option.classList.remove('is-selected', 'is-correct', 'is-wrong');
        });
        var explain = card.querySelector('.q-explain');
        if (explain) explain.hidden = true;
      });
    }
    if (dom.quizScore) dom.quizScore.textContent = '—';
    if (dom.quizAccuracy) dom.quizAccuracy.textContent = '正确率 —';
    if (dom.quizFeedback) {
      dom.quizFeedback.hidden = true;
      dom.quizFeedback.textContent = '';
      dom.quizFeedback.className = 'quiz-feedback';
    }
    syncQuizProgress();
    if (showToast) toast('已重置自测，重新作答吧');
  }

  function onQuizChange(event) {
    var input = event.target && event.target.closest
      ? event.target.closest('input[type="radio"]')
      : null;
    if (!input || state.quizSubmitted) return;
    var questionEl = input.closest('.question');
    if (!questionEl) return;
    var qi = Number(questionEl.dataset.q);
    state.quizAnswers[qi] = Number(input.value);
    Array.prototype.forEach.call(questionEl.querySelectorAll('.option'), function (option) {
      option.classList.toggle('is-selected', option.contains(input));
    });
    syncQuizProgress();
  }

  function submitQuiz() {
    if (state.quizSubmitted) return;
    var unanswered = state.quizAnswers.filter(function (answer) { return answer < 0; }).length;
    if (unanswered > 0) {
      toast('还有 ' + unanswered + ' 题未作答');
      return;
    }
    state.quizSubmitted = true;
    var correct = 0;
    var total = QUESTIONS.length;

    QUESTIONS.forEach(function (question, qi) {
      var card = dom.quizList.querySelector('.question[data-q="' + qi + '"]');
      if (!card) return;
      var chosen = state.quizAnswers[qi];
      if (chosen === question.answer) correct += 1;
      card.classList.add('is-locked');
      Array.prototype.forEach.call(card.querySelectorAll('.option'), function (option, oi) {
        option.classList.remove('is-selected');
        var input = option.querySelector('input');
        if (input) input.disabled = true;
        if (oi === question.answer) option.classList.add('is-correct');
        if (oi === chosen && chosen !== question.answer) option.classList.add('is-wrong');
      });
      var explain = card.querySelector('.q-explain');
      if (explain) explain.hidden = false;
    });

    var pct = Math.round(correct / total * 100);
    dom.quizScore.textContent = String(correct);
    dom.quizAccuracy.textContent = '正确率 ' + pct + '%';
    dom.quizSubmit.disabled = true;
    dom.quizHint.textContent = '已提交。可以点「重新练习」再测一次。';

    var message;
    if (correct === total) {
      message = '全部正确！抽样定理、均匀量化与 A 律压扩的核心结论都已经掌握。';
    } else if (correct >= 6) {
      message = '不错，大部分概念已经掌握。回看错题解析，再把规律对比页的两张曲线读一遍。';
    } else if (correct >= 4) {
      message = '基础有了。建议回到实验台，亲手调一遍位数与幅度，再回来作答。';
    } else {
      message = '别急，先看实训指南与规律对比，再用实验台验证一次，效果会更好。';
    }
    dom.quizFeedback.hidden = false;
    dom.quizFeedback.className = 'quiz-feedback ' +
      (correct === total ? 'is-pass' : (correct >= 6 ? 'is-mid' : 'is-low'));
    dom.quizFeedback.innerHTML = '<b>' + correct + ' / ' + total + ' 题正确（正确率 ' +
      pct + '%）。</b> ' + message;

    toast('已提交：' + correct + ' / ' + total + ' 题正确');
    if (prefersReducedMotion()) {
      dom.quizFeedback.scrollIntoView({ block: 'nearest' });
    }
  }

  /* ------------------------------------------------------------------ */
  /* C 源码工具栏                                                       */
  /* ------------------------------------------------------------------ */

  function prepareSource() {
    if (!dom.cCode) return;
    state.rawC = dom.cCode.textContent.replace(/\r\n?/g, '\n').trim() + '\n';
    dom.cCode.textContent = state.rawC;
    dom.cLineCount.textContent = state.rawC.split('\n').length + ' 行 C 源码 · 与实训附录一致';
  }

  /* ------------------------------------------------------------------ */
  /* 事件绑定                                                           */
  /* ------------------------------------------------------------------ */

  function bindEvents() {
    dom.ampRange.addEventListener('input', function () {
      setAmplitudeFrom(this.value);
    });
    dom.ampNumber.addEventListener('change', function () {
      setAmplitudeFrom(this.value);
    });
    dom.ampNumber.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.blur();
      }
    });
    dom.ampChips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        setAmplitudeFrom(chip.dataset.amp);
      });
    });

    dom.modeRadios.forEach(function (radio) {
      radio.addEventListener('change', function () {
        if (!radio.checked) return;
        state.mode = radio.value === 'alaw' ? 'alaw' : 'uniform';
        syncLabControls();
        computeAndRenderDOM();
      });
    });

    dom.bitsRange.addEventListener('input', function () {
      setBitsFrom(this.value);
    });
    dom.bitsChips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        if (state.mode === 'alaw') return;
        setBitsFrom(chip.dataset.bits);
        computeAndRenderDOM();
      });
    });

    dom.runLab.addEventListener('click', recordRun);
    dom.resetLab.addEventListener('click', function () {
      state.amplitude = 1;
      state.bits = 8;
      state.mode = 'uniform';
      syncLabControls();
      computeAndRenderDOM();
      toast('已恢复标准参数：A = 1，N = 8 bit，均匀量化');
    });

    dom.probeRange.addEventListener('input', function () {
      setProbeFrom(this.value, 'range');
    });
    dom.probeNumber.addEventListener('change', function () {
      setProbeFrom(this.value, 'number');
    });
    dom.probeNumber.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.blur();
      }
    });
    dom.probeChips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        setProbeFrom(chip.dataset.probe, 'chip');
      });
    });

    dom.logExport.addEventListener('click', exportLogCsv);
    dom.logClear.addEventListener('click', clearLog);

    dom.copyCsv.addEventListener('click', function () {
      copyText(PCM.referenceCSV()).then(function () {
        toast('参考结果 CSV 已复制到剪贴板');
      }).catch(function () {
        toast('复制失败，请使用「下载参考 CSV」');
      });
    });
    dom.downloadCsv.addEventListener('click', function () {
      if (downloadText('pcm_results.csv', PCM.referenceCSV(), 'text/csv', true)) {
        toast('已下载 pcm_results.csv');
      }
    });

    if (dom.quizList) dom.quizList.addEventListener('change', onQuizChange);
    dom.quizSubmit.addEventListener('click', submitQuiz);
    dom.quizReset.addEventListener('click', function () {
      resetQuiz(true);
    });

    if (dom.copyCCode) {
      dom.copyCCode.addEventListener('click', function () {
        copyText(state.rawC).then(function () {
          toast('C 源码已复制到剪贴板');
        }).catch(function () {
          toast('复制失败，请下载 pcm_sim.c 查看');
        });
      });
    }
    if (dom.downloadCCode) {
      dom.downloadCCode.addEventListener('click', function () {
        if (downloadText('pcm_sim.c', state.rawC, 'text/x-csrc', false)) {
          toast('已下载 pcm_sim.c');
        }
      });
    }

    // 任何带 data-view 的按钮/链接都切换到对应视图
    document.addEventListener('click', function (event) {
      var trigger = event.target && event.target.closest
        ? event.target.closest('[data-view]')
        : null;
      if (!trigger) return;
      if (trigger.tagName === 'A') {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
      }
      showView(trigger.dataset.view);
    });

    window.addEventListener('hashchange', function () {
      var info = parseLocation();
      var changed = info.view !== state.view;
      if (changed) {
        showView(info.view, { updateHash: false, scroll: false });
      }
      if (changed && info.targetId) {
        var target = document.getElementById(info.targetId);
        if (target) {
          window.setTimeout(function () {
            target.scrollIntoView({
              behavior: prefersReducedMotion() ? 'auto' : 'smooth',
              block: 'start'
            });
          }, 20);
        }
      }
    });

    window.addEventListener('resize', function () {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(function () {
        drawChartsForCurrentView();
      }, 120);
    });
  }

  /* ------------------------------------------------------------------ */
  /* 初始化                                                             */
  /* ------------------------------------------------------------------ */

  function init() {
    cacheDom();

    if (dom.year) dom.year.textContent = String(new Date().getFullYear());

    buildSegmentsTable();
    buildReferenceTable();
    buildValidations();
    buildQuiz();
    prepareSource();
    loadLogFromStorage();
    renderLog();
    resetQuiz(false);

    var initial = parseLocation();
    applyView(initial.view);

    syncLabControls();
    syncProbeUI();
    computeAndRenderDOM();
    window.setTimeout(function () {
      drawChartsForCurrentView();
    }, 80);

    bindEvents();

    if (initial.targetId) {
      window.setTimeout(function () {
        var target = document.getElementById(initial.targetId);
        if (target) target.scrollIntoView({ block: 'start' });
      }, 120);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
