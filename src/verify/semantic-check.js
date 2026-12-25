'use strict';

const assert = require('node:assert/strict');
const vm = require('node:vm');
const parser = require('@babel/parser');

/**
 * 在隔离的 node:vm 沙箱中执行目标函数并返回每组输入的输出数组。
 * 用于验证反混淆前后代码的运行时行为是否严格等价。
 *
 * @param {string} code 待执行的 JavaScript 源码
 * @param {string} entryName 入口函数名
 * @param {Array<Array<unknown>>} inputs 参数列表数组（每项对应一次调用的参数数组）
 * @param {object} [options]
 * @param {number} [options.timeout=1500] 沙箱执行超时毫秒数
 * @returns {Array<unknown>}
 */
function runExported(code, entryName, inputs, options = {}) {
  const timeout = options.timeout ?? 1500;
  const sandbox = {
    __inputs: structuredClone(inputs),
    __results: [],
  };

  const wrapped = [
    code,
    `;if (typeof ${entryName} !== "function") {`,
    `  throw new Error("未找到入口函数: ${entryName}");`,
    `}`,
    `__results = __inputs.map((args) => ${entryName}(...args));`,
  ].join('\n');

  vm.runInNewContext(wrapped, sandbox, {
    timeout,
    filename: `${entryName}.sandbox.js`,
  });

  // 跨 Realm 结果归一化为纯宿主值，避免不同 vm 上下文的 Array/Object 原型导致 deepStrictEqual 误报
  return normalizeSandboxValue(sandbox.__results);
}

/**
 * 递归将 vm 上下文中的数组/普通对象转换为当前 Realm 的等价结构，同时保留 NaN/-0/undefined 等精确值。
 */
function normalizeSandboxValue(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    const out = [];
    for (let i = 0; i < value.length; i += 1) {
      out.push(normalizeSandboxValue(value[i]));
    }
    return out;
  }
  const plain = {};
  for (const key of Object.keys(value)) {
    plain[key] = normalizeSandboxValue(value[key]);
  }
  return plain;
}

/**
 * 统计源码 AST 中指定节点类型的出现次数（忽略注释与字符串，避免正则误匹配）。
 */
function countAstNodes(code, nodeType) {
  const traverse = require('@babel/traverse').default;
  const ast = parser.parse(code, { sourceType: 'unambiguous', allowReturnOutsideFunction: true });
  let count = 0;
  traverse(ast, {
    [nodeType]() {
      count += 1;
    },
  });
  return count;
}

/**
 * 校验反混淆后代码同时满足：
 * 1. 可被 Babel 再次无错解析；
 * 2. 在多组输入下与原始混淆代码的运行时输出 100% 等价（含 undefined / NaN / -0 精确区分）。
 *
 * @param {object} params
 * @param {string} params.obfuscated 原始混淆源码
 * @param {string} params.deobfuscated 反混淆后源码
 * @param {string} params.entryName 入口函数名
 * @param {Array<Array<unknown>>} params.inputs 多组调用参数
 * @param {Array<unknown>} [params.expectedOutputs] 可选：已知真值输出，用于先验证靶场本身无误
 * @param {number} [params.timeout=1500]
 */
function assertSemanticEquivalence({
  obfuscated,
  deobfuscated,
  entryName,
  inputs,
  expectedOutputs,
  timeout = 1500,
}) {
  assert.doesNotThrow(
    () => parser.parse(deobfuscated, { sourceType: 'unambiguous', allowReturnOutsideFunction: true }),
    '反混淆后的产物无法被 Babel 重新解析',
  );

  const before = runExported(obfuscated, entryName, inputs, { timeout });
  if (expectedOutputs !== undefined) {
    assert.deepStrictEqual(before, expectedOutputs, '原始混淆靶场样本本身的输出与预期真值不符');
  }

  const after = runExported(deobfuscated, entryName, inputs, { timeout });
  assert.deepStrictEqual(after, before, '反混淆后代码的运行时行为与原始混淆代码不等价');

  return {
    checkedCases: inputs.length,
    outputs: after,
  };
}

/**
 * 递归严格比对两个值（区分 NaN、-0、undefined、数组与对象键结构）。
 */
function deepEqualStrict(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (typeof a !== 'object') return false;

  const isArrA = Array.isArray(a);
  const isArrB = Array.isArray(b);
  if (isArrA !== isArrB) return false;

  if (isArrA) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqualStrict(a[i], b[i])) return false;
    }
    return true;
  }

  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (!deepEqualStrict(a[key], b[key])) return false;
  }
  return true;
}

/**
 * 执行结构化语义等价对拍（不抛错，返回逐用例前后对比详情，适合 Web UI 与报告展示）。
 */
function evaluateSemanticEquivalence({
  obfuscated,
  deobfuscated,
  entryName,
  inputs,
  timeout = 1500,
}) {
  const startedAt = performance.now();
  try {
    parser.parse(deobfuscated, { sourceType: 'unambiguous', allowReturnOutsideFunction: true });
  } catch (parseErr) {
    return {
      ok: false,
      verified: false,
      engine: 'node:vm',
      durationMs: Number((performance.now() - startedAt).toFixed(2)),
      checkedCases: inputs.length,
      error: `反混淆产物无法被 Babel 重新解析: ${parseErr.message}`,
    };
  }

  try {
    const before = runExported(obfuscated, entryName, inputs, { timeout });
    const after = runExported(deobfuscated, entryName, inputs, { timeout });
    const caseResults = inputs.map((args, index) => ({
      index: index + 1,
      args,
      before: before[index],
      after: after[index],
      equal: deepEqualStrict(before[index], after[index]),
    }));
    const allEqual = caseResults.every((item) => item.equal);
    const durationMs = Number((performance.now() - startedAt).toFixed(2));

    if (!allEqual) {
      const mismatchCount = caseResults.filter((item) => !item.equal).length;
      return {
        ok: false,
        verified: false,
        engine: 'node:vm',
        durationMs,
        checkedCases: inputs.length,
        outputs: after,
        beforeOutputs: before,
        afterOutputs: after,
        caseResults,
        error: `检测到 ${mismatchCount} / ${inputs.length} 组用例输出不一致`,
      };
    }

    return {
      ok: true,
      verified: true,
      engine: 'node:vm',
      durationMs,
      checkedCases: inputs.length,
      outputs: after,
      beforeOutputs: before,
      afterOutputs: after,
      caseResults,
    };
  } catch (err) {
    return {
      ok: false,
      verified: false,
      engine: 'node:vm',
      durationMs: Number((performance.now() - startedAt).toFixed(2)),
      checkedCases: inputs.length,
      error: err && err.message ? err.message : String(err),
    };
  }
}

module.exports = {
  runExported,
  normalizeSandboxValue,
  countAstNodes,
  deepEqualStrict,
  evaluateSemanticEquivalence,
  assertSemanticEquivalence,
};
