'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const parser = require('@babel/parser');

const { deobfuscateCode } = require('../helpers/target-engine.js');
const { assertSemanticEquivalence, countAstNodes } = require('../../src/verify/semantic-check.js');

test('L1-01: 归一化 Unicode/十六进制转义字符串与非十进制数字字面量', () => {
  const source = `
    function getConstants() {
      const text = '\\u4f60\\u597d\\x21';
      const nums = [0x10, 0b101, 0o10];
      return { text, nums };
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'getConstants',
    inputs: [[]],
    expectedOutputs: [{ text: '你好!', nums: [16, 5, 8] }],
  });
  assert.match(result.code, /"你好!"|'你好!'/);
  assert.doesNotMatch(result.code, /\\u4f60|\\x21/);
  assert.doesNotMatch(result.code, /0x10|0b101|0o10/i);
});

test('L1-02: 内联 IIFE 原始类型常量数组参数并折叠字符串拼接', () => {
  const source = `
    const getResult = (function (r, e) {
      return function () {
        const value = r[0] + e[1];
        return value;
      };
    })(["get", 7], [false, "Token"]);
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'getResult',
    inputs: [[]],
    expectedOutputs: ['getToken'],
  });
  assert.match(result.code, /const value = "getToken";/);
  assert.ok(result.stats.inlinedConstants >= 2);
});

test('L1-03: 传播顺序安全常量字符串并折叠数组 join 调用', () => {
  const source = `
    function checkProp(obj, key) {
      var a = "hasOwnPrope";
      var c = "rty";
      return obj[[a, c].join("")](key);
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'checkProp',
    inputs: [[{ ok: 1 }, 'ok'], [{ ok: 1 }, 'missing']],
    expectedOutputs: [true, false],
  });
  assert.match(result.code, /obj\.hasOwnProperty\(key\)/);
  assert.doesNotMatch(result.code, /\.join/);
});

test('L1-04: 对二元/一元/逻辑/三目/模板字符串常量表达式执行不动点折叠', () => {
  const source = `
    function calc() {
      const a = 40 + 2;
      const b = !0 && "ok";
      const c = (1 < 2) ? "yes" : "no";
      const d = \`v\${1 + 1}\`;
      return [a, b, c, d];
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'calc',
    inputs: [[]],
    expectedOutputs: [[42, 'ok', 'yes', 'v2']],
  });
  assert.match(result.code, /const a = 42;/);
  assert.match(result.code, /const b = "ok";/);
  assert.match(result.code, /const c = "yes";/);
  assert.match(result.code, /const d = "v2";/);
});

test('L1-05: 静态求值局部纯函数字符串反转解码器', () => {
  const source = `
    function getMethod() {
      function X(r) { return r.split("").reverse().join(""); }
      var f = "nek";
      var g = "oTteg";
      return X([f, g].join(""));
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'getMethod',
    inputs: [[]],
    expectedOutputs: ['getToken'],
  });
  assert.match(result.code, /return "getToken"/);
  assert.ok(result.stats.decodedCalls >= 1);
});

test('L1-06: 静态求值链式前导字符 XOR 解码器', () => {
  const source = `
    function getKeyword() {
      function U(e) {
        if (!e) return "";
        for (var t = "", n = 10234, o = 0; o < e.length; o++) {
          var a = e.charCodeAt(o), i = a ^ n;
          n = a;
          t += String.fromCharCode(i);
        }
        return t;
      }
      return U("\\u278e\\u27e6\\u2783\\u27ed");
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'getKeyword',
    inputs: [[]],
    expectedOutputs: ['then'],
  });
  assert.match(result.code, /return "then"/);
});

test('L1-07: 静态求值基于 parseInt 与数组 push 的 Hex 逗号解码器', () => {
  const source = `
    function run() {
      function c(t) {
        if (!t) return "";
        var o = [];
        t = t.split(",");
        for (var i = 0; i < t.length; i++) o.push(String.fromCharCode(parseInt(t[i], 16)));
        return o.join("");
      }
      return c("65,78,70,6f,72,74,73");
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'run',
    inputs: [[]],
    expectedOutputs: ['exports'],
  });
  assert.match(result.code, /return "exports"/);
});

