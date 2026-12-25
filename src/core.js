'use strict';

const parser = require('@babel/parser');
const generator = require('@babel/generator').default;

const literalsPass = require('./passes/literals.js');
const literalArraysPass = require('./passes/literal-arrays.js');
const constBindingsPass = require('./passes/const-bindings.js');
const constFoldPass = require('./passes/const-fold.js');
const pureDecodersPass = require('./passes/pure-decoders.js');
const objectProxiesPass = require('./passes/object-proxies.js');
const memberNormalizePass = require('./passes/member-normalize.js');
const deadBranchesPass = require('./passes/dead-branches.js');
const controlFlowPass = require('./passes/control-flow.js');

const PASS_MODULES = [
  literalsPass,
  literalArraysPass,
  constBindingsPass,
  constFoldPass,
  pureDecodersPass,
  objectProxiesPass,
  memberNormalizePass,
  deadBranchesPass,
  controlFlowPass,
];

const PASS_REGISTRY = new Map(PASS_MODULES.map((mod) => [mod.name, mod]));
const ALL_PASSES = PASS_MODULES.map((mod) => mod.name);

/**
 * 保守安全模式（--safe）：仅执行不改变控制流结构的静态字面量/常量/纯解码/属性归一化。
 */
const SAFE_PASSES = [
  'literals',
  'literal-arrays',
  'const-bindings',
  'const-fold',
  'pure-decoders',
  'member-normalize',
];

function createStats() {
  return {
    normalizedLiterals: 0,
    inlinedConstants: 0,
    foldedExpressions: 0,
    decodedCalls: 0,
    restoredProxies: 0,
    normalizedMembers: 0,
    prunedBranches: 0,
    flattenedSwitches: 0,
    passes: 0,
  };
}

function parseCode(source) {
  return parser.parse(source, {
    sourceType: 'unambiguous',
    allowReturnOutsideFunction: true,
  });
}

function generateCode(ast) {
  return generator(ast, {
    comments: true,
    compact: false,
    jsescOption: {
      minimal: true,
    },
  }).code;
}

function resolveEnabledPasses(options = {}) {
  if (Array.isArray(options.passes) && options.passes.length > 0) {
    const unknown = options.passes.filter((name) => !PASS_REGISTRY.has(name));
    if (unknown.length > 0) {
      throw new Error(`未知的 Pass 名称: ${unknown.join(', ')}（可用: ${ALL_PASSES.join(', ')}）`);
    }
    return options.passes.slice();
  }
  return options.safe ? SAFE_PASSES.slice() : ALL_PASSES.slice();
}

function utf8ByteLength(str) {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return Buffer.byteLength(str, 'utf8');
}

function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/**
 * 纯 JS、零 Node 内置依赖的多轮不动点安全反混淆引擎（Node 与浏览器通用）。
 */
function deobfuscateCode(source, options = {}) {
  const startedAt = nowMs();
  const inputBytes = utf8ByteLength(source);
  const ast = parseCode(source);
  const stats = createStats();
  const enabledPasses = resolveEnabledPasses(options);
  const maxPasses = options.maxPasses ?? 12;

  for (let round = 0; round < maxPasses; round += 1) {
    let changed = false;
    for (const passName of enabledPasses) {
      const mod = PASS_REGISTRY.get(passName);
      if (mod.run(ast, stats)) {
        changed = true;
      }
    }
    stats.passes = round + 1;
    if (!changed) break;
  }

  const code = generateCode(ast);
  const outputBytes = utf8ByteLength(code);
  const durationMs = Number((nowMs() - startedAt).toFixed(2));

  return {
    code,
    stats,
    enabledPasses,
    durationMs,
    inputBytes,
    outputBytes,
  };
}

module.exports = {
  ALL_PASSES,
  SAFE_PASSES,
  PASS_REGISTRY,
  createStats,
  parseCode,
  generateCode,
  deobfuscateCode,
};
