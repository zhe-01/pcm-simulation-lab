/*
 * pcm.js — PCM 量化信噪比仿真的纯计算内核
 *
 * 计算规则与实训文档附录中的 pcm_sim.c 保持一致：
 *   - 信号：x[k] = A * sin(2π f0 k / Fs)
 *   - 均匀量化：Δ = 2 / 2^N，q = round(x/Δ)·Δ，限幅到 ±(1 − Δ/2)
 *   - A 律压扩：1 位符号 + 3 位段落 + 4 位段内码（实训版 7 段 × 16 级）
 *   - SQNR：10·lg(信号功率 / 量化噪声功率)
 *
 * 浏览器中挂载为 window.PCMLab；Node 中可直接 require 用于测试。
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PCMLab = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULTS = Object.freeze({
    fs: 8000,
    f0: 440,
    samples: 16000,
    amplitude: 1,
    bits: 8,
    mode: 'uniform'
  });

  var BITS_OPTIONS = Object.freeze([4, 6, 8, 10, 12]);

  // 与 pcm_sim.c 中 THR[8] 完全一致：正半轴 7 个量化段的边界。
  var ALAW_THRESHOLDS = Object.freeze([
    0.0,
    1.0 / 64,
    2.0 / 64,
    4.0 / 64,
    8.0 / 64,
    16.0 / 64,
    32.0 / 64,
    1.0
  ]);

  function numberOr(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  function intOr(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  /** 与 C 程序 util_round 相同的“四舍五入（远离零）”。 */
  function roundHalfAway(value) {
    if (value >= 0) return Math.floor(value + 0.5);
    return Math.ceil(value - 0.5);
  }

  /** 生成单音正弦序列 x[k] = A sin(2π f0 k / Fs)。 */
  function generateSine(options) {
    var o = options || {};
    var fs = numberOr(o.fs, DEFAULTS.fs);
    var f0 = numberOr(o.f0, DEFAULTS.f0);
    var samples = Math.max(1, intOr(o.samples, DEFAULTS.samples));
    var amplitude = numberOr(o.amplitude, DEFAULTS.amplitude);
    if (!(fs > 0)) throw new RangeError('fs must be positive');
    var x = new Float64Array(samples);
    var omega = 2 * Math.PI * f0 / fs;
    for (var k = 0; k < samples; k++) {
      x[k] = amplitude * Math.sin(omega * k);
    }
    return x;
  }

  /** 单个样点的均匀量化：步长 step，输出最近量化电平并限幅。 */
  function uniformQuantizeValue(value, step) {
    var q = roundHalfAway(value / step) * step;
    var limit = 1 - step / 2;
    if (q > limit) q = limit;
    if (q < -limit) q = -limit;
    return q;
  }

  function uniformStep(bits) {
    return 2 / Math.pow(2, bits);
  }

  /** 整段序列的均匀量化，返回重建序列与步长。 */
  function uniformReconstruct(samples, bits) {
    var step = uniformStep(bits);
    var q = new Float64Array(samples.length);
    for (var k = 0; k < samples.length; k++) {
      q[k] = uniformQuantizeValue(samples[k], step);
    }
    return { q: q, step: step };
  }

  /**
   * A 律压缩：返回 8 bit 码字。
   * 位布局：bit7 符号（1=正） | bit6..4 段落（0..6） | bit3..0 段内电平（0..15）。
   */
  function alawCompress(value) {
    var sign = value >= 0 ? 1 : 0;
    var mag = Math.abs(value);
    if (mag > 1) mag = 1;
    var seg = 0;
    for (var s = 0; s < 7; s++) {
      if (mag >= ALAW_THRESHOLDS[s]) seg = s;
    }
    var lo = ALAW_THRESHOLDS[seg];
    var hi = ALAW_THRESHOLDS[seg + 1];
    var step = (hi - lo) / 16;
    var level = Math.floor((mag - lo) / step);
    if (level < 0) level = 0;
    if (level > 15) level = 15;
    return (sign << 7) | (seg << 4) | level;
  }

  /** A 律译码：由 8 bit 码字恢复段内中点的重建电平。 */
  function alawExpand(code) {
    if (!Number.isInteger(code) || code < 0 || code > 255) {
      throw new RangeError('A-law code must be an integer in [0, 255]');
    }
    var sign = (code >> 7) & 1;
    var seg = (code >> 4) & 7;
    var level = code & 15;
    if (seg > 6) throw new RangeError('A-law segment 7 is not used by pcm_sim.c');
    var lo = ALAW_THRESHOLDS[seg];
    var hi = ALAW_THRESHOLDS[seg + 1];
    var step = (hi - lo) / 16;
    var mag = lo + (level + 0.5) * step;
    return sign ? mag : -mag;
  }

  /** 整段序列的 A 律压扩，返回码字与重建序列。 */
  function alawReconstruct(samples) {
    var codes = new Uint8Array(samples.length);
    var q = new Float64Array(samples.length);
    for (var k = 0; k < samples.length; k++) {
      var code = alawCompress(samples[k]);
      codes[k] = code;
      q[k] = alawExpand(code);
    }
    return { codes: codes, q: q };
  }

  /** 统计信号功率、量化噪声功率与 SQNR（dB）。 */
  function analyze(samples, reconstructed) {
    var sp = 0;
    var ep = 0;
    var n = samples.length;
    for (var k = 0; k < n; k++) {
      var x = samples[k];
      var e = x - reconstructed[k];
      sp += x * x;
      ep += e * e;
    }
    var signalPower = sp / n;
    var noisePower = ep / n;
    var sqnrDb = noisePower > 0
      ? 10 * Math.log10(signalPower / noisePower)
      : Infinity;
    return {
      signalPower: signalPower,
      noisePower: noisePower,
      sqnrDb: sqnrDb
    };
  }

  /**
   * 运行一次完整仿真。
   * options: { amplitude, bits, mode: 'uniform'|'alaw', fs, f0, samples }
   */
  function simulate(options) {
    var o = options || {};
    var mode = o.mode === 'alaw' ? 'alaw' : 'uniform';
    var fs = numberOr(o.fs, DEFAULTS.fs);
    var f0 = numberOr(o.f0, DEFAULTS.f0);
    var samples = Math.max(1, intOr(o.samples, DEFAULTS.samples));
    var amplitude = Math.max(0.000001, numberOr(o.amplitude, DEFAULTS.amplitude));
    var bits = mode === 'alaw' ? 8 : clamp(intOr(o.bits, DEFAULTS.bits), 2, 16);

    var x = generateSine({ amplitude: amplitude, fs: fs, f0: f0, samples: samples });
    var reconstructed;
    var codes = null;
    var step = null;
    if (mode === 'alaw') {
      reconstructed = alawReconstruct(x);
      codes = reconstructed.codes;
    } else {
      reconstructed = uniformReconstruct(x, bits);
      step = reconstructed.step;
    }
    var q = reconstructed.q;
    var stats = analyze(x, q);

    return {
      mode: mode,
      amplitude: amplitude,
      bits: bits,
      fs: fs,
      f0: f0,
      samples: samples,
      durationSec: samples / fs,
      step: step,
      x: x,
      q: q,
      codes: codes,
      signalPower: stats.signalPower,
      noisePower: stats.noisePower,
      sqnrDb: stats.sqnrDb,
      // 满幅正弦的理论式为 6.02N + 1.76 dB；幅度回退 A 后信号功率按 A² 缩小，
      // 量化噪声功率近似不变，因此理论 SQNR 再叠加 20·lg(A) dB。
      sqnrTheoryDb: mode === 'uniform'
        ? 6.02 * bits + 1.76 + 20 * Math.log10(amplitude)
        : null,
      bitrateKbps: bits * fs / 1000
    };
  }

  /**
   * 标准对照实验：与 pcm_sim.c 写出的 pcm_results.csv 同序、同字段。
   * 返回 rows（保留原始精度）与可直接下载的 CSV 文本。
   */
  function referenceTable(fs) {
    var sampleRate = numberOr(fs, DEFAULTS.fs);
    var rows = [];
    BITS_OPTIONS.forEach(function (bits) {
      var sim = simulate({ amplitude: 1, bits: bits, mode: 'uniform', fs: sampleRate });
      rows.push({
        group: 'uniform',
        groupLabel: '满幅 · 均匀量化',
        amplitude: 1,
        mode: 'uniform',
        bits: bits,
        theory: sim.sqnrTheoryDb,
        sim: sim.sqnrDb,
        rate: sim.bitrateKbps
      });
    });
    var alawFull = simulate({ amplitude: 1, bits: 8, mode: 'alaw', fs: sampleRate });
    rows.push({
      group: 'alaw_full',
      groupLabel: '满幅 · A 律压扩',
      amplitude: 1,
      mode: 'alaw',
      bits: 8,
      theory: null,
      sim: alawFull.sqnrDb,
      rate: alawFull.bitrateKbps
    });
    var uniformSmall = simulate({ amplitude: 0.1, bits: 8, mode: 'uniform', fs: sampleRate });
    rows.push({
      group: 'uniform8_small',
      groupLabel: '小信号 · 均匀量化',
      amplitude: 0.1,
      mode: 'uniform',
      bits: 8,
      theory: null,
      sim: uniformSmall.sqnrDb,
      rate: uniformSmall.bitrateKbps
    });
    var alawSmall = simulate({ amplitude: 0.1, bits: 8, mode: 'alaw', fs: sampleRate });
    rows.push({
      group: 'alaw8_small',
      groupLabel: '小信号 · A 律压扩',
      amplitude: 0.1,
      mode: 'alaw',
      bits: 8,
      theory: null,
      sim: alawSmall.sqnrDb,
      rate: alawSmall.bitrateKbps
    });
    return rows;
  }

  function rateText(rate) {
    return Number.isInteger(rate) ? String(rate) : rate.toFixed(1);
  }

  function referenceCSV(fs) {
    var rows = referenceTable(fs);
    var lines = ['group,bits,sqnr_theory_dB,sqnr_sim_dB,rate_kbps'];
    rows.forEach(function (row) {
      lines.push([
        row.group,
        row.bits,
        row.theory === null ? '' : row.theory.toFixed(2),
        row.sim.toFixed(2),
        rateText(row.rate)
      ].join(','));
    });
    return lines.join('\n') + '\n';
  }

  /**
   * 幅度扫描：A 在 [0.01, 1] 上对数取点，比较 8 bit 均匀量化与 A 律。
   * 默认取 41 点，恰好包含 A = 0.01 / 0.1 / 1.0。
   */
  function amplitudeSweep(options) {
    var o = options || {};
    var fs = numberOr(o.fs, DEFAULTS.fs);
    var f0 = numberOr(o.f0, DEFAULTS.f0);
    var samples = Math.max(1, intOr(o.samples, DEFAULTS.samples));
    var bits = clamp(intOr(o.bits, 8), 2, 16);
    var count = Math.max(3, intOr(o.count, 41));
    var minAmp = 0.01;
    var maxAmp = 1;
    var out = [];
    for (var i = 0; i < count; i++) {
      var t = i / (count - 1);
      var amp = i === 0 ? minAmp : (i === count - 1 ? maxAmp : minAmp * Math.pow(maxAmp / minAmp, t));
      var x = generateSine({ amplitude: amp, fs: fs, f0: f0, samples: samples });
      var uniform = uniformReconstruct(x, bits);
      var alaw = alawReconstruct(x);
      out.push({
        amplitude: amp,
        uniform: analyze(x, uniform.q).sqnrDb,
        alaw: analyze(x, alaw.q).sqnrDb
      });
    }
    return out;
  }

  /** 位数扫描：N = 4..12 的满幅均匀量化，含整数位，便于画平滑曲线。 */
  function bitsSweep(options) {
    var o = options || {};
    var fs = numberOr(o.fs, DEFAULTS.fs);
    var f0 = numberOr(o.f0, DEFAULTS.f0);
    var samples = Math.max(1, intOr(o.samples, DEFAULTS.samples));
    var out = [];
    for (var bits = 4; bits <= 12; bits++) {
      var sim = simulate({
        amplitude: 1,
        bits: bits,
        mode: 'uniform',
        fs: fs,
        f0: f0,
        samples: samples
      });
      out.push({
        bits: bits,
        theory: sim.sqnrTheoryDb,
        sim: sim.sqnrDb,
        rate: sim.bitrateKbps
      });
    }
    return out;
  }

  return {
    DEFAULTS: DEFAULTS,
    BITS_OPTIONS: BITS_OPTIONS,
    ALAW_THRESHOLDS: ALAW_THRESHOLDS,
    roundHalfAway: roundHalfAway,
    generateSine: generateSine,
    uniformQuantizeValue: uniformQuantizeValue,
    uniformStep: uniformStep,
    uniformReconstruct: uniformReconstruct,
    alawCompress: alawCompress,
    alawExpand: alawExpand,
    alawReconstruct: alawReconstruct,
    analyze: analyze,
    simulate: simulate,
    referenceTable: referenceTable,
    referenceCSV: referenceCSV,
    amplitudeSweep: amplitudeSweep,
    bitsSweep: bitsSweep
  };
});
