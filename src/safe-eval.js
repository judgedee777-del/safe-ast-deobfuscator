'use strict';

const types = require('@babel/types');

const UNSUPPORTED = Symbol('unsupported');
const RETURN = Symbol('return');
const MAX_LOOP_ITERATIONS = 10000;

const SAFE_DECODER_GLOBALS = new Set(['String', 'parseInt', 'parseFloat', 'Number']);

/**
 * 判断运行期求值结果是否为可安全写回 AST 的原始值。
 * 故意排除 NaN、Infinity、-Infinity 与 -0：
 * - NaN / Infinity 若写回标识符可能被局部同名变量遮蔽；
 * - -0 在 Object.is(-0, 0) 下与 0 语义不同。
 */
function isFoldablePrimitive(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) && !Object.is(value, -0);
  }
  return false;
}

/**
 * 读取简单原始字面量（含 +1 / -1 / !0 等安全一元字面量）。
 */
function primitiveLiteralValue(node) {
  if (
    types.isStringLiteral(node)
    || types.isBooleanLiteral(node)
  ) {
    return { supported: true, value: node.value };
  }
  if (types.isNumericLiteral(node)) {
    return isFoldablePrimitive(node.value)
      ? { supported: true, value: node.value }
      : { supported: false };
  }
  if (types.isNullLiteral(node)) {
    return { supported: true, value: null };
  }
  if (
    types.isUnaryExpression(node)
    && (node.operator === '-' || node.operator === '+' || node.operator === '!')
    && types.isNumericLiteral(node.argument)
  ) {
    const value = node.operator === '-'
      ? -node.argument.value
      : node.operator === '+'
        ? +node.argument.value
        : !node.argument.value;
    return isFoldablePrimitive(value)
      ? { supported: true, value }
      : { supported: false };
  }
  return { supported: false };
}

function applyBinaryOperator(operator, left, right) {
  switch (operator) {
    case '+': return left + right;
    case '-': return left - right;
    case '*': return left * right;
    case '/': return left / right;
    case '%': return left % right;
    case '**': return left ** right;
    case '|': return left | right;
    case '&': return left & right;
    case '^': return left ^ right;
    case '<<': return left << right;
    case '>>': return left >> right;
    case '>>>': return left >>> right;
    case '==': return left == right; // 刻意保持源 JS 抽象相等语义
    case '===': return left === right;
    case '!=': return left != right; // 刻意保持源 JS 抽象不等语义
    case '!==': return left !== right;
    case '<': return left < right;
    case '<=': return left <= right;
    case '>': return left > right;
    case '>=': return left >= right;
    default: return UNSUPPORTED;
  }
}

function applyUnaryOperator(operator, value) {
  switch (operator) {
    case '!': return !value;
    case '+': return +value;
    case '-': return -value;
    case '~': return ~value;
    case 'typeof': return typeof value;
    default: return UNSUPPORTED;
  }
}

function readSafeMember(object, property) {
  if (property === 'length' && (typeof object === 'string' || Array.isArray(object))) {
    return object.length;
  }
  if (Number.isInteger(property) && (typeof object === 'string' || Array.isArray(object))) {
    return object[property];
  }
  return UNSUPPORTED;
}

/**
 * 词法作用域隔离环境：同时支持 var 函数作用域提升与 let/const 块级遮蔽。
 */
class SafeEnvironment {
  constructor(parent = null, functionScope = null) {
    this.parent = parent;
    this.functionScope = functionScope || this;
    this.values = new Map();
  }

  has(name) {
    return this.values.has(name) || Boolean(this.parent?.has(name));
  }

  get(name) {
    if (this.values.has(name)) return this.values.get(name);
    return this.parent ? this.parent.get(name) : undefined;
  }

  declare(name, value, kind = 'let') {
    const target = kind === 'var' ? this.functionScope : this;
    target.values.set(name, value);
  }

  set(name, value) {
    if (this.values.has(name)) {
      this.values.set(name, value);
      return true;
    }
    return this.parent ? this.parent.set(name, value) : false;
  }

  child() {
    return new SafeEnvironment(this, this.functionScope);
  }
}

/**
 * 无副作用的 AST 表达式安全求值器（不调用 eval / Function）。
 */
