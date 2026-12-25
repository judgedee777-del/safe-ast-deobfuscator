// 脱敏混淆靶场 02：简易凯撒位移与校验和计算器
// 叠加技法：OB 风格多层对象花指令（字符串属性、二元/逻辑包装函数、调用转发）+ 十六进制数字 + Unicode 转义
function caesarChecksum(input, shift) {
  var _0xProxy = {
    'add': function (a, b) { return a + b; },
    'mod': function (a, b) { return a % b; },
    'xor': function (a, b) { return a ^ b; },
    'mul': function (a, b) { return a * b; },
    'call1': function (fn, arg) { return fn(arg); },
    'prefix': '\u0063\u0073\u003a',
    'sep': '\x2d',
  };

  var raw = _0xProxy['call1'](String, input);
  var out = [];
  var sum = 0x0;
  var step = _0xProxy['mod'](_0xProxy['add'](shift, 0x1a), 0x1a);

  for (var i = 0x0; i < raw['length']; i++) {
    var code = raw['charCodeAt'](i);
    if (code >= 0x61 && code <= 0x7a) {
      var shifted = _0xProxy['add'](0x61, _0xProxy['mod'](_0xProxy['add'](code - 0x61, step), 0x1a));
      out['push'](String['fromCharCode'](shifted));
      sum = _0xProxy['xor'](sum, _0xProxy['mul'](shifted, _0xProxy['add'](i, 0x1)));
    } else {
      out['push'](raw['charAt'](i));
      sum = _0xProxy['xor'](sum, code);
    }
  }

  return _0xProxy['prefix'] + out['join']('') + _0xProxy['sep'] + (sum >>> 0x0)['toString'](0x10);
}
