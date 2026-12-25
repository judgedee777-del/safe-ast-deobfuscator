'use strict';

const traverse = require('@babel/traverse').default;
const types = require('@babel/types');

const {
  UNSUPPORTED,
  SAFE_DECODER_GLOBALS,
  SafeEnvironment,
  isFoldablePrimitive,
  evaluateStaticExpression,
  executeSafeFunction,
} = require('../safe-eval.js');

function isBindingInsideFunction(binding, functionPath) {
  if (!binding) return false;
  const bindingFunctionScope = binding.scope.getFunctionParent();
  return binding.scope === functionPath.scope || bindingFunctionScope === functionPath.scope;
}

function isSafeDecoderFunction(functionPath) {
  if (!functionPath.node.params.every((parameter) => types.isIdentifier(parameter))) {
    return false;
  }

  let safe = true;
  functionPath.traverse({
    Function(innerPath) {
      safe = false;
      innerPath.stop();
    },
    'ThisExpression|NewExpression|AwaitExpression|YieldExpression|ThrowStatement|TryStatement|WithStatement|Super|MetaProperty'(
      forbiddenPath,
    ) {
      safe = false;
      forbiddenPath.stop();
    },
    ReferencedIdentifier(identifierPath) {
      const name = identifierPath.node.name;
      const binding = identifierPath.scope.getBinding(name);
      if (SAFE_DECODER_GLOBALS.has(name) && !binding) {
        return;
      }
      if (!isBindingInsideFunction(binding, functionPath)) {
        safe = false;
        identifierPath.stop();
      }
    },
  });
  return safe;
}

function scopeHasDynamicLookup(scopePath) {
  if (!scopePath) return true;
  let dynamic = false;
  scopePath.traverse({
    WithStatement(withPath) {
      dynamic = true;
      withPath.stop();
    },
    CallExpression(callPath) {
      if (callPath.get('callee').isIdentifier({ name: 'eval' })) {
        dynamic = true;
        callPath.stop();
      }
    },
  });
  return dynamic;
}

function collectSafeDecoderBindings(ast) {
  const functionsByBinding = new Map();

  traverse(ast, {
    Program(programPath) {
      programPath.scope.crawl();
    },
    FunctionDeclaration(functionPath) {
      if (!functionPath.node.id) return;
      const binding = functionPath.scope.parent.getBinding(functionPath.node.id.name);
      if (binding?.constant && isSafeDecoderFunction(functionPath)) {
        functionsByBinding.set(binding, {
          node: functionPath.node,
          declarationPath: functionPath,
        });
      }
    },
    VariableDeclarator(declarationPath) {
      if (!declarationPath.get('id').isIdentifier()) return;
      const initPath = declarationPath.get('init');
      if (!initPath.isFunctionExpression() && !initPath.isArrowFunctionExpression()) return;
      const binding = declarationPath.scope.getBinding(declarationPath.node.id.name);
      if (
        binding?.constant
        && types.isBlockStatement(initPath.node.body)
        && isSafeDecoderFunction(initPath)
      ) {
        functionsByBinding.set(binding, {
          node: initPath.node,
          declarationPath,
        });
      }
    },
  });

  return functionsByBinding;
}

/**
 * Pass: pure-decoders
 * 在隔离 AST 解释器中求值局部纯函数解码器（支持反转/XOR/Hex 等常见解码模式），
 * 拦截外部状态访问与死循环，并在全部调用点解码完成后安全清理 0 引用的局部空壳解码器。
 */
function runPureDecodersPass(ast, stats) {
  const functionsByBinding = collectSafeDecoderBindings(ast);
  if (functionsByBinding.size === 0) return false;

  let changed = false;
  const decodedBindings = new Set();

  traverse(ast, {
    CallExpression: {
      exit(callPath) {
        if (!callPath.get('callee').isIdentifier()) return;
        const binding = callPath.scope.getBinding(callPath.node.callee.name);
        const decoderInfo = binding && functionsByBinding.get(binding);
        if (!decoderInfo) return;

        const args = [];
        for (const argument of callPath.node.arguments) {
          if (types.isSpreadElement(argument)) return;
          const value = evaluateStaticExpression(argument, new SafeEnvironment());
          if (value === UNSUPPORTED || !isFoldablePrimitive(value)) return;
          args.push(value);
        }

        const value = executeSafeFunction(decoderInfo.node, args);
        if (value === UNSUPPORTED || !isFoldablePrimitive(value)) return;

        callPath.replaceWith(types.valueToNode(value));
        stats.decodedCalls += 1;
        decodedBindings.add(binding);
        changed = true;
      },
    },
  });

  // 全部调用已替换且剩余 0 引用的局部纯解码器，安全移除空壳定义（保留 Program 顶层函数供外部调用）
  if (decodedBindings.size > 0) {
    traverse(ast, {
      Program(programPath) {
        programPath.scope.crawl();
      },
    });
    for (const binding of decodedBindings) {
      const decoderInfo = functionsByBinding.get(binding);
      if (!decoderInfo || decoderInfo.declarationPath.removed) continue;
      if (binding.scope.path.isProgram()) continue;
      if (scopeHasDynamicLookup(binding.scope.path)) continue;

      const refreshed = binding.scope.getBinding(binding.identifier.name);
      if (
        refreshed
        && refreshed.constant
        && refreshed.constantViolations.length === 0
        && refreshed.referencePaths.length === 0
      ) {
        decoderInfo.declarationPath.remove();
      }
    }
  }

  return changed;
}

module.exports = {
  name: 'pure-decoders',
  run: runPureDecodersPass,
  collectSafeDecoderBindings,
};
