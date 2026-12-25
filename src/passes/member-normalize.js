'use strict';

const traverse = require('@babel/traverse').default;
const types = require('@babel/types');

/**
 * Pass: member-normalize
 * 仅将合法标识符形式的计算属性（obj["foo"]）与对象字面量键（{ "bar": 1 }）归一化为点号与裸键。
 * 对含连字符、数字开头、保留字等非法标识符保持原状，绝不破坏语法。
 */
function runMemberNormalizePass(ast, stats) {
  let changed = false;

  traverse(ast, {
    MemberExpression(memberPath) {
      if (!memberPath.node.computed || !memberPath.get('property').isStringLiteral()) {
        return;
      }
      const propertyName = memberPath.node.property.value;
      if (!types.isValidIdentifier(propertyName, false)) return;

      memberPath.node.computed = false;
      memberPath.node.property = types.identifier(propertyName);
      stats.normalizedMembers += 1;
      changed = true;
    },
    ObjectProperty(propertyPath) {
      if (propertyPath.node.computed || !propertyPath.get('key').isStringLiteral()) {
        return;
      }
      const propertyName = propertyPath.node.key.value;
      if (!types.isValidIdentifier(propertyName, false)) return;

      propertyPath.node.key = types.identifier(propertyName);
      stats.normalizedMembers += 1;
      changed = true;
    },
  });

  return changed;
}

module.exports = {
  name: 'member-normalize',
  run: runMemberNormalizePass,
};