test('L1-08: 还原 OB 风格对象花指令（字符串属性、运算符代理与调用转发）', () => {
  const source = `
    function compute(x, y) {
      var _0xProxy = {
        tag: "ok:",
        add: function (a, b) { return a + b; },
        neg: function (a) { return !a; },
        callFn: function (fn, arg) { return fn(arg); },
      };
      var helper = function (v) { return "[" + v + "]"; };
      return _0xProxy.callFn(helper, _0xProxy.add(_0xProxy.tag, x)) + ":" + _0xProxy.neg(y);
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'compute',
    inputs: [['42', false], ['hi', true]],
    expectedOutputs: ['[ok:42]:true', '[ok:hi]:false'],
  });
  assert.doesNotMatch(result.code, /_0xProxy\.add|_0xProxy\.neg|_0xProxy\.callFn|_0xProxy\.tag/);
});

test('L1-09: 合法静态计算属性与对象字符串键归一化为点号与裸标识符', () => {
  const source = `
    function inspect(obj, val) {
      const record = { "tokenId": val, "type": 1 };
      return obj["format"](record["tokenId"]);
    }
  `;
  const result = deobfuscateCode(source);

  assert.doesNotThrow(() => parser.parse(result.code));
  assert.match(result.code, /tokenId:\s*val/);
  assert.match(result.code, /obj\.format\(record\.tokenId\)/);
});

test('L1-10: 展平 for-switch 数组派发控制流并正确处理乱序 var 声明', () => {
  const source = `
    function ordered(log) {
      for (var t = [2, 0, 1], o = 0; true;) {
        switch (t[o++]) {
          case 0: log.push("b:" + val); continue;
          case 1: log.push("c"); break;
          case 2: var val = "ready"; log.push("a"); continue;
        }
        break;
      }
      return log.join("|");
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'ordered',
    inputs: [[[]]],
    expectedOutputs: ['a|b:ready|c'],
  });
  assert.equal(result.stats.flattenedSwitches, 1);
  assert.equal(countAstNodes(result.code, 'SwitchStatement'), 0);
});

test('L1-11: 展平 OB 经典 while-switch (split("|")) 控制流并裁剪安全静态死分支', () => {
  const source = `
    function runPipeline(name) {
      var seq = "2|0|1".split("|"), idx = 0;
      var out = "";
      while (true) {
        switch (seq[idx++]) {
          case "0":
            if (false) {
              out += "DEAD";
            } else {
              out += ":" + name;
            }
            continue;
          case "1":
            return out + "!";
          case "2":
            if (true) {
              out = "hello";
            }
            continue;
        }
        break;
      }
    }
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'runPipeline',
    inputs: [['ast'], ['world']],
    expectedOutputs: ['hello:ast!', 'hello:world!'],
  });
  assert.equal(countAstNodes(result.code, 'SwitchStatement'), 0);
  assert.doesNotMatch(result.code, /DEAD/);
});

test('L1-12: 全部解码后自动清理 0 引用局部纯解码器，并精准裁剪混合花指令对象中已内联属性', () => {
  const source = `
    var runSign = (function () {
      function localRev(s) {
        return s.split("").reverse().join("");
      }
      var _ops = {
        tag: "sig:",
        add: function (a, b) { return a + b; },
        rotl: function (a, b) { return (a << b) | (a >>> (32 - b)); },
      };
      return function (n) {
        var m = localRev("gnirtSot");
        return _ops.add(_ops.tag, (_ops.rotl(n, 3) >>> 0)[m](16));
      };
    })();
  `;
  const result = deobfuscateCode(source);

  assertSemanticEquivalence({
    obfuscated: source,
    deobfuscated: result.code,
    entryName: 'runSign',
    inputs: [[1], [0x12345678]],
  });
  // 局部纯解码器 0 引用后已安全清除
  assert.doesNotMatch(result.code, /function localRev/);
  // _ops 中已内联的 tag / add 已被裁剪，仅保留保守跳过的 rotl
  assert.doesNotMatch(result.code, /\btag\s*:/);
  assert.doesNotMatch(result.code, /\badd\s*:/);
  assert.match(result.code, /\brotl\s*:/);
});
