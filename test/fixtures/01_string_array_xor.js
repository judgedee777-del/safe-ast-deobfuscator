// 脱敏混淆靶场 01：FNV-1a 哈希与十六进制编码
// 叠加技法：IIFE 常量数组 + 链式 XOR 局部解码器 + 计算属性访问 + 静态字符串拼接
var fnv1aHex = (function (c, k) {
  function dec(str) {
    if (!str) return "";
    for (var out = "", prev = 4096, i = 0; i < str.length; i++) {
      var code = str.charCodeAt(i);
      out += String.fromCharCode(code ^ prev);
      prev = code;
    }
    return out;
  }

  return function (text) {
    var s = String(text);
    var hash = c[0];
    var m1 = dec("\u1063\u100b\u106a\u1018\u105b\u1034\u1050\u1035\u1074\u1000"); // "charCodeAt"
    var m2 = k[0] + k[1]; // "toString"
    var m3 = ["pad", "Start"].join("");
    for (var i = 0; i < s["length"]; i++) {
      hash ^= s[m1](i);
      hash = (hash + (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24)) >>> 0;
    }
    return hash[m2](c[1])[m3](c[2], "0");
  };
})([2166136261, 16, 8], ["to", "String"]);
