'use strict';

const traverse = require('@babel/traverse').default;

/**
 * Pass: literals
 * 归一化 Unicode/十六进制转义字符串（如 '\u4f60\x21'）与非十进制数字（0x/0b/0o）。
 * 通过清除 Babel 节点保留的 extra.raw 触发可读源码再生，且不会修改任何运行时值。
 */
function runLiteralsPass(ast, stats) {
  let changed = false;

  traverse(ast, {
    StringLiteral(path) {
      const raw = path.node.extra?.raw;
      if (typeof raw !== 'string') return;
      if (!/\\(?:u[0-9a-fA-F]{4}|u\{[0-9a-fA-F]+\}|x[0-9a-fA-F]{2})/.test(raw)) {
        return;
      }
      delete path.node.extra;
      stats.normalizedLiterals += 1;
      changed = true;
    },
    NumericLiteral(path) {
      const raw = path.node.extra?.raw;
      if (typeof raw !== 'string') return;
      if (!/^0[xbo]/i.test(raw)) return;
      delete path.node.extra;
      stats.normalizedLiterals += 1;
      changed = true;
    },
  });

  return changed;
}

module.exports = {
  name: 'literals',
  run: runLiteralsPass,
};
