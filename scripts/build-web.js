#!/usr/bin/env node
'use strict';

/**
 * 构建用于 Cloudflare Pages / Workers Static Assets 的纯静态前端包：
 * - 默认模式（输出 dist/）：100% 自托管，将 src/core.js + @babel/* 全部打入 engine.bundle.js（零外部 CDN 依赖）
 * - 轻量 CDN 模式（--esm-cdn，输出 dist-cf/）：仅打包自研 9 个 Pass 与 safe-eval（~20KB），通过 esm.sh 加载 @babel/*
 */

const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const pkg = require('../package.json');
const { BUILTIN_FIXTURES } = require('../src/web/server.js');
const { ALL_PASSES, SAFE_PASSES } = require('../src/core.js');

const ROOT = path.resolve(__dirname, '..');
const WEB_DIR = path.join(ROOT, 'web');
const FIXTURES_DIR = path.join(ROOT, 'test', 'fixtures');
const useEsmCdn = process.argv.includes('--esm-cdn');
const DIST = path.join(ROOT, useEsmCdn ? 'dist-cf' : 'dist');

function createBabelRuntimeShimPlugin() {
  return {
    name: 'babel-runtime-shim',
    setup(build) {
      const map = {
        '@babel/parser': 'module.exports = globalThis.__BABEL_RT__.parser;',
        '@babel/traverse': 'module.exports = { default: globalThis.__BABEL_RT__.traverse };',
        '@babel/types': 'module.exports = globalThis.__BABEL_RT__.types;',
        '@babel/generator': 'module.exports = { default: globalThis.__BABEL_RT__.generator };',
      };
      build.onResolve({ filter: /^@babel\/(parser|traverse|types|generator)$/ }, (args) => ({
        path: args.path,
        namespace: 'babel-rt',
      }));
      build.onLoad({ filter: /.*/, namespace: 'babel-rt' }, (args) => ({
        contents: map[args.path],
        loader: 'js',
      }));
    },
  };
}

async function build() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  const entryPath = path.join(ROOT, 'src', 'web', 'browser-entry.js');
  const bundleFileName = useEsmCdn ? 'engine.esm.js' : 'engine.bundle.js';
  const bundleOut = path.join(DIST, bundleFileName);

  if (useEsmCdn) {
    const coreRes = await esbuild.build({
      entryPoints: [entryPath],
      bundle: true,
      platform: 'browser',
      format: 'iife',
      target: ['es2020'],
      minify: true,
      write: false,
      plugins: [createBabelRuntimeShimPlugin()],
    });
    const coreCode = coreRes.outputFiles[0].text;
    const esmWrapper = [
      'import * as parserMod from "https://esm.sh/@babel/parser@7.28.5";',
      'import * as traverseMod from "https://esm.sh/@babel/traverse@7.28.5";',
      'import * as typesMod from "https://esm.sh/@babel/types@7.28.5";',
      'import * as generatorMod from "https://esm.sh/@babel/generator@7.28.5";',
      'const resolveFn = (m) => (typeof m === "function" ? m : (typeof m?.default === "function" ? m.default : (typeof m?.default?.default === "function" ? m.default.default : null)));',
      'const parser = parserMod.parse ? parserMod : (parserMod.default || parserMod);',
      'const types = typesMod.isIdentifier ? typesMod : (typesMod.default || typesMod);',
      'globalThis.__BABEL_RT__ = { parser, traverse: resolveFn(traverseMod), types, generator: resolveFn(generatorMod) };',
      coreCode,
      'await import("/app.js");',
    ].join('\n');
    fs.writeFileSync(bundleOut, esmWrapper, 'utf8');
  } else {
    await esbuild.build({
      entryPoints: [entryPath],
      bundle: true,
      platform: 'browser',
      format: 'iife',
      target: ['es2020'],
      minify: true,
      define: {
        'process.env.NODE_ENV': '"production"',
      },
      banner: {
        js: 'var process = globalThis.process || { env: {} };',
      },
      outfile: bundleOut,
    });
  }

  // 打包内置 6 个脱敏靶场与元数据
  const fixturesPayload = {
    version: pkg.version,
    allPasses: ALL_PASSES,
    safePasses: SAFE_PASSES,
    fixtures: BUILTIN_FIXTURES.map((item) => ({
      ...item,
      code: fs.readFileSync(path.join(FIXTURES_DIR, item.file), 'utf8'),
    })),
  };
  fs.writeFileSync(
    path.join(DIST, 'fixtures.json'),
    JSON.stringify(fixturesPayload),
    'utf8',
  );

  for (const file of ['styles.css', 'app.js', 'verify-worker.js']) {
    fs.copyFileSync(path.join(WEB_DIR, file), path.join(DIST, file));
  }

  const rawHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const scriptTag = useEsmCdn
    ? '<script type="module" src="/engine.esm.js"></script>'
    : '<script src="/engine.bundle.js"></script>\n  <script src="/app.js"></script>';
  const staticHtml = rawHtml.replace('<script src="/app.js"></script>', scriptTag);
  fs.writeFileSync(path.join(DIST, 'index.html'), staticHtml, 'utf8');

  const bundleSizeKb = (fs.statSync(bundleOut).size / 1024).toFixed(1);
  console.log(`[build-web] 静态构建完成 (${useEsmCdn ? 'ESM-CDN 轻量版' : '自托管完整版'}): ${DIST}`);
  console.log(`[build-web] ${bundleFileName} = ${bundleSizeKb} KB`);
}

build().catch((err) => {
  console.error('[build-web] 构建失败:', err);
  process.exit(1);
});
