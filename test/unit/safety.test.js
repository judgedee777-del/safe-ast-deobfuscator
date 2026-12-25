'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { deobfuscateCode } = require('../helpers/target-engine.js');
const { assertSemanticEquivalence } = require('../../src/verify/semantic-check.js');

test('L2-01: 非法标识符属性名与对象键保持引号形态，不破坏语法', () => {
  const source = `
    function readSpecial(obj) {
      const map = { "not-valid": obj["not-valid"], "1a": obj["1a"] };
      return map["not-valid"] + ":" + map["1a"];
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'readSpecial',
    inputs: [[{ 'not-valid': 'x', '1a': 'y' }]],
    expectedOutputs: ['x:y'],
  });
  assert.match(result.code, /"not-valid"/);
  assert.match(result.code, /"1a"/);
});

test('L2-02: 动态数组下标访问保持不变', () => {
  const source = `
    const pick = (function (r) {
      return function (index) { return r[index]; };
    })(["first", "second"]);
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'pick',
    inputs: [[0], [1]],
    expectedOutputs: ['first', 'second'],
  });
  assert.match(result.code, /r\[index\]/);
});

test('L2-03: 数组写上下文（赋值/delete/自增）拒绝内联', () => {
  const source = `
    const mutate = (function (r) {
      return function () {
        r[0] = "changed";
        delete r[1];
        r[2]++;
        return [r[0], r[1], r[2]];
      };
    })(["safe", "drop", 1]);
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'mutate',
    inputs: [[]],
    expectedOutputs: [['changed', undefined, 2]],
  });
  assert.match(result.code, /r\[0\] = "changed"/);
});

test('L2-04: 被重赋值或调用原地变异方法的数组参数整组放弃内联', () => {
  const source = `
    const testMutation = (function (a, b) {
      return function () {
        a = ["reassigned"];
        b.reverse();
        return [a[0], b[0]];
      };
    })(["orig"], ["first", "last"]);
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'testMutation',
    inputs: [[]],
    expectedOutputs: [['reassigned', 'last']],
  });
  assert.match(result.code, /a\[0\]/);
  assert.match(result.code, /b\[0\]/);
});

test('L2-05: 通过别名逃逸的数组参数放弃内联', () => {
  const source = `
    const testAlias = (function (r) {
      return function () {
        const alias = r;
        alias[0] = "evil";
        return r[0];
      };
    })(["safe"]);
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'testAlias',
    inputs: [[]],
    expectedOutputs: ['evil'],
  });
  assert.match(result.code, /return r\[0\]/);
});

test('L2-06: 触碰外部状态或非确定性 API 的函数拒绝静态求值', () => {
  const source = `
    function impure() {
      return globalThis.dynamicTag || "fallback";
    }
    function nonDet() {
      return Date.now() > 0 && Math.random() >= 0;
    }
    const v1 = impure();
    const v2 = nonDet();
  `;
  const result = deobfuscateCode(source);

  assert.match(result.code, /impure\(\)/);
  assert.match(result.code, /nonDet\(\)/);
  assert.equal(result.stats.decodedCalls, 0);
});

test('L2-07: 函数内遮蔽全局 String 构造函数时拒绝误用全局 String.fromCharCode 解码', () => {
  const staticShadow = `
    function decodeShadow(r) {
      var String = "not-the-global-constructor";
      return String.fromCharCode(r);
    }
    const value = decodeShadow(65);
  `;
  const staticResult = deobfuscateCode(staticShadow);
  assert.match(staticResult.code, /decodeShadow\(65\)/);
  assert.equal(staticResult.stats.decodedCalls, 0);

  const source = `
    function decode(code, codec) {
      var String = codec;
      return String.fromCharCode(code);
    }
    function run() {
      var custom = { fromCharCode: function (x) { return "custom:" + x; } };
      return decode(65, custom);
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'run',
    inputs: [[]],
    expectedOutputs: ['custom:65'],
  });
  assert.doesNotMatch(result.code, /return "A"/);
  assert.match(result.code, /decode\(65/);
});

test('L2-08: 静态求值严格保留块级与 for 循环 let 词法遮蔽语义', () => {
  const source = `
    function run() {
      function decodeBlock() {
        let y = "outer";
        { let y = "inner"; }
        return y;
      }
      function decodeLoop() {
        let i = "outer";
        for (let i = 0; i < 1; i++) {}
        return i;
      }
      return decodeBlock() + ":" + decodeLoop();
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'run',
    inputs: [[]],
    expectedOutputs: ['outer:outer'],
  });
});

test('L2-09: 状态机索引在 case 内被篡改或存在 default 分支时放弃展平', () => {
  const source = `
    function runWithJump(log) {
      for (var t = [0, 1], o = 0; true;) {
        switch (t[o++]) {
          case 0: o = 1; log.push("0"); continue;
          case 1: log.push("1"); break;
        }
        break;
      }
      for (var t2 = [0, 1], o2 = 0; true;) {
        switch (t2[o2++]) {
          case 0: log.push("a"); continue;
          default: log.push("end"); return log.join(",");
        }
      }
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'runWithJump',
    inputs: [[[]]],
    expectedOutputs: ['0,1,a,end'],
  });
  assert.equal(result.stats.flattenedSwitches, 0);
});

