'use strict';

const path = require('node:path');
const engine = require('../../src/index.js');

const PACKAGE_ROOT = path.resolve(__dirname, '..', '..');
const ENGINE_PATH = path.join(PACKAGE_ROOT, 'src', 'index.js');
const CLI_PATH = path.join(PACKAGE_ROOT, 'bin', 'safe-deob.js');

module.exports = {
  ENGINE_PATH,
  CLI_PATH,
  deobfuscateCode: engine.deobfuscateCode,
  deobfuscateFile: engine.deobfuscateFile,
};
