/*
 * 运行：node tests/pcm.test.js
 * 校验 JS 内核与实训文档 pcm_sim.c 的参考输出一致。
 */
'use strict';

const assert = require('node:assert/strict');
const PCM = require('../assets/js/pcm.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (error) {
    console.error(`  ✗ ${name}`);
    console.error(error);
    process.exitCode = 1;
  }
}

const full = PCM.simulate({ amplitude: 1, mode: 'uniform', bits: 8 });
const smallUniform = PCM.simulate({ amplitude: 0.1, mode: 'uniform', bits: 8 });
const smallAlaw = PCM.simulate({ amplitude: 0.1, mode: 'alaw', bits: 8 });
const fullAlaw = PCM.simulate({ amplitude: 1, mode: 'alaw', bits: 8 });

console.log('PCM 内核测试');

test('信号：16000 点、2 s、440 Hz、满幅峰值 ±1', () => {
  assert.equal(full.samples, 16000);
  assert.equal(full.fs, 8000);
  assert.equal(full.f0, 440);
  assert.ok(Math.abs(full.durationSec - 2) < 1e-12);
  let peak = 0;
  for (let k = 0; k < full.x.length; k++) peak = Math.max(peak, Math.abs(full.x[k]));
  assert.ok(Math.abs(peak - 1) < 1e-9, `peak=${peak}`);
});

test('均匀量化：4/6/8/10/12 bit 与文档参考值一致', () => {
  const expected = [
    [4, 25.84, 25.21, 32],
    [6, 37.88, 38.30, 48],
    [8, 49.92, 50.23, 64],
    [10, 61.96, 62.21, 80],
    [12, 74.00, 74.79, 96]
  ];
  for (const [bits, theory, sim, rate] of expected) {
    const r = PCM.simulate({ amplitude: 1, bits, mode: 'uniform' });
    assert.equal(r.sqnrTheoryDb.toFixed(2), theory.toFixed(2));
    assert.equal(r.sqnrDb.toFixed(2), sim.toFixed(2));
    assert.equal(r.bitrateKbps, rate);
    assert.ok(Math.abs(r.sqnrDb - r.sqnrTheoryDb) < 1, `${bits} bit deviation`);
  }
});

test('均匀量化：Σe²/12 理论的数值抽样误差在 1 dB 内', () => {
  const delta = 2 / 256;
  assert.ok(Math.abs(full.step - delta) < 1e-15);
  assert.ok(Math.abs(full.step * full.step / 12 - 5.086263020833333e-6) < 1e-15);
});

test('均匀量化：限幅、量化步长与 4 bit 端点', () => {
  assert.equal(PCM.uniformQuantizeValue(1, 0.125), 0.9375);
  assert.equal(PCM.uniformQuantizeValue(-1, 0.125), -0.9375);
  assert.equal(PCM.uniformQuantizeValue(0.1, 0.125), 0.125);
  assert.equal(PCM.roundHalfAway(2.5), 3);
  assert.equal(PCM.roundHalfAway(-2.5), -3);
});

test('满幅 A 律 8 bit：38.57 dB / 64 kbps', () => {
  assert.equal(fullAlaw.bits, 8);
  assert.equal(fullAlaw.sqnrDb.toFixed(2), '38.57');
  assert.equal(fullAlaw.bitrateKbps, 64);
  assert.equal(fullAlaw.sqnrTheoryDb, null);
});

test('小信号 A = 0.1：均匀 29.77 dB，A 律 38.59 dB，改善约 8.8 dB', () => {
  assert.equal(smallUniform.sqnrDb.toFixed(2), '29.77');
  assert.equal(smallUniform.sqnrTheoryDb.toFixed(2), '29.92');
  assert.equal(smallAlaw.sqnrDb.toFixed(2), '38.59');
  assert.equal((smallAlaw.sqnrDb - smallUniform.sqnrDb).toFixed(1), '8.8');
  assert.ok(Math.abs(smallUniform.sqnrDb - smallUniform.sqnrTheoryDb) < 1);
});

test('A 律码字结构：1 符号 + 3 段落 + 4 段内码', () => {
  const code = PCM.alawCompress(0.1);
  assert.equal(code, 0xB9);
  assert.equal((code >> 7) & 1, 1);
  assert.equal((code >> 4) & 7, 3);
  assert.equal(code & 15, 9);
  assert.equal(PCM.alawExpand(code).toFixed(6), '0.099609');
  assert.equal(PCM.alawCompress(1), 0xEF);
  assert.equal(PCM.alawExpand(0xEF), 0.984375);
  assert.equal(PCM.alawCompress(0), 0x80);
  assert.ok(Math.abs(PCM.alawExpand(0x80) - 1 / 2048) < 1e-15);
});

test('A 律重建值均落在 [−1, 1]，且与原始样点误差有限', () => {
  for (const sim of [fullAlaw, smallAlaw]) {
    for (let k = 0; k < sim.q.length; k++) {
      assert.ok(sim.q[k] >= -1 && sim.q[k] <= 1);
      assert.ok(Number.isFinite(sim.q[k] - sim.x[k]));
    }
  }
});

test('参考对照表与 pcm_results.csv 内容一致', () => {
  const csv = PCM.referenceCSV();
  const lines = csv.trim().split('\n');
  assert.equal(lines[0], 'group,bits,sqnr_theory_dB,sqnr_sim_dB,rate_kbps');
  assert.equal(lines[1], 'uniform,4,25.84,25.21,32');
  assert.equal(lines[3], 'uniform,8,49.92,50.23,64');
  assert.equal(lines[5], 'uniform,12,74.00,74.79,96');
  assert.equal(lines[6], 'alaw_full,8,,38.57,64');
  assert.equal(lines[7], 'uniform8_small,8,,29.77,64');
  assert.equal(lines[8], 'alaw8_small,8,,38.59,64');
  assert.equal(lines.length, 9);
});

test('幅度扫描：对数取点包含 0.01 / 0.1 / 1.0', () => {
  const sweep = PCM.amplitudeSweep();
  assert.equal(sweep.length, 41);
  const pick = (amp) => sweep.reduce((a, b) =>
    Math.abs(b.amplitude - amp) < Math.abs(a.amplitude - amp) ? b : a
  );
  assert.equal(pick(0.01).amplitude, 0.01);
  assert.equal(pick(1).amplitude, 1);
  const atPointOne = pick(0.1);
  assert.equal(atPointOne.amplitude.toFixed(12), '0.100000000000');
  assert.equal(atPointOne.uniform.toFixed(2), '29.77');
  assert.equal(atPointOne.alaw.toFixed(2), '38.59');
  assert.equal(pick(1).uniform.toFixed(2), '50.23');
  assert.equal(pick(1).alaw.toFixed(2), '38.57');
});

test('位数扫描：4..12 位，理论值与仿真值均单调上升', () => {
  const sweep = PCM.bitsSweep();
  assert.equal(sweep.length, 9);
  for (let i = 1; i < sweep.length; i++) {
    assert.ok(sweep[i].altered === undefined);
    assert.ok(sweep[i].sim > sweep[i - 1].sim);
    assert.ok(Math.abs(sweep[i].theory - (6.02 * sweep[i].bits + 1.76)) < 1e-12);
  }
  const eight = sweep.find((row) => row.bits === 8);
  assert.equal(eight.rate, 64);
  assert.equal(eight.sim.toFixed(2), '50.23');
});

if (process.exitCode) {
  console.error('\n存在失败用例。');
} else {
  console.log(`\n全部通过：${passed} 个测试。`);
}
