#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const pkg = require('../../package.json');
const {
  ALL_PASSES,
  SAFE_PASSES,
  deobfuscateCode,
  assertSemanticEquivalence,
} = require('../index.js');

const PACKAGE_ROOT = path.resolve(__dirname, '..', '..');
const WEB_DIR = path.join(PACKAGE_ROOT, 'web');
const FIXTURES_DIR = path.join(PACKAGE_ROOT, 'test', 'fixtures');
const DEFAULT_OUTPUT_DIR = path.join(PACKAGE_ROOT, 'output');
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2MB 单次请求上限

const BUILTIN_FIXTURES = [
  {
    file: '01_string_array_xor.js',
    label: '01 · 常量数组 + 链式 XOR（FNV-1a）',
    entryName: 'fnv1aHex',
    inputs: [[''], ['hello'], ['safe-ast-2026']],
  },
  {
    file: '02_object_proxy_ob.js',
    label: '02 · OB 对象花指令 + 进制/Unicode',
    entryName: 'caesarChecksum',
    inputs: [['abc', 3], ['hello-2026', 13]],
  },
  {
    file: '03_cf_flatten_array.js',
    label: '03 · for-switch 数组派发控制流',
    entryName: 'normalizeQuery',
    inputs: [['?b=2&a=1&c=3'], ['z=9&a=0']],
  },
  {
    file: '04_cf_flatten_while.js',
    label: '04 · while-switch (split) + 死分支',
    entryName: 'packStateToken',
    inputs: [['  alice  ', 42], ['', 7]],
  },
  {
    file: '05_scope_and_mutation_traps.js',
    label: '05 · B1~B4 语义陷阱混合样本',
    entryName: 'evaluateTraps',
    inputs: [[false, ['x', 'y']], [true, ['k']]],
  },
  {
    file: '06_combo_pipeline.js',
    label: '06 · 全套混淆叠加综合协议',
    entryName: 'encodePacket',
    inputs: [['auth', { ok: true, id: 1 }], ['sync', [1, 2, 3]]],
  },
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('请求体超过 2MB 限制'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) {
        reject(Object.assign(new Error('请求体不是合法的 JSON'), { statusCode: 400 }));
      }
    });

    req.on('error', reject);
  });
}

/**
 * 校验并规范化前端提交的写入文件名，严格禁止路径穿越与非法字符。
 */
function resolveSafeOutputFile(outputDir, rawFilename) {
  const name = String(rawFilename || '').trim();
  if (!name) {
    throw Object.assign(new Error('文件名不能为空'), { statusCode: 400 });
  }
  if (
    name.includes('..')
    || name.includes('/')
    || name.includes('\\')
    || name.includes('\0')
    || !/^[A-Za-z0-9._\-\u4e00-\u9fa5]+$/.test(name)
  ) {
    throw Object.assign(
      new Error('非法文件名：仅允许字母、数字、中文、点、下划线与连字符，禁止包含路径分隔符或 ".."'),
      { statusCode: 400 },
    );
  }

  const finalName = name.endsWith('.js') ? name : `${name}.js`;
  const resolvedRoot = path.resolve(outputDir);
  const resolvedFile = path.resolve(resolvedRoot, finalName);

  if (path.dirname(resolvedFile) !== resolvedRoot) {
    throw Object.assign(new Error('目标路径越界，已拒绝写入'), { statusCode: 403 });
  }

  return { finalName, resolvedRoot, resolvedFile };
}

