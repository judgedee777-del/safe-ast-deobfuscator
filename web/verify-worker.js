'use strict';

/**
 * 浏览器端隔离 Web Worker 语义等价对拍执行器（用于 Cloudflare 静态版）
 * - 运行在独立 Worker 线程，由主线程强制超时终止（防死循环）；
 * - 不触碰主页面 DOM 与 Cookie，无服务端 RCE 风险。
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

function runCodeWithInputs(code, entryName, inputs) {
  const clonedInputs = structuredClone(inputs);
  const runner = new Function(
    '__inputs',
    `
    ${code}
    if (typeof ${entryName} !== "function") {
      throw new Error("未找到入口函数: ${entryName}");
    }
    return __inputs.map((args) => ${entryName}(...args));
    `,
  );
  return runner(clonedInputs);
}

self.onmessage = function (event) {
  const { obfuscated, deobfuscated, entryName, inputs } = event.data || {};
  try {
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(String(entryName || ''))) {
      throw new Error('entryName 必须是合法的 JavaScript 函数标识符');
    }
    const before = runCodeWithInputs(obfuscated, entryName, inputs);
    const after = runCodeWithInputs(deobfuscated, entryName, inputs);
    if (!deepEqualStrict(before, after)) {
      self.postMessage({
        ok: false,
        verified: false,
        error: `输出不一致:\n原始输出: ${JSON.stringify(before)}\n转换输出: ${JSON.stringify(after)}`,
      });
      return;
    }
    self.postMessage({
      ok: true,
      verified: true,
      checkedCases: inputs.length,
      outputs: after,
    });
  } catch (err) {
    self.postMessage({
      ok: false,
      verified: false,
      error: err && err.message ? err.message : String(err),
    });
  }
};
