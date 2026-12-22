/*
 * charts.js — PCM 实训网站的 Canvas 图表
 *
 * 无第三方依赖。所有绘图函数都只读取传入的数据，不修改数据。
 * 依赖全局 PCM（pcm.js）里的 A-law 函数。
 */
(function (root) {
  'use strict';

  var COLORS = {
    text: '#e6edf7',
    muted: '#93a4bd',
    faint: 'rgba(147, 164, 189, 0.55)',
    grid: 'rgba(148, 163, 184, 0.14)',
    gridSoft: 'rgba(148, 163, 184, 0.07)',
    axis: 'rgba(148, 163, 184, 0.32)',
    panel: 'rgba(255, 255, 255, 0.018)',
    cyan: '#5fe3d0',
    amber: '#ffb657',
    rose: '#ff7e9d',
    violet: '#a99cff',
    lime: '#b7e86b',
    blue: '#6fb7ff'
  };

  var FONT = '"Inter", "Segoe UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';

  function setupCanvas(canvas) {
    if (!canvas) return null;
    var rect = canvas.getBoundingClientRect();
    var cssW = Math.round(rect.width);
    var cssH = Math.round(rect.height);
    if (cssW < 40) return null;
    if (cssH < 40) {
      cssH = Number(canvas.dataset.height) || 300;
      if (rect.height < 40 && canvas.parentElement) {
        var parentRect = canvas.parentElement.getBoundingClientRect();
        if (parentRect.width < 1) return null;
      }
    }
    var dpr = Math.min(root.devicePixelRatio || 1, 2.5);
    var pixelW = Math.round(cssW * dpr);
    var pixelH = Math.round(cssH * dpr);
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    return { ctx: ctx, w: cssW, h: cssH };
  }

  function beginCanvas(canvas) {
    return setupCanvas(canvas);
  }

  function margins(overrides) {
    var base = { l: 52, r: 18, t: 18, b: 38 };
    if (overrides) {
      for (var key in overrides) {
        if (Object.prototype.hasOwnProperty.call(overrides, key)) base[key] = overrides[key];
      }
    }
    return base;
  }

  function plotRect(w, h, m) {
    return {
      x0: m.l,
      y0: m.t,
      x1: w - m.r,
      y1: h - m.b,
      w: Math.max(1, w - m.l - m.r),
      h: Math.max(1, h - m.t - m.b)
    };
  }

  function font(ctx, size, weight) {
    ctx.font = (weight || 400) + ' ' + size + 'px ' + FONT;
  }

  function label(ctx, text, x, y, options) {
    var o = options || {};
    font(ctx, o.size || 11, o.weight || 500);
    ctx.fillStyle = o.color || COLORS.muted;
    ctx.textAlign = o.align || 'center';
    ctx.textBaseline = o.baseline || 'middle';
    ctx.fillText(text, x, y);
  }

  function line(ctx, x0, y0, x1, y1, color, width, dash) {
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash(dash || []);
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 1;
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
  }

  function roundedRect(ctx, x, y, w, h, r) {
    var radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function plotBackground(ctx, p) {
    ctx.save();
    ctx.fillStyle = COLORS.panel;
    roundedRect(ctx, p.x0 - 6, p.y0 - 6, p.w + 12, p.h + 12, 12);
    ctx.fill();
    ctx.restore();
  }

  function clipPlot(ctx, p) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(p.x0 - 1, p.y0 - 1, p.w + 2, p.h + 2);
    ctx.clip();
  }

  function niceStep(raw) {
    if (!(raw > 0)) return 1;
    var mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var norm = raw / mag;
    var nice;
    if (norm <= 1) nice = 1;
    else if (norm <= 2) nice = 2;
    else if (norm <= 2.5) nice = 2.5;
    else if (norm <= 5) nice = 5;
    else nice = 10;
    return nice * mag;
  }

  function niceBounds(min, max, targetTicks) {
    if (!(max > min)) max = min + 1;
    var raw = (max - min) / Math.max(2, targetTicks || 5);
    var step = niceStep(raw);
    var lo = Math.floor(min / step) * step;
    var hi = Math.ceil(max / step) * step;
    // 浮点误差清理，避免出现 0.30000000000000004 之类的刻度。
    var decimals = Math.max(0, -Math.floor(Math.log10(step)) + 1);
    lo = Number(lo.toFixed(decimals));
    hi = Number(hi.toFixed(decimals));
    var ticks = [];
    var count = Math.round((hi - lo) / step);
    for (var i = 0; i <= count; i++) {
      ticks.push(Number((lo + i * step).toFixed(decimals)));
    }
    return { min: lo, max: hi, step: step, ticks: ticks };
  }

  function formatAxisNumber(value, step) {
    if (Math.abs(value) < 1e-12) return '0';
    if (step >= 1) return String(Math.round(value));
    if (step >= 0.1) return value.toFixed(1);
    if (step >= 0.01) return value.toFixed(2);
    return value.toFixed(3);
  }

  function formatAmplitude(value) {
    if (value === 0) return '0';
    var abs = Math.abs(value);
    if (abs >= 0.01) return value.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
    return value.toExponential(1);
  }

  function trimFixed(value, digits) {
    return value.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '');
  }

  /**
   * 时域波形：前 windowSamples 个点（默认 80 点，即 10 ms）。
   * 同时画出原信号与重建信号的阶梯保持波形。
   */
  function drawWaveform(canvas, sim, options) {
    var c = beginCanvas(canvas);
    if (!c || !sim) return;
    var ctx = c.ctx;
    var w = c.w;
    var h = c.h;
    var o = options || {};
    var p = plotRect(w, h, margins({ l: 46, r: 16, t: 16, b: 38 }));
    var n = Math.min(sim.x.length, Math.max(2, o.windowSamples || 80));
    var yMax = 1.08;
    var xOf = function (k) {
      return p.x0 + (k / n) * p.w;
    };
    var yOf = function (v) {
      return p.y0 + ((yMax - v) / (2 * yMax)) * p.h;
    };

    plotBackground(ctx, p);

    // 横向网格与刻度
    var yTicks = [-1, -0.5, 0, 0.5, 1];
    for (var i = 0; i < yTicks.length; i++) {
      var yy = yOf(yTicks[i]);
      line(ctx, p.x0, yy, p.x1, yy, yTicks[i] === 0 ? COLORS.axis : COLORS.grid, 1, []);
      label(ctx, String(yTicks[i]), p.x0 - 9, yy, {
        align: 'right',
        size: 10.5,
        color: COLORS.faint
      });
    }

    // 纵向网格（时间：ms）
    var xTickCount = w < 420 ? 2 : 4;
    for (var j = 0; j <= xTickCount; j++) {
      var k = (j / xTickCount) * n;
      var xx = xOf(k);
      line(ctx, xx, p.y0, xx, p.y1, COLORS.grid, 1, []);
      var ms = (k / sim.fs) * 1000;
      var text = j === 0 ? '0' : trimFixed(ms, 2);
      label(ctx, text, xx, p.y1 + 17, { size: 10.5, color: COLORS.faint });
    }
    if (w >= 420) {
      label(ctx, '时间 / ms', p.x1, p.y1 + 32, {
        align: 'right',
        size: 10,
        color: COLORS.faint
      });
    }

    clipPlot(ctx, p);

    // 零线
    line(ctx, p.x0, yOf(0), p.x1, yOf(0), COLORS.axis, 1, []);

    // 原信号：连续样点连线
    ctx.save();
    ctx.beginPath();
    ctx.strokeStyle = COLORS.cyan;
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (var a = 0; a < n; a++) {
      var px = xOf(a);
      var py = yOf(sim.x[a]);
      if (a === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();

    // 重建信号：零阶保持阶梯
    ctx.save();
    ctx.beginPath();
    ctx.strokeStyle = COLORS.amber;
    ctx.lineWidth = 1.7;
    ctx.lineJoin = 'round';
    ctx.moveTo(xOf(0), yOf(sim.q[0]));
    for (var b = 1; b < n; b++) {
      ctx.lineTo(xOf(b), yOf(sim.q[b - 1]));
      ctx.lineTo(xOf(b), yOf(sim.q[b]));
    }
    ctx.lineTo(xOf(n), yOf(sim.q[n - 1]));
    ctx.stroke();
    ctx.restore();

    // 重建样点
    ctx.save();
    for (var d = 0; d < n; d++) {
      ctx.beginPath();
      ctx.arc(xOf(d), yOf(sim.q[d]), 2.1, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.amber;
      ctx.fill();
      ctx.strokeStyle = 'rgba(10, 16, 28, 0.75)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
    ctx.restore();

    ctx.restore();
  }

  /**
   * 量化误差直方图：对全部 16000 个样点统计 e = x − q。
   */
  function drawErrorHistogram(canvas, sim) {
    var c = beginCanvas(canvas);
    if (!c || !sim) return;
    var ctx = c.ctx;
    var w = c.w;
    var h = c.h;
    var p = plotRect(w, h, margins({ l: 56, r: 18, t: 18, b: 40 }));

    var n = sim.x.length;
    var maxAbs = 0;
    var errors = new Float64Array(n);
    for (var k = 0; k < n; k++) {
      var e = sim.x[k] - sim.q[k];
      errors[k] = e;
      var abs = Math.abs(e);
      if (abs > maxAbs) maxAbs = abs;
    }

    plotBackground(ctx, p);

    if (maxAbs < 1e-12) {
      label(ctx, '当前配置下误差为 0', (p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, {
        size: 13,
        color: COLORS.muted
      });
      return;
    }

    var bins = 32;
    var counts = new Array(bins).fill(0);
    var span = maxAbs * 2;
    for (var i = 0; i < n; i++) {
      var idx = Math.floor(((errors[i] + maxAbs) / span) * bins);
      if (idx < 0) idx = 0;
      if (idx >= bins) idx = bins - 1;
      counts[idx] += 1;
    }
    var maxCount = 0;
    for (var q = 0; q < bins; q++) {
      if (counts[q] > maxCount) maxCount = counts[q];
    }
    var yBounds = niceBounds(0, maxCount, 4);

    var yOf = function (count) {
      return p.y1 - (count / yBounds.max) * p.h;
    };
    var xOf = function (value) {
      return p.x0 + ((value + maxAbs) / span) * p.w;
    };

    // 网格与 y 刻度
    for (var t = 0; t < yBounds.ticks.length; t++) {
      var tv = yBounds.ticks[t];
      var yy = yOf(tv);
      line(ctx, p.x0, yy, p.x1, yy, tv === 0 ? COLORS.axis : COLORS.grid, 1, []);
      label(ctx, formatAxisNumber(tv, yBounds.step), p.x0 - 9, yy, {
        align: 'right',
        size: 10.5,
        color: COLORS.faint
      });
    }

    // 直方柱
    var binW = p.w / bins;
    var gap = binW > 8 ? 2 : (binW > 4 ? 1 : 0);
    ctx.save();
    for (var b = 0; b < bins; b++) {
      if (counts[b] === 0) continue;
      var top = yOf(counts[b]);
      var bh = p.y1 - top;
      var bx = p.x0 + b * binW + gap / 2;
      var bw = Math.max(1, binW - gap);
      var grad = ctx.createLinearGradient(0, top, 0, p.y1);
      grad.addColorStop(0, 'rgba(255, 126, 157, 0.95)');
      grad.addColorStop(1, 'rgba(255, 126, 157, 0.38)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      roundedRect(ctx, bx, top, bw, bh, Math.min(3, bw / 2));
      ctx.fill();
    }
    ctx.restore();

    // 零误差参考线
    var zeroX = xOf(0);
    line(ctx, zeroX, p.y0, zeroX, p.y1, 'rgba(230, 237, 247, 0.4)', 1.2, [4, 4]);

    // x 刻度
    var xTickValues = w < 400
      ? [-maxAbs, 0, maxAbs]
      : [-maxAbs, -maxAbs / 2, 0, maxAbs / 2, maxAbs];
    for (var x = 0; x < xTickValues.length; x++) {
      var v = xTickValues[x];
      label(ctx, formatAmplitude(v), xOf(v), p.y1 + 17, {
        size: 10.5,
        color: COLORS.faint
      });
    }
    if (w >= 420) {
      label(ctx, '量化误差 e = x − q', p.x1, p.y1 + 33, {
        align: 'right',
        size: 10,
        color: COLORS.faint
      });
    }
  }

  /**
   * A 律压扩传输特性：正半轴阶梯曲线、理想直线与段落边界。
   * options.probeMagnitude：可选，在图上标出某个 |x| 对应的重建电平。
   */
  function drawCompanding(canvas, options) {
    var PCM = root.PCMLab;
    var c = beginCanvas(canvas);
    if (!c || !PCM) return;
    var ctx = c.ctx;
    var w = c.w;
    var h = c.h;
    var o = options || {};
    var thr = PCM.ALAW_THRESHOLDS;
    var p = plotRect(w, h, margins({ l: 58, r: 20, t: 20, b: 42 }));

    var xOf = function (v) {
      return p.x0 + Math.max(0, Math.min(1, v)) * p.w;
    };
    var yOf = function (v) {
      return p.y1 - Math.max(0, Math.min(1, v)) * p.h;
    };

    plotBackground(ctx, p);

    // 段落交替底色
    for (var s = 0; s < 7; s++) {
      if (s % 2 === 0) continue;
      ctx.save();
      ctx.fillStyle = 'rgba(95, 227, 208, 0.035)';
      ctx.fillRect(xOf(thr[s]), p.y0, xOf(thr[s + 1]) - xOf(thr[s]), p.h);
      ctx.restore();
    }

    // 横向网格
    var yTicks = [0, 0.25, 0.5, 0.75, 1];
    var yLabels = ['0', '1/4', '1/2', '3/4', '1'];
    for (var i = 0; i < yTicks.length; i++) {
      var yy = yOf(yTicks[i]);
      line(ctx, p.x0, yy, p.x1, yy, i === 0 ? COLORS.axis : COLORS.grid, 1, []);
      label(ctx, yLabels[i], p.x0 - 9, yy, {
        align: 'right',
        size: 10.5,
        color: COLORS.faint
      });
    }

    // 段落边界与 x 刻度
    var xTicks = [0, 1 / 64, 1 / 16, 1 / 4, 1 / 2, 1];
    // 1/64 与 0 在窄屏上会挤在一起：保留该段边界刻线，但省略其文字标签。
    var xLabels = ['0', '', '1/16', '1/4', '1/2', '1'];
    for (var j = 0; j < xTicks.length; j++) {
      var xx = xOf(xTicks[j]);
      line(ctx, xx, p.y0, xx, p.y1, j === 0 ? COLORS.axis : COLORS.grid, 1, []);
      label(ctx, xLabels[j], xx, p.y1 + 17, {
        size: 10.5,
        color: COLORS.faint
      });
    }

    // 轴标题
    label(ctx, '输入幅度 |x|', p.x1, p.y1 + 33, {
      align: 'right',
      size: 10,
      color: COLORS.faint
    });
    ctx.save();
    font(ctx, 10, 500);
    ctx.fillStyle = COLORS.faint;
    ctx.translate(13, p.y0 + p.h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('重建幅度 |q|', 0, 0);
    ctx.restore();

    clipPlot(ctx, p);

    // 理想直线 y = x
    line(ctx, p.x0, p.y1, p.x1, p.y0, 'rgba(169, 156, 255, 0.75)', 1.4, [6, 5]);

    // 阶梯重建曲线（7 段 × 16 级）
    ctx.save();
    ctx.beginPath();
    ctx.strokeStyle = COLORS.cyan;
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    var started = false;
    for (var seg = 0; seg < 7; seg++) {
      var lo = thr[seg];
      var hi = thr[seg + 1];
      var step = (hi - lo) / 16;
      for (var lv = 0; lv < 16; lv++) {
        var xa = lo + lv * step;
        var xb = xa + step;
        var qv = lo + (lv + 0.5) * step;
        if (!started) {
          ctx.moveTo(xOf(xa), yOf(qv));
          started = true;
        } else {
          ctx.lineTo(xOf(xa), yOf(qv));
        }
        ctx.lineTo(xOf(xb), yOf(qv));
      }
    }
    ctx.stroke();
    ctx.restore();

    // 探测点
    if (typeof o.probeMagnitude === 'number' && isFinite(o.probeMagnitude)) {
      var probe = Math.max(0, Math.min(1, Math.abs(o.probeMagnitude)));
      var code = PCM.alawCompress(probe);
      var level = PCM.alawExpand(code);
      var px = xOf(probe);
      line(ctx, px, p.y0, px, p.y1, 'rgba(255, 182, 87, 0.5)', 1.1, [3, 4]);
      line(ctx, p.x0, yOf(level), px, yOf(level), 'rgba(255, 182, 87, 0.35)', 1.1, [3, 4]);
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, yOf(level), 4.6, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.amber;
      ctx.fill();
      ctx.strokeStyle = 'rgba(10, 16, 28, 0.9)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  /**
   * 幅度扫描：8 bit 均匀量化 vs A 律压扩的 SQNR-幅度曲线。
   * x 轴为对数幅度 0.01 → 1。
   */
  function drawAmplitudeSweep(canvas, rows, options) {
    var c = beginCanvas(canvas);
    if (!c || !rows || !rows.length) return;
    var ctx = c.ctx;
    var w = c.w;
    var h = c.h;
    var o = options || {};
    var p = plotRect(w, h, margins({ l: 56, r: 18, t: 20, b: 42 }));

    var minLog = Math.log10(0.01);
    var maxLog = Math.log10(1);
    var values = [];
    for (var i = 0; i < rows.length; i++) {
      values.push(rows[i].uniform, rows[i].alaw);
    }
    var yBounds = niceBounds(Math.min.apply(null, values), Math.max.apply(null, values), 8);

    var xOf = function (amp) {
      return p.x0 + ((Math.log10(amp) - minLog) / (maxLog - minLog)) * p.w;
    };
    var yOf = function (v) {
      return p.y1 - ((v - yBounds.min) / (yBounds.max - yBounds.min)) * p.h;
    };

    plotBackground(ctx, p);

    // y 网格
    for (var t = 0; t < yBounds.ticks.length; t++) {
      var tv = yBounds.ticks[t];
      var yy = yOf(tv);
      line(ctx, p.x0, yy, p.x1, yy, COLORS.grid, 1, []);
      label(ctx, formatAxisNumber(tv, yBounds.step), p.x0 - 9, yy, {
        align: 'right',
        size: 10.5,
        color: COLORS.faint
      });
    }

    // x 轴对数刻度
    var xTicks = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1];
    for (var x = 0; x < xTicks.length; x++) {
      var xx = xOf(xTicks[x]);
      line(ctx, xx, p.y0, xx, p.y1, COLORS.gridSoft, 1, []);
      label(ctx, String(xTicks[x]), xx, p.y1 + 17, {
        size: 10.5,
        color: COLORS.faint
      });
    }

    // 轴标题
    label(ctx, '输入幅度 A（对数刻度）', p.x1, p.y1 + 34, {
      align: 'right',
      size: 10,
      color: COLORS.faint
    });
    ctx.save();
    font(ctx, 10, 500);
    ctx.fillStyle = COLORS.faint;
    ctx.translate(13, p.y0 + p.h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SQNR / dB', 0, 0);
    ctx.restore();

    // 参考幅度 A = 0.1
    var marker = o.markerAmplitude || 0.1;
    var markerX = xOf(marker);
    line(ctx, markerX, p.y0, markerX, p.y1, 'rgba(255, 255, 255, 0.22)', 1, [4, 4]);
    label(ctx, 'A=' + trimFixed(marker, 2), markerX + 6, p.y0 + 10, {
      align: 'left',
      size: 10.5,
      color: COLORS.muted
    });

    clipPlot(ctx, p);

    function seriesPath(key, color) {
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (var k = 0; k < rows.length; k++) {
        var px = xOf(rows[k].amplitude);
        var py = yOf(rows[k][key]);
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }
    seriesPath('uniform', COLORS.amber);
    seriesPath('alaw', COLORS.cyan);

    // A = 0.1 处标记两点
    var nearest = rows[0];
    for (var k = 1; k < rows.length; k++) {
      if (Math.abs(rows[k].amplitude - marker) < Math.abs(nearest.amplitude - marker)) {
        nearest = rows[k];
      }
    }
    var mxx = xOf(nearest.amplitude);
    [['uniform', COLORS.amber], ['alaw', COLORS.cyan]].forEach(function (pair) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(mxx, yOf(nearest[pair[0]]), 4.2, 0, Math.PI * 2);
      ctx.fillStyle = pair[1];
      ctx.fill();
      ctx.strokeStyle = '#0b1220';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    });

    ctx.restore();
  }

  /**
   * 位数扫描：4..12 bit 的理论曲线与仿真点；可用 markerBits 标出当前设置。
   */
  function drawBitsSweep(canvas, rows, options) {
    var c = beginCanvas(canvas);
    if (!c || !rows || !rows.length) return;
    var ctx = c.ctx;
    var w = c.w;
    var h = c.h;
    var o = options || {};
    var p = plotRect(w, h, margins({ l: 56, r: 18, t: 20, b: 42 }));

    var minBits = rows[0].bits;
    var maxBits = rows[rows.length - 1].bits;
    var values = [];
    for (var i = 0; i < rows.length; i++) {
      values.push(rows[i].theory, rows[i].sim);
    }
    var yBounds = niceBounds(Math.min.apply(null, values), Math.max.apply(null, values), 6);

    var xOf = function (bits) {
      return p.x0 + ((bits - minBits) / (maxBits - minBits)) * p.w;
    };
    var yOf = function (v) {
      return p.y1 - ((v - yBounds.min) / (yBounds.max - yBounds.min)) * p.h;
    };

    plotBackground(ctx, p);

    for (var t = 0; t < yBounds.ticks.length; t++) {
      var tv = yBounds.ticks[t];
      var yy = yOf(tv);
      line(ctx, p.x0, yy, p.x1, yy, COLORS.grid, 1, []);
      label(ctx, formatAxisNumber(tv, yBounds.step), p.x0 - 9, yy, {
        align: 'right',
        size: 10.5,
        color: COLORS.faint
      });
    }

    var every = p.w < 380 ? 2 : 1;
    for (var k = 0; k < rows.length; k++) {
      var bits = rows[k].bits;
      if ((bits - minBits) % every !== 0 && bits !== maxBits) continue;
      var xx = xOf(bits);
      line(ctx, xx, p.y0, xx, p.y1, COLORS.gridSoft, 1, []);
      label(ctx, String(bits), xx, p.y1 + 17, {
        size: 10.5,
        color: COLORS.faint
      });
    }

    label(ctx, '量化位数 N / bit', p.x1, p.y1 + 34, {
      align: 'right',
      size: 10,
      color: COLORS.faint
    });
    ctx.save();
    font(ctx, 10, 500);
    ctx.fillStyle = COLORS.faint;
    ctx.translate(13, p.y0 + p.h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SQNR / dB', 0, 0);
    ctx.restore();

    // 当前位数参考线
    if (typeof o.markerBits === 'number' && o.markerBits >= minBits && o.markerBits <= maxBits) {
      var markerX = xOf(o.markerBits);
      line(ctx, markerX, p.y0, markerX, p.y1, 'rgba(255, 255, 255, 0.22)', 1, [4, 4]);
    }

    clipPlot(ctx, p);

    // 理论线：虚线
    ctx.save();
    ctx.beginPath();
    ctx.strokeStyle = COLORS.violet;
    ctx.lineWidth = 1.8;
    ctx.setLineDash([6, 5]);
    for (var a = 0; a < rows.length; a++) {
      var px = xOf(rows[a].bits);
      var py = yOf(rows[a].theory);
      if (a === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();

    // 仿真折线与点
    ctx.save();
    ctx.beginPath();
    ctx.strokeStyle = COLORS.amber;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    for (var b = 0; b < rows.length; b++) {
      var sx = xOf(rows[b].bits);
      var sy = yOf(rows[b].sim);
      if (b === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.restore();

    ctx.save();
    for (var cidx = 0; cidx < rows.length; cidx++) {
      var dx = xOf(rows[cidx].bits);
      var dy = yOf(rows[cidx].sim);
      ctx.beginPath();
      ctx.arc(dx, dy, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.amber;
      ctx.fill();
      ctx.strokeStyle = '#0b1220';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
    if (typeof o.markerBits === 'number') {
      var current = rows.find(function (row) { return row.bits === o.markerBits; });
      if (current) {
        ctx.beginPath();
        ctx.arc(xOf(current.bits), yOf(current.sim), 6.6, 0, Math.PI * 2);
        ctx.strokeStyle = COLORS.cyan;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }
    ctx.restore();

    ctx.restore();
  }

  root.PCMCharts = {
    COLORS: COLORS,
    drawWaveform: drawWaveform,
    drawErrorHistogram: drawErrorHistogram,
    drawCompanding: drawCompanding,
    drawAmplitudeSweep: drawAmplitudeSweep,
    drawBitsSweep: drawBitsSweep
  };
})(typeof window !== 'undefined' ? window : globalThis);