test('L2-10 [隐患 B1]: 条件分支内 var 初始化与提升前读取绝不误内联为常量', () => {
  const source = `
    function checkHoisting(flag) {
      var readBefore = hoisted;
      var hoisted = "ready";
      if (flag) {
        var conditional = "active";
      }
      return {
        readBefore: readBefore === undefined ? null : readBefore,
        hoisted: hoisted,
        conditional: conditional === undefined ? null : conditional,
      };
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'checkHoisting',
    inputs: [[false], [true]],
    expectedOutputs: [
      { readBefore: null, hoisted: 'ready', conditional: null },
      { readBefore: null, hoisted: 'ready', conditional: 'active' },
    ],
  });
});

test('L2-11 [隐患 B2]: case 中间存在非尾部 continue/break 时拒绝展平，杜绝 SyntaxError', () => {
  const source = `
    function runConditionalContinue(flag) {
      var acc = [];
      for (var seq = [0, 1, 2], idx = 0; true;) {
        switch (seq[idx++]) {
          case 0:
            if (!flag) continue;
            acc.push("step0");
            continue;
          case 1:
            acc.push("step1");
            continue;
          case 2:
            acc.push("step2");
            break;
        }
        break;
      }
      return acc.join("|");
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'runConditionalContinue',
    inputs: [[false], [true]],
    expectedOutputs: ['step1|step2', 'step0|step1|step2'],
  });
});

test('L2-12 [隐患 B3]: Array.prototype.reverse 原地变异语义与 NaN/Infinity/-0 边界保真', () => {
  const source = `
    function checkRuntimePrecision() {
      function reverseInPlace(s) {
        var arr = s.split("");
        arr.reverse();
        return arr.join("");
      }
      function shadowedGlobals() {
        var NaN = 999;
        var Infinity = 888;
        return {
          isNan: Number.isNaN(0 / 0),
          isInf: (1 / 0) > 1e308,
          isNegZero: Object.is(-0, -0),
          shadowSum: NaN + Infinity,
        };
      }
      return {
        rev: reverseInPlace("fedcba"),
        nums: shadowedGlobals(),
      };
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'checkRuntimePrecision',
    inputs: [[]],
    expectedOutputs: [
      {
        rev: 'abcdef',
        nums: { isNan: true, isInf: true, isNegZero: true, shadowSum: 1887 },
      },
    ],
  });
});

test('L2-13 [隐患 B4]: 同名花指令跨作用域隔离、死分支 var 提升保留与链表游标重绑定保护', () => {
  const source = `
    function runScopeGuards(head) {
      function branchA(x, y) {
        var _0x1 = { op: function (a, b) { return a + b; }, tag: "A" };
        return _0x1.tag + ":" + _0x1.op(x, y);
      }
      function branchB(x, y) {
        var _0x1 = { op: function (a, b) { return a - b; }, tag: "B" };
        return _0x1.tag + ":" + _0x1.op(x, y);
      }
      if (false) {
        var deadHoisted = "never";
      }
      var list = [];
      for (let cursor = head; cursor; cursor = cursor.next) {
        list.push(cursor.value);
      }
      return {
        a: branchA(3, 2),
        b: branchB(3, 2),
        hoistedType: typeof deadHoisted,
        chain: list.join(","),
      };
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'runScopeGuards',
    inputs: [[{ value: 'first', next: { value: 'second', next: null } }]],
    expectedOutputs: [
      { a: 'A:5', b: 'B:1', hoistedType: 'undefined', chain: 'first,second' },
    ],
  });
});

test('L2-14: 顶层纯解码器与含 eval 作用域内的局部解码器绝不误删', () => {
  const topLevelSrc = `
    function topDec(s) { return s.split("").reverse().join(""); }
    var val = topDec("cba");
  `;
  const topRes = deobfuscateCode(topLevelSrc);
  assert.match(topRes.code, /var val = "abc"/);
  assert.match(topRes.code, /function topDec/);
  assertSemanticEquivalence({
    obfuscated: topLevelSrc,
    deobfuscated: topRes.code,
    entryName: 'topDec',
    inputs: [['xyz']],
    expectedOutputs: ['zyx'],
  });

  const evalScopeSrc = `
    function dynamicRunner(expr) {
      function innerDec(s) { return s.split("").reverse().join(""); }
      var fixed = innerDec("ko");
      return fixed + ":" + eval(expr);
    }
  `;
  const evalRes = deobfuscateCode(evalScopeSrc);
  assert.match(evalRes.code, /function innerDec/);
  assertSemanticEquivalence({
    obfuscated: evalScopeSrc,
    deobfuscated: evalRes.code,
    entryName: 'dynamicRunner',
    inputs: [['innerDec("321")']],
    expectedOutputs: ['ok:123'],
  });
});
