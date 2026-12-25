'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { CLI_PATH, deobfuscateCode, deobfuscateFile } = require('./helpers/target-engine.js');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'safe-ast-cli-'));
}

test('L4-01: 拒绝覆盖输入文件（API 抛错且 CLI 非零退出）', () => {
  const dir = makeTempDir();
  try {
    const file = path.join(dir, 'sample.js');
    fs.writeFileSync(file, 'const x = 1 + 2;', 'utf8');

    assert.throws(
      () => deobfuscateFile(file, file),
      /different|same|overwrite/i,
    );

    const cli = spawnSync(process.execPath, [CLI_PATH, file, file], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 10000,
    });
    assert.notEqual(cli.status, 0, '输入与输出相同时 CLI 必须返回非零退出码');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('L4-02: 非法 JS 语法时 CLI 非零退出且不写出残缺输出文件', () => {
  const dir = makeTempDir();
  try {
    const badInput = path.join(dir, 'broken.js');
    const output = path.join(dir, 'out.js');
    fs.writeFileSync(badInput, 'function broken( { return ;;;', 'utf8');

    const cli = spawnSync(process.execPath, [CLI_PATH, badInput, output], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 10000,
    });
    assert.notEqual(cli.status, 0, '语法错误时 CLI 必须以非零状态退出');
    assert.equal(fs.existsSync(output), false, '失败时不应生成看似成功的输出文件');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('L4-03: 死循环解码器命中迭代上限安全跳过，不挂死进程', () => {
  const source = `
    function spin(x) {
      for (var i = 0; i >= 0; i++) {
        x = x + 1;
      }
      return x;
    }
    const answer = spin(1);
  `;
  const started = Date.now();
  const result = deobfuscateCode(source);
  const elapsed = Date.now() - started;

  assert.ok(elapsed < 2000, `反混淆耗时过长 (${elapsed}ms)，疑似未拦截死循环解码器`);
  assert.match(result.code, /spin\(1\)/);
  assert.equal(result.stats.decodedCalls, 0);
});

test('L4-04: CLI 支持 --safe 保守模式与 --passes 精准按需启用 Pass', () => {
  const dir = makeTempDir();
  try {
    const input = path.join(dir, 'in.js');
    const outPass = path.join(dir, 'out-pass.js');
    const outSafe = path.join(dir, 'out-safe.js');
    fs.writeFileSync(
      input,
      `
      function demo(o) {
        const s = '\\u006f\\u006b';
        for (var t = [1, 0], i = 0; true;) {
          switch (t[i++]) {
            case 0: return o["run"](s);
            case 1: o["init"](); continue;
          }
        }
      }
      `,
      'utf8',
    );

    const selective = spawnSync(
      process.execPath,
      [CLI_PATH, input, '-o', outPass, '--passes', 'literals,member-normalize'],
      { cwd: dir, encoding: 'utf8', timeout: 10000 },
    );
    assert.equal(selective.status, 0, selective.stderr || selective.stdout);
    const selectiveCode = fs.readFileSync(outPass, 'utf8');
    assert.match(selectiveCode, /o\.init\(\)/);
    assert.match(selectiveCode, /\bswitch\b/, '未启用 control-flow 时不应展平 switch');

    const safeRun = spawnSync(
      process.execPath,
      [CLI_PATH, input, '-o', outSafe, '--safe'],
      { cwd: dir, encoding: 'utf8', timeout: 10000 },
    );
    assert.equal(safeRun.status, 0, safeRun.stderr || safeRun.stdout);
    const safeCode = fs.readFileSync(outSafe, 'utf8');
    assert.match(safeCode, /\bswitch\b/, '--safe 保守模式不应执行控制流重构');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('L4-05: CLI 支持 --stats 输出结构化 JSON（含耗时、字节变化与命中计数）', () => {
  const dir = makeTempDir();
  try {
    const input = path.join(dir, 'in.js');
    const output = path.join(dir, 'out.js');
    fs.writeFileSync(input, 'const x = 1 + 2; obj["run"]();', 'utf8');

    const cli = spawnSync(
      process.execPath,
      [CLI_PATH, input, '-o', output, '--stats', '--json'],
      { cwd: dir, encoding: 'utf8', timeout: 10000 },
    );
    assert.equal(cli.status, 0, cli.stderr || cli.stdout);

    const report = JSON.parse(cli.stdout.trim());
    assert.equal(typeof report.durationMs, 'number');
    assert.equal(typeof report.inputBytes, 'number');
    assert.equal(typeof report.outputBytes, 'number');
    assert.ok(report.stats && typeof report.stats.passes === 'number');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('L4-06: CLI 支持 --verify 沙箱语义等价对拍（通过返回 0，篡改失败返回非零）', () => {
  const dir = makeTempDir();
  try {
    const input = path.join(dir, 'pure.js');
    const output = path.join(dir, 'pure.deob.js');
    const inputsJson = path.join(dir, 'inputs.json');

    fs.writeFileSync(
      input,
      `
      function addTag(name) {
        return ["hi", name]["join"](":");
      }
      `,
      'utf8',
    );
    fs.writeFileSync(inputsJson, JSON.stringify([['alice'], ['bob']]), 'utf8');

    const okRun = spawnSync(
      process.execPath,
      [
        CLI_PATH,
        input,
        '-o',
        output,
        '--verify',
        '--entry',
        'addTag',
        '--inputs',
        inputsJson,
        '--json',
      ],
      { cwd: dir, encoding: 'utf8', timeout: 10000 },
    );
    assert.equal(okRun.status, 0, okRun.stderr || okRun.stdout);
    assert.equal(fs.existsSync(output), true, '应将反混淆结果写入 -o 指定的输出路径');
    const okReport = JSON.parse(okRun.stdout.trim());
    assert.equal(okReport.verified, true);
    assert.equal(okReport.verify?.checkedCases, 2);

    const badVerify = spawnSync(
      process.execPath,
      [
        CLI_PATH,
        input,
        '-o',
        path.join(dir, 'bad.deob.js'),
        '--verify',
        '--entry',
        'nonExistentFn',
        '--inputs',
        inputsJson,
      ],
      { cwd: dir, encoding: 'utf8', timeout: 10000 },
    );
    assert.notEqual(badVerify.status, 0, '校验入口不存在或对拍失败时必须非零退出');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