function createWorkbenchServer(options = {}) {
  const outputDir = path.resolve(options.outputDir || DEFAULT_OUTPUT_DIR);

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const pathname = decodeURIComponent(url.pathname);

      // 1. 静态前端页面资源
      if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html' || pathname === '/styles.css' || pathname === '/app.js')) {
        const fileName = pathname === '/' ? 'index.html' : pathname.slice(1);
        const filePath = path.join(WEB_DIR, fileName);
        if (!fs.existsSync(filePath)) {
          sendJson(res, 404, { ok: false, error: '静态资源不存在' });
          return;
        }
        const ext = path.extname(filePath);
        const content = fs.readFileSync(filePath);
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Content-Length': content.length,
          'Cache-Control': 'no-cache',
        });
        res.end(content);
        return;
      }

      // 2. 元数据接口（Pass 列表与内置脱敏靶场）
      if (req.method === 'GET' && pathname === '/api/meta') {
        sendJson(res, 200, {
          ok: true,
          version: pkg.version,
          allPasses: ALL_PASSES,
          safePasses: SAFE_PASSES,
          outputDirName: path.basename(outputDir),
          fixtures: BUILTIN_FIXTURES,
        });
        return;
      }

      // 3. 按白名单加载内置脱敏靶场源码
      if (req.method === 'GET' && pathname.startsWith('/api/fixtures/')) {
        const requested = pathname.slice('/api/fixtures/'.length);
        const matched = BUILTIN_FIXTURES.find((item) => item.file === requested);
        if (!matched) {
          sendJson(res, 404, { ok: false, error: '未找到指定的内置靶场文件' });
          return;
        }
        const code = fs.readFileSync(path.join(FIXTURES_DIR, matched.file), 'utf8');
        sendJson(res, 200, {
          ok: true,
          fixture: matched,
          code,
        });
        return;
      }

      // 4. 执行 AST 反混淆
      if (req.method === 'POST' && pathname === '/api/deobfuscate') {
        const body = await readJsonBody(req);
        if (typeof body.code !== 'string' || !body.code.trim()) {
          sendJson(res, 400, { ok: false, error: '请输入待反混淆的 JavaScript 源码' });
          return;
        }

        const result = deobfuscateCode(body.code, {
          safe: Boolean(body.safe),
          passes: Array.isArray(body.passes) && body.passes.length > 0 ? body.passes : undefined,
          maxPasses: Number.isInteger(body.maxPasses) && body.maxPasses > 0 ? body.maxPasses : 12,
        });

        sendJson(res, 200, {
          ok: true,
          ...result,
        });
        return;
      }

      // 5. node:vm 沙箱语义等价对拍
      if (req.method === 'POST' && pathname === '/api/verify') {
        const body = await readJsonBody(req);
        if (typeof body.obfuscated !== 'string' || typeof body.deobfuscated !== 'string') {
          sendJson(res, 400, { ok: false, verified: false, error: '缺少 obfuscated 或 deobfuscated 源码' });
          return;
        }
        if (typeof body.entryName !== 'string' || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(body.entryName.trim())) {
          sendJson(res, 400, { ok: false, verified: false, error: 'entryName 必须是合法的 JavaScript 函数标识符' });
          return;
        }
        if (!Array.isArray(body.inputs) || body.inputs.length === 0) {
          sendJson(res, 400, { ok: false, verified: false, error: 'inputs 必须是非空的二维参数数组，例如 [["hello"]]' });
          return;
        }

        try {
          const report = assertSemanticEquivalence({
            obfuscated: body.obfuscated,
            deobfuscated: body.deobfuscated,
            entryName: body.entryName.trim(),
            inputs: body.inputs,
            timeout: 1500,
          });
          sendJson(res, 200, {
            ok: true,
            verified: true,
            checkedCases: report.checkedCases,
            outputs: report.outputs,
          });
        } catch (verifyErr) {
          sendJson(res, 200, {
            ok: false,
            verified: false,
            error: verifyErr.message,
          });
        }
        return;
      }

      // 6. 前端安全写入本地受控输出目录（output/）
      if (req.method === 'POST' && pathname === '/api/save') {
        const body = await readJsonBody(req);
        if (typeof body.code !== 'string') {
          sendJson(res, 400, { ok: false, error: '缺少待写入的代码内容' });
          return;
        }
        const { finalName, resolvedRoot, resolvedFile } = resolveSafeOutputFile(outputDir, body.filename);
        fs.mkdirSync(resolvedRoot, { recursive: true });
        fs.writeFileSync(resolvedFile, body.code, 'utf8');

        sendJson(res, 200, {
          ok: true,
          filename: finalName,
          savedPath: resolvedFile,
          bytes: Buffer.byteLength(body.code, 'utf8'),
        });
        return;
      }

      sendJson(res, 404, { ok: false, error: `未知接口: ${req.method} ${pathname}` });
    } catch (error) {
      const status = error.statusCode || 400;
      sendJson(res, status, { ok: false, error: error.message });
    }
  });
}

function startServer() {
  const host = '127.0.0.1';
  const port = Number.parseInt(process.env.PORT || '8787', 10);
  const server = createWorkbenchServer();
  server.listen(port, host, () => {
    console.log(`[safe-ast-deobfuscator] 本地 Web 工作台已启动: http://${host}:${port}`);
    console.log('[safe-ast-deobfuscator] 安全模式: 仅监听 127.0.0.1，前端写入文件将保存至 ./output/ 目录');
  });
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = {
  createWorkbenchServer,
  resolveSafeOutputFile,
  BUILTIN_FIXTURES,
};
