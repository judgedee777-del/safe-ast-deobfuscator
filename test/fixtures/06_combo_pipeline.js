// 脱敏混淆靶场 06：综合协议编解码器（JSON + Checksum）
// 同时叠加：Unicode/十六进制、IIFE 常量数组、Hex 解码器、OB 对象花指令、while/split 控制流平坦化、静态死分支
var encodePacket = (function (tbl) {
  function hexDec(s) {
    if (!s) return "";
    var arr = [];
    var parts = s.split(",");
    for (var i = 0; i < parts.length; i++) {
      arr.push(String.fromCharCode(parseInt(parts[i], 16)));
    }
    return arr.join("");
  }

  var _ops = {
    'mix': function (a, b) { return ((a * 0x1f) + b) & 0xffff; },
    'join2': function (a, b) { return a + b; },
    'ver': '\u0076\u0032',
  };

  return function (channel, payload) {
    var _flow = "2|0|3|1".split("|");
    var _p = 0;
    var serialized, check, out, i;

    while (true) {
      switch (_flow[_p++]) {
        case "0":
          check = 0x0;
          for (i = 0x0; i < serialized["length"]; i++) {
            check = _ops['mix'](check, serialized[hexDec("63,68,61,72,43,6f,64,65,41,74")](i));
          }
          continue;
        case "1":
          return out;
        case "2":
          if (true) {
            serialized = JSON[tbl[0]]({
              "c": String(channel),
              "d": payload,
              "v": _ops['ver'],
            });
          } else {
            serialized = "{}";
          }
          continue;
        case "3":
          out = _ops['join2'](
            _ops['join2'](check[tbl[1]](0x10)["padStart"](0x4, "0"), "|"),
            serialized
          );
          continue;
      }
      break;
    }
  };
})(["stringify", "toString"]);
