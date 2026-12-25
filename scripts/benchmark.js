#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { deobfuscateCode, assertSemanticEquivalence, countAstNodes } = require('../src/index.js');

const FIXTURES_DIR = path.resolve(__dirname, '..', 'test', 'fixtures');

const BENCH_CASES = [
  {
    file: '01_string_array_xor.js',
    label: '常量数组 + 链式 XOR',
    entryName: 'fnv1aHex',
    inputs: [[''], ['hello'], ['safe-ast-2026']],
  },
  {
    file: '02_object_proxy_ob.js',
    label: 'OB 对象花指令 + 进制/Unicode',
    entryName: 'caesarChecksum',
    inputs: [['abc', 3], ['hello-2026', 13]],
  },
  {
    file: '03_cf_flatten_array.js',
    label: 'for-switch 数组派发平坦化',
    entryName: 'normalizeQuery',
    inputs: [['?b=2&a=1&c=3'], ['z=9&a=0']],
  },
  {
    file: '04_cf_flatten_while.js',
    label: 'while-switch (split) + 死分支',
    entryName: 'packStateToken',
    inputs: [['  alice  ', 42], ['', 7]],
  },
  {
    file: '05_scope_and_mutation_traps.js',
    label: 'B1~B4 语义陷阱混合样本',
    entryName: 'evaluateTraps',
    inputs: [[false, ['x', 'y']], [true, ['k']]],
  },
  {
    file: '06_combo_pipeline.js',
    label: '全套混淆叠加协议编解码',
    entryName: 'encodePacket',
    inputs: [['auth', { ok: true, id: 1 }], ['sync', [1, 2, 3]]],
  },
];

// 先做一次预热，消除首次 V8 JIT 与模块初始化抖动
deobfuscateCode('const warmup = 1 + 2;');

console.log('| 靶场样本 | 混淆类型 | 体积变化 (B) | Switch 节点 | 迭代轮次 | 命中总操作 | 耗时 (ms) | 语义等价 |');
console.log('| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |');

for (const item of BENCH_CASES) {
  const source = fs.readFileSync(path.join(FIXTURES_DIR, item.file), 'utf8');
  const switchBefore = countAstNodes(source, 'SwitchStatement');
  const result = deobfuscateCode(source);
  const switchAfter = countAstNodes(result.code, 'SwitchStatement');

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: item.entryName,
    inputs: item.inputs,
  });

  const s = result.stats;
  const totalOps =
    s.normalizedLiterals
    + s.inlinedConstants
    + s.foldedExpressions
    + s.decodedCalls
    + s.restoredProxies
    + s.normalizedMembers
    + s.prunedBranches
    + s.flattenedSwitches;

  console.log(
    `| \`${item.file}\` | ${item.label} | ${result.inputBytes} -> ${result.outputBytes} | ${switchBefore} -> ${switchAfter} | ${s.passes} | ${totalOps} | ${result.durationMs} | PASS (${item.inputs.length}) |`,
  );
}

if (process.argv.includes('--preview')) {
  const sample = fs.readFileSync(path.join(FIXTURES_DIR, '06_combo_pipeline.js'), 'utf8');
  console.log('\n=== PREVIEW: 06_combo_pipeline.js (DEOBFUSCATED) ===\n');
  console.log(deobfuscateCode(sample).code);
}
