'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createWorkbenchServer } = require('../src/web/server.js');

async function withServer(fn) {
  const tempOutputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safe-ast-web-'));
  const server = createWorkbenchServer({ outputDir: tempOutputDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn({ baseUrl, tempOutputDir });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tempOutputDir, { recursive: true, force: true });
  }
}

test('L5-01: Web 工作台托管静态前端页面并返回 9 个 Pass 与 6 个内置靶场元数据', async () => {
  await withServer(async ({ baseUrl }) => {
    const htmlResp = await fetch(`${baseUrl}/`);
    assert.equal(htmlResp.status, 200);
    const html = await htmlResp.text();
    assert.match(html, /safe-ast-deobfuscator/);

    const metaResp = await fetch(`${baseUrl}/api/meta`);
    assert.equal(metaResp.status, 200);
    const meta = await metaResp.json();
    assert.equal(meta.ok, true);
    assert.equal(meta.allPasses.length, 9);
    assert.equal(meta.fixtures.length, 6);
  });
});

test('L5-02: /api/deobfuscate 支持全量/保守模式反混淆并对非法语法返回 400', async () => {
  await withServer(async ({ baseUrl }) => {
    const okResp = await fetch(`${baseUrl}/api/deobfuscate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'const x = 0x10 + 2; obj["run"]();',
        safe: true,
      }),
    });
    assert.equal(okResp.status, 200);
    const okData = await okResp.json();
    assert.equal(okData.ok, true);
    assert.match(okData.code, /const x = 18;/);
    assert.match(okData.code, /obj\.run\(\)/);

    const badResp = await fetch(`${baseUrl}/api/deobfuscate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'function broken( {' }),
    });
    assert.equal(badResp.status, 400);
    const badData = await badResp.json();
    assert.equal(badData.ok, false);
  });
});

test('L5-03: /api/verify 在沙箱中准确区分语义等价与被篡改的代码', async () => {
  await withServer(async ({ baseUrl }) => {
    const passResp = await fetch(`${baseUrl}/api/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        obfuscated: 'function sum(a, b) { return a + b + (0x10 - 16); }',
        deobfuscated: 'function sum(a, b) { return a + b + 0; }',
        entryName: 'sum',
        inputs: [[1, 2], [10, -3]],
      }),
    });
    const passData = await passResp.json();
    assert.equal(passData.verified, true);
    assert.equal(passData.checkedCases, 2);
    assert.deepEqual(passData.outputs, [3, 7]);
    assert.equal(passData.caseResults.length, 2);
    assert.equal(passData.caseResults[0].equal, true);
    assert.equal(passData.engine, 'node:vm');

    const failResp = await fetch(`${baseUrl}/api/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        obfuscated: 'function sum(a, b) { return a + b; }',
        deobfuscated: 'function sum(a, b) { return a - b; }',
        entryName: 'sum',
        inputs: [[5, 2]],
      }),
    });
    const failData = await failResp.json();
    assert.equal(failData.verified, false);
    assert.equal(failData.caseResults.length, 1);
    assert.equal(failData.caseResults[0].before, 7);
    assert.equal(failData.caseResults[0].after, 3);
    assert.equal(failData.caseResults[0].equal, false);
  });
});

test('L5-04: /api/save 将前端结果安全写入受控 output 目录并自动补全 .js 后缀', async () => {
  await withServer(async ({ baseUrl, tempOutputDir }) => {
    const resp = await fetch(`${baseUrl}/api/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: 'demo_result',
        code: 'const clean = 42;\n',
      }),
    });
    assert.equal(resp.status, 200);
    const data = await resp.json();
    assert.equal(data.ok, true);
    assert.equal(data.filename, 'demo_result.js');

    const written = fs.readFileSync(path.join(tempOutputDir, 'demo_result.js'), 'utf8');
    assert.equal(written, 'const clean = 42;\n');
  });
});

test('L5-05: /api/save 与 /api/fixtures 严格拦截 ../ 路径穿越与非法文件名', async () => {
  await withServer(async ({ baseUrl }) => {
    for (const badName of ['../evil.js', '..\\evil.js', 'sub/file.js', '']) {
      const resp = await fetch(`${baseUrl}/api/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: badName, code: 'alert(1);' }),
      });
      assert.equal(resp.status, 400, `应拦截非法文件名: ${badName}`);
    }

    const badFixture = await fetch(`${baseUrl}/api/fixtures/..%2F..%2Fpackage.json`);
    assert.equal(badFixture.status, 404);
  });
});
