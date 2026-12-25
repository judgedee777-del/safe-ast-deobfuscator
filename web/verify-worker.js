'use strict';

/**
 * 浏览器端隔离 Web Worker 语义等价对拍执行器（用于 Cloudflare 静态版）
 * - 运行在独立 Worker 线程，由主线程强制超时终止（防死循环）；
 * - 不触碰主页面 DOM 与 Cookie，无服务端 RCE 风险；
 * - 返回逐用例前后输出对比详情（caseResults）供前端可视化展示。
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
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const elapsed = () => Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt).toFixed(2));

  try {
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(String(entryName || ''))) {
      throw new Error('entryName 必须是合法的 JavaScript 函数标识符');
    }
    if (!Array.isArray(inputs) || inputs.length === 0) {
      throw new Error('测试用例必须是非空的二维 JSON 数组，例如 [["hello"]]');
    }

    const before = runCodeWithInputs(obfuscated, entryName, inputs);
    const after = runCodeWithInputs(deobfuscated, entryName, inputs);
    const caseResults = inputs.map((args, index) => ({
      index: index + 1,
      args,
      before: before[index],
      after: after[index],
      equal: deepEqualStrict(before[index], after[index]),
    }));
    const allEqual = caseResults.every((item) => item.equal);
    const durationMs = elapsed();

    if (!allEqual) {
      const mismatchCount = caseResults.filter((item) => !item.equal).length;
      self.postMessage({
        ok: false,
        verified: false,
        engine: 'web-worker',
        durationMs,
        checkedCases: inputs.length,
        outputs: after,
        beforeOutputs: before,
        afterOutputs: after,
        caseResults,
        error: `检测到 ${mismatchCount} / ${inputs.length} 组用例输出不一致`,
      });
      return;
    }

    self.postMessage({
      ok: true,
      verified: true,
      engine: 'web-worker',
      durationMs,
      checkedCases: inputs.length,
      outputs: after,
      beforeOutputs: before,
      afterOutputs: after,
      caseResults,
    });
  } catch (err) {
    self.postMessage({
      ok: false,
      verified: false,
      engine: 'web-worker',
      durationMs: elapsed(),
      checkedCases: Array.isArray(inputs) ? inputs.length : 0,
      error: err && err.message ? err.message : String(err),
    });
  }
};
