'use strict';

// 浏览器静态打包入口（供 Cloudflare Pages / Workers Static Assets 零后端运行）
const core = require('../core.js');
const pkg = require('../../package.json');

globalThis.SafeAstEngine = {
  version: pkg.version,
  ALL_PASSES: core.ALL_PASSES,
  SAFE_PASSES: core.SAFE_PASSES,
  parseCode: core.parseCode,
  deobfuscateCode: core.deobfuscateCode,
};