function evaluateStaticExpression(node, env) {
  if (!node) return undefined;

  if (
    types.isStringLiteral(node)
    || types.isNumericLiteral(node)
    || types.isBooleanLiteral(node)
  ) {
    return node.value;
  }
  if (types.isNullLiteral(node)) {
    return null;
  }
  if (types.isIdentifier(node)) {
    return env.has(node.name) ? env.get(node.name) : UNSUPPORTED;
  }
  if (types.isArrayExpression(node)) {
    const result = [];
    for (const element of node.elements) {
      if (!element || types.isSpreadElement(element)) return UNSUPPORTED;
      const value = evaluateStaticExpression(element, env);
      if (value === UNSUPPORTED) return UNSUPPORTED;
      result.push(value);
    }
    return result;
  }
  if (types.isBinaryExpression(node)) {
    const left = evaluateStaticExpression(node.left, env);
    const right = evaluateStaticExpression(node.right, env);
    if (left === UNSUPPORTED || right === UNSUPPORTED) return UNSUPPORTED;
    return applyBinaryOperator(node.operator, left, right);
  }
  if (types.isUnaryExpression(node)) {
    const value = evaluateStaticExpression(node.argument, env);
    if (value === UNSUPPORTED) return UNSUPPORTED;
    return applyUnaryOperator(node.operator, value);
  }
  if (types.isLogicalExpression(node)) {
    const left = evaluateStaticExpression(node.left, env);
    if (left === UNSUPPORTED) return UNSUPPORTED;
    if (node.operator === '&&') {
      return left ? evaluateStaticExpression(node.right, env) : left;
    }
    if (node.operator === '||') {
      return left ? left : evaluateStaticExpression(node.right, env);
    }
    if (node.operator === '??') {
      return left !== null && left !== undefined
        ? left
        : evaluateStaticExpression(node.right, env);
    }
    return UNSUPPORTED;
  }
  if (types.isConditionalExpression(node)) {
    const test = evaluateStaticExpression(node.test, env);
    if (test === UNSUPPORTED) return UNSUPPORTED;
    return evaluateStaticExpression(test ? node.consequent : node.alternate, env);
  }
  if (types.isSequenceExpression(node)) {
    let result;
    for (const expression of node.expressions) {
      result = evaluateStaticExpression(expression, env);
      if (result === UNSUPPORTED) return UNSUPPORTED;
    }
    return result;
  }
  if (types.isMemberExpression(node)) {
    const object = evaluateStaticExpression(node.object, env);
    if (object === UNSUPPORTED) return UNSUPPORTED;
    let property;
    if (node.computed) {
      property = evaluateStaticExpression(node.property, env);
      if (property === UNSUPPORTED) return UNSUPPORTED;
    } else if (types.isIdentifier(node.property)) {
      property = node.property.name;
    } else {
      return UNSUPPORTED;
    }
    return readSafeMember(object, property);
  }
  if (types.isAssignmentExpression(node)) {
    if (!types.isIdentifier(node.left) || !env.has(node.left.name)) {
      return UNSUPPORTED;
    }
    const right = evaluateStaticExpression(node.right, env);
    if (right === UNSUPPORTED) return UNSUPPORTED;
    const oldValue = env.get(node.left.name);
    const operator = node.operator === '=' ? null : node.operator.slice(0, -1);
    const value = operator === null
      ? right
      : applyBinaryOperator(operator, oldValue, right);
    if (value === UNSUPPORTED) return UNSUPPORTED;
    env.set(node.left.name, value);
    return value;
  }
  if (types.isUpdateExpression(node)) {
    if (!types.isIdentifier(node.argument) || !env.has(node.argument.name)) {
      return UNSUPPORTED;
    }
    const oldValue = env.get(node.argument.name);
    if (typeof oldValue !== 'number') return UNSUPPORTED;
    const newValue = node.operator === '++' ? oldValue + 1 : oldValue - 1;
    env.set(node.argument.name, newValue);
    return node.prefix ? newValue : oldValue;
  }
  if (types.isCallExpression(node)) {
    const args = [];
    for (const argument of node.arguments) {
      if (types.isSpreadElement(argument)) return UNSUPPORTED;
      const value = evaluateStaticExpression(argument, env);
      if (value === UNSUPPORTED) return UNSUPPORTED;
      args.push(value);
    }

    if (
      types.isMemberExpression(node.callee)
      && types.isIdentifier(node.callee.object, { name: 'String' })
      && !env.has('String')
      && types.isIdentifier(node.callee.property, { name: 'fromCharCode' })
      && !node.callee.computed
      && args.every((value) => typeof value === 'number')
    ) {
      return String.fromCharCode(...args);
    }

    if (!types.isMemberExpression(node.callee)) {
      if (types.isIdentifier(node.callee) && !env.has(node.callee.name)) {
        const globalName = node.callee.name;
        if (globalName === 'parseInt' && args.length >= 1 && args.length <= 2) {
          return parseInt(args[0], args.length === 2 ? args[1] : undefined);
        }
        if (globalName === 'parseFloat' && args.length === 1) {
          return parseFloat(args[0]);
        }
        if (globalName === 'Number' && args.length === 1) {
          return Number(args[0]);
        }
        if (globalName === 'String' && args.length === 1) {
          return String(args[0]);
        }
      }
      return UNSUPPORTED;
    }

    const receiver = evaluateStaticExpression(node.callee.object, env);
    if (receiver === UNSUPPORTED) return UNSUPPORTED;
    const method = node.callee.computed
      ? evaluateStaticExpression(node.callee.property, env)
      : node.callee.property.name;
    if (method === UNSUPPORTED) return UNSUPPORTED;

    if (method === 'charCodeAt' && typeof receiver === 'string') {
      return receiver.charCodeAt(...args);
    }
    if (method === 'charAt' && typeof receiver === 'string') {
      return receiver.charAt(...args);
    }
    if (method === 'split' && typeof receiver === 'string') {
      return receiver.split(...args);
    }
    // 修复 B3：严格遵循 JS Array.prototype.reverse() 的原地变异语义（仅作用于解释器私有数组）
    if (method === 'reverse' && Array.isArray(receiver) && args.length === 0) {
      return receiver.reverse();
    }
    if (method === 'join' && Array.isArray(receiver)) {
      return receiver.join(...args);
    }
    if (method === 'push' && Array.isArray(receiver)) {
      return receiver.push(...args);
    }
    if (method === 'concat' && (typeof receiver === 'string' || Array.isArray(receiver))) {
      return receiver.concat(...args);
    }
    if (method === 'slice' && (typeof receiver === 'string' || Array.isArray(receiver))) {
      return receiver.slice(...args);
    }
    if (method === 'indexOf' && (typeof receiver === 'string' || Array.isArray(receiver))) {
      return receiver.indexOf(...args);
    }
    if (method === 'toString' && typeof receiver === 'number' && args.length <= 1) {
      return receiver.toString(...args);
    }
    return UNSUPPORTED;
  }

  return UNSUPPORTED;
}

