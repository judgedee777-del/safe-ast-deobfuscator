'use strict';

const fs = require('node:fs');
const path = require('node:path');
const core = require('./core.js');
const {
  assertSemanticEquivalence,
  evaluateSemanticEquivalence,
  runExported,
  countAstNodes,
} = require('./verify/semantic-check.js');

/**
 * 文件级安全反混淆：禁止覆盖原文件，可选在写出前执行 node:vm 语义等价对拍。
 */
function deobfuscateFile(inputPath, outputPath, options = {}) {
  const input = path.resolve(inputPath);
  const output = path.resolve(outputPath);
  if (input === output) {
    throw new Error('Input and output paths must be different to avoid overwriting source.');
  }

  const source = fs.readFileSync(input, 'utf8');
  const result = core.deobfuscateCode(source, options);

  let verifyReport = null;
  if (options.verify) {
    if (!options.entry) {
      throw new Error('启用 --verify 时必须通过 --entry 指定入口函数名。');
    }
    const inputs = Array.isArray(options.inputs) ? options.inputs : [[]];
    verifyReport = assertSemanticEquivalence({
      obfuscated: source,
      deobfuscated: result.code,
      entryName: options.entry,
      inputs,
      timeout: options.verifyTimeout ?? 1500,
    });
  }

  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, result.code, 'utf8');

  return {
    inputPath: input,
    outputPath: output,
    mode: options.safe ? 'safe' : (options.passes ? 'custom' : 'full'),
    enabledPasses: result.enabledPasses,
    durationMs: result.durationMs,
    inputBytes: result.inputBytes,
    outputBytes: result.outputBytes,
    stats: result.stats,
    ...(verifyReport
      ? {
          verified: true,
          verify: {
            entry: options.entry,
            checkedCases: verifyReport.checkedCases,
          },
        }
      : {}),
  };
}

module.exports = {
  ...core,
  deobfuscateFile,
  assertSemanticEquivalence,
  evaluateSemanticEquivalence,
  runExported,
  countAstNodes,
};
