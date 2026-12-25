'use strict';

const traverse = require('@babel/traverse').default;
const types = require('@babel/types');

const { primitiveLiteralValue } = require('../safe-eval.js');

function isWriteContext(memberPath) {
  const parentPath = memberPath.parentPath;
  return (
    (parentPath.isAssignmentExpression() && parentPath.get('left') === memberPath)
    || (parentPath.isUpdateExpression() && parentPath.get('argument') === memberPath)
    || (
      parentPath.isUnaryExpression({ operator: 'delete' })
      && parentPath.get('argument') === memberPath
    )
  );
}

/**
 * 逃逸分析与写上下文检查：仅当数组绑定的每一处引用都是只读的静态整数下标访问时才允许内联。
 * 任何别名逃逸（const x = r）、方法调用（r.reverse()）、写操作（r[0] = ...）均直接放弃整组内联。
 */
function bindingHasOnlyStaticReads(binding) {
  return binding.referencePaths.every((referencePath) => {
    const memberPath = referencePath.parentPath;
    return (
      memberPath.isMemberExpression()
      && memberPath.get('object') === referencePath
      && memberPath.node.computed
      && memberPath.get('property').isNumericLiteral()
      && Number.isInteger(memberPath.node.property.value)
      && !isWriteContext(memberPath)
    );
  });
}

function collectLiteralArrays(ast) {
  const arraysByBinding = new Map();

  traverse(ast, {
    CallExpression(callPath) {
      const calleePath = callPath.get('callee');
      if (!calleePath.isFunctionExpression() && !calleePath.isArrowFunctionExpression()) {
        return;
      }

      const parameterPaths = calleePath.get('params');
      const argumentPaths = callPath.get('arguments');
      for (let index = 0; index < parameterPaths.length; index += 1) {
        const parameterPath = parameterPaths[index];
        const argumentPath = argumentPaths[index];
        if (!parameterPath?.isIdentifier() || !argumentPath?.isArrayExpression()) {
          continue;
        }

        const values = [];
        let supported = true;
        for (const element of argumentPath.node.elements) {
          const literal = primitiveLiteralValue(element);
          if (!literal.supported) {
            supported = false;
            break;
          }
          values.push(literal.value);
        }
        if (!supported) continue;

        const binding = parameterPath.scope.getBinding(parameterPath.node.name);
        if (binding?.constant && bindingHasOnlyStaticReads(binding)) {
          arraysByBinding.set(binding, values);
        }
      }
    },
  });

  return arraysByBinding;
}

/**
 * Pass: literal-arrays
 * 对安全、不可变、无逃逸的 IIFE 常量数组参数执行静态下标内联。
 */
function runLiteralArraysPass(ast, stats) {
  const arraysByBinding = collectLiteralArrays(ast);
  if (arraysByBinding.size === 0) return false;

  let changed = false;

  traverse(ast, {
    MemberExpression(memberPath) {
      if (
        !memberPath.node.computed
        || !memberPath.get('object').isIdentifier()
        || !memberPath.get('property').isNumericLiteral()
        || isWriteContext(memberPath)
      ) {
        return;
      }

      const index = memberPath.node.property.value;
      if (!Number.isInteger(index)) return;

      const binding = memberPath.scope.getBinding(memberPath.node.object.name);
      const values = binding && arraysByBinding.get(binding);
      if (!values || index < 0 || index >= values.length) return;

      memberPath.replaceWith(types.valueToNode(values[index]));
      stats.inlinedConstants += 1;
      changed = true;
    },
  });

  return changed;
}

module.exports = {
  name: 'literal-arrays',
  run: runLiteralArraysPass,
  collectLiteralArrays,
};
