'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { deobfuscateCode } = require('./helpers/target-engine.js');
const { assertSemanticEquivalence, countAstNodes } = require('../src/verify/semantic-check.js');

const FIXTURES_DIR = path.join(__dirname, 'fixtures');

function readFixture(name) {
  return fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8');
}

test('L3-01: 靶场 01（IIFE 常量数组 + 链式 XOR 解码器）前后语义 100% 等价且成功解码', () => {
  const obfuscated = readFixture('01_string_array_xor.js');
  const result = deobfuscateCode(obfuscated);

  assertSemanticEquivalence({
    obfuscated,
    deobfuscated: result.code,
    entryName: 'fnv1aHex',
    inputs: [[''], ['hello'], ['safe-ast-2026']],
  });

  // 同时校验前两组标准 FNV-1a 32-bit 真值
  assertSemanticEquivalence({
    obfuscated,
    deobfuscated: result.code,
    entryName: 'fnv1aHex',
    inputs: [[''], ['hello']],
    expectedOutputs: ['811c9dc5', '4f9f2cab'],
  });
  assert.ok(result.stats.decodedCalls >= 1, '应解码链式 XOR 调用');
  assert.match(result.code, /s\.charCodeAt\(i\)/);
  assert.match(result.code, /hash\.toString\(16\)\.padStart\(8,\s*"0"\)/);
});

test('L3-02: 靶场 02（OB 对象花指令 + 十六进制/Unicode）前后语义等价且消除花指令代理', () => {
  const obfuscated = readFixture('02_object_proxy_ob.js');
  const result = deobfuscateCode(obfuscated);

  assertSemanticEquivalence({
    obfuscated,
    deobfuscated: result.code,
    entryName: 'caesarChecksum',
    inputs: [['abc', 3], ['hello-2026', 13], ['xyz', 2]],
  });
  assert.doesNotMatch(result.code, /_0xProxy\.(add|mod|xor|mul|call1|prefix|sep)/);
  assert.doesNotMatch(result.code, /\\u0063|\\x2d|0x1a/);
});

test('L3-03: 靶场 03（for-switch 数组派发控制流 + 乱序 var）前后语义等价且消除 switch', () => {
  const obfuscated = readFixture('03_cf_flatten_array.js');
  const result = deobfuscateCode(obfuscated);

  assertSemanticEquivalence({
    obfuscated,
    deobfuscated: result.code,
    entryName: 'normalizeQuery',
    inputs: [['?b=2&a=1&c=3'], ['z=9&a=0'], ['']],
    expectedOutputs: ['a=1&b=2&c=3', 'a=0&z=9', ''],
  });
  assert.ok(result.stats.flattenedSwitches >= 1);
  assert.equal(countAstNodes(result.code, 'SwitchStatement'), 0, 'AST 中不应残留 SwitchStatement');
  assert.match(result.code, /\.indexOf\("="\)/);
  assert.match(result.code, /\.split\("&"\)/);
});

test('L3-04: 靶场 04（OB while-switch + split("|") + 死分支）前后语义等价且消除 switch 与死代码', () => {
  const obfuscated = readFixture('04_cf_flatten_while.js');
  const result = deobfuscateCode(obfuscated);

  assertSemanticEquivalence({
    obfuscated,
    deobfuscated: result.code,
    entryName: 'packStateToken',
    inputs: [['  alice  ', 42], ['', 7]],
    expectedOutputs: ['ALIC#42:5#alice', 'GUES#7:5#guest'],
  });
  assert.equal(countAstNodes(result.code, 'SwitchStatement'), 0, 'AST 中不应残留 SwitchStatement');
  assert.doesNotMatch(result.code, /NEVER_RUN|DEAD/);
});

test('L3-05: 靶场 05（B1~B4 全部语义陷阱混合样本）必须 100% 保持原语义，同时完成安全部分归一化', () => {
  const obfuscated = readFixture('05_scope_and_mutation_traps.js');
  const result = deobfuscateCode(obfuscated);

  assertSemanticEquivalence({
    obfuscated,
    deobfuscated: result.code,
    entryName: 'evaluateTraps',
    inputs: [
      [false, ['x', 'y']],
      [true, ['k']],
    ],
    expectedOutputs: [
      {
        mode: null,
        beforeInit: null,
        hoistedStr: 'ready',
        trace: 'unset|x-y',
        reversed: 'abc',
        nums: [true, true, true, 1887],
        deadHoistedType: 'undefined',
        chain: 'n1>n2',
      },
      {
        mode: 'active',
        beforeInit: null,
        hoistedStr: 'ready',
        trace: 'step0|active|k',
        reversed: 'abc',
        nums: [true, true, true, 1887],
        deadHoistedType: 'undefined',
        chain: 'n1>n2',
      },
    ],
  });
  // 安全部分（合法静态属性访问）仍应正常优化
  assert.match(result.code, /acc\.push/);
  assert.match(result.code, /items\.join/);
});

test('L3-06: 靶场 06（全套混淆叠加协议编解码器）多轮不动点收敛且语义 100% 等价', () => {
  const obfuscated = readFixture('06_combo_pipeline.js');
  const result = deobfuscateCode(obfuscated);

  assertSemanticEquivalence({
    obfuscated,
    deobfuscated: result.code,
    entryName: 'encodePacket',
    inputs: [
      ['auth', { ok: true, id: 1 }],
      ['sync', [1, 2, 3]],
    ],
  });
  assert.ok(result.stats.passes < 12, '多轮迭代应提前达到不动点收敛');
  assert.equal(countAstNodes(result.code, 'SwitchStatement'), 0, 'AST 中不应残留 SwitchStatement');
  assert.doesNotMatch(result.code, /_ops\.(mix|join2|ver)/);
  assert.match(result.code, /JSON\.stringify/);
  assert.match(result.code, /\.charCodeAt\(i\)/);
});
