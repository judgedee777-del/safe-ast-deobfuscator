#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const pkg = require('../package.json');
const { ALL_PASSES, SAFE_PASSES, deobfuscateFile } = require('../src/index.js');

function printHelp() {
  console.log(`safe-deob v${pkg.version} — 主打语义安全与自动化回归验证的模块化 Babel AST 反混淆工具

用法:
  safe-deob <input.js> -o <output.js> [选项]
  safe-deob <input.js> <output.js> [选项]

选项:
  -o, --output <file>     输出文件路径（禁止与输入文件相同）
  --safe                  保守安全模式（仅启用: ${SAFE_PASSES.join(', ')}）
  --passes <list>         逗号分隔的自定义 Pass 列表（可用: ${ALL_PASSES.join(', ')}）
  --max-passes <n>        不动点最大迭代轮数（默认: 12）
  --stats                 打印转换统计摘要
  --json                  以机器可读 JSON 格式输出报告
  --verify                写出前启用 node:vm 沙箱语义等价对拍（需配合 --entry 与 --inputs）
  --entry <fnName>        语义对拍入口函数名
  --inputs <file.json>    多组调用参数 JSON 文件（格式: [[arg1, arg2], ...]）
  -v, --version           显示版本号
  -h, --help              显示帮助信息`);
}

function parseCliArgs(argv) {
  const opts = {
    input: '',
    output: '',
    safe: false,
    passes: null,
    maxPasses: 12,
    stats: false,
    json: false,
    verify: false,
    entry: '',
    inputsFile: '',
    help: false,
    version: false,
  };

  const positionals = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '-v' || arg === '--version') {
      opts.version = true;
    } else if (arg === '-o' || arg === '--output') {
      opts.output = argv[++i] || '';
    } else if (arg === '--safe') {
      opts.safe = true;
    } else if (arg === '--passes') {
      const raw = argv[++i] || '';
      opts.passes = raw.split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg === '--max-passes') {
      const parsed = Number.parseInt(argv[++i], 10);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        throw new Error('--max-passes 必须是正整数');
      }
      opts.maxPasses = parsed;
    } else if (arg === '--stats') {
      opts.stats = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--verify') {
      opts.verify = true;
    } else if (arg === '--entry') {
      opts.entry = argv[++i] || '';
    } else if (arg === '--inputs') {
      opts.inputsFile = argv[++i] || '';
    } else if (arg.startsWith('-')) {
      throw new Error(`未知选项: ${arg}`);
    } else {
      positionals.push(arg);
    }
  }

  if (positionals.length >= 1) opts.input = positionals[0];
  if (!opts.output && positionals.length >= 2) opts.output = positionals[1];

  return opts;
}

function runCli(argv) {
  const opts = parseCliArgs(argv);

  if (opts.help) {
    printHelp();
    return 0;
  }
  if (opts.version) {
    console.log(pkg.version);
    return 0;
  }
  if (!opts.input || !opts.output) {
    throw new Error('缺少必需参数：请提供 <input.js> 与 -o <output.js>（使用 --help 查看用法）');
  }

  let inputs = [[]];
  if (opts.inputsFile) {
    const rawJson = fs.readFileSync(path.resolve(opts.inputsFile), 'utf8');
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) {
      throw new Error('--inputs JSON 文件顶层必须是调用参数数组，例如 [["a"], ["b"]]');
    }
    inputs = parsed;
  }

  const report = deobfuscateFile(opts.input, opts.output, {
    safe: opts.safe,
    passes: opts.passes,
    maxPasses: opts.maxPasses,
    verify: opts.verify,
    entry: opts.entry,
    inputs,
  });

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Output: ${report.outputPath}`);
    if (report.verified) {
      console.log(`Verified: OK (${report.verify.entry}, ${report.verify.checkedCases} cases)`);
    }
    if (opts.stats) {
      console.log(`Duration: ${report.durationMs}ms | Size: ${report.inputBytes}B -> ${report.outputBytes}B`);
      console.log(JSON.stringify(report.stats, null, 2));
    }
  }

  return 0;
}

if (require.main === module) {
  try {
    process.exitCode = runCli(process.argv.slice(2));
  } catch (error) {
    console.error(`[safe-deob] Error: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = {
  parseCliArgs,
  runCli,
};