function executeVariableDeclaration(node, env) {
  for (const declaration of node.declarations) {
    if (!types.isIdentifier(declaration.id)) return UNSUPPORTED;
    const value = declaration.init
      ? evaluateStaticExpression(declaration.init, env)
      : undefined;
    if (value === UNSUPPORTED) return UNSUPPORTED;
    env.declare(declaration.id.name, value, node.kind);
  }
  return undefined;
}

function executeStatement(node, env, state, createBlockScope = true) {
  if (types.isBlockStatement(node)) {
    const blockEnv = createBlockScope ? env.child() : env;
    for (const statement of node.body) {
      const result = executeStatement(statement, blockEnv, state);
      if (result === UNSUPPORTED || (result && result.type === RETURN)) return result;
    }
    return undefined;
  }
  if (types.isVariableDeclaration(node)) {
    return executeVariableDeclaration(node, env);
  }
  if (types.isExpressionStatement(node)) {
    return evaluateStaticExpression(node.expression, env);
  }
  if (types.isReturnStatement(node)) {
    const value = evaluateStaticExpression(node.argument, env);
    return value === UNSUPPORTED ? UNSUPPORTED : { type: RETURN, value };
  }
  if (types.isIfStatement(node)) {
    const test = evaluateStaticExpression(node.test, env);
    if (test === UNSUPPORTED) return UNSUPPORTED;
    if (test) return executeStatement(node.consequent, env, state);
    return node.alternate ? executeStatement(node.alternate, env, state) : undefined;
  }
  if (types.isForStatement(node)) {
    const loopEnv = types.isVariableDeclaration(node.init) && node.init.kind !== 'var'
      ? env.child()
      : env;
    if (node.init) {
      const init = types.isVariableDeclaration(node.init)
        ? executeVariableDeclaration(node.init, loopEnv)
        : evaluateStaticExpression(node.init, loopEnv);
      if (init === UNSUPPORTED) return UNSUPPORTED;
    }
    while (true) {
      state.iterations += 1;
      if (state.iterations > state.maxIterations) return UNSUPPORTED;
      if (node.test) {
        const test = evaluateStaticExpression(node.test, loopEnv);
        if (test === UNSUPPORTED) return UNSUPPORTED;
        if (!test) break;
      }
      const body = executeStatement(node.body, loopEnv, state);
      if (body === UNSUPPORTED || (body && body.type === RETURN)) return body;
      if (node.update) {
        const update = evaluateStaticExpression(node.update, loopEnv);
        if (update === UNSUPPORTED) return UNSUPPORTED;
      }
    }
    return undefined;
  }
  if (types.isWhileStatement(node)) {
    while (true) {
      state.iterations += 1;
      if (state.iterations > state.maxIterations) return UNSUPPORTED;
      const test = evaluateStaticExpression(node.test, env);
      if (test === UNSUPPORTED) return UNSUPPORTED;
      if (!test) break;
      const body = executeStatement(node.body, env, state);
      if (body === UNSUPPORTED || (body && body.type === RETURN)) return body;
    }
    return undefined;
  }
  if (types.isEmptyStatement(node)) {
    return undefined;
  }
  return UNSUPPORTED;
}

function executeSafeFunction(functionNode, args, maxIterations = MAX_LOOP_ITERATIONS) {
  if (
    functionNode.params.length !== args.length
    || !functionNode.params.every((parameter) => types.isIdentifier(parameter))
  ) {
    return UNSUPPORTED;
  }
  const env = new SafeEnvironment();
  for (let index = 0; index < functionNode.params.length; index += 1) {
    env.declare(functionNode.params[index].name, args[index], 'var');
  }
  const result = executeStatement(
    functionNode.body,
    env,
    { iterations: 0, maxIterations },
    false,
  );
  return result && result.type === RETURN ? result.value : UNSUPPORTED;
}

module.exports = {
  UNSUPPORTED,
  RETURN,
  MAX_LOOP_ITERATIONS,
  SAFE_DECODER_GLOBALS,
  SafeEnvironment,
  isFoldablePrimitive,
  primitiveLiteralValue,
  evaluateStaticExpression,
  executeSafeFunction,
};
