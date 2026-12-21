/*
 * Prism AI — générateur ZIP natif (méthode "store", sans dépendance).
 * Expose PrismZip.zip({ 'nom.txt': 'contenu', ... }) -> Uint8Array.
 */
(function (global) {
  'use strict';

  var CRC_TABLE = null;

  function crcTable() {
    if (CRC_TABLE) return CRC_TABLE;
    CRC_TABLE = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      CRC_TABLE[n] = c >>> 0;
    }
    return CRC_TABLE;
  }

  function crc32(bytes) {
    var table = crcTable();
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) {
      c = table[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function strToBytes(str) {
    var out = new Uint8Array(str.length);
    for (var i = 0; i < str.length; i++) {
      var code = str.charCodeAt(i);
      if (code > 255) {
        out[i] = 63;
      } else {
        out[i] = code;
      }
    }
    return out;
  }

  function utf8ToBytes(str) {
    if (global.TextEncoder) {
      return new global.TextEncoder().encode(str);
    }
    return strToBytes(str);
  }

  function isBinary(value) {
    return typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView && ArrayBuffer.isView(value);
  }

  function u16(arr, pos, val) {
    arr[pos] = val & 0xFF;
    arr[pos + 1] = (val >>> 8) & 0xFF;
  }

  function u32(arr, pos, val) {
    arr[pos] = val & 0xFF;
    arr[pos + 1] = (val >>> 8) & 0xFF;
    arr[pos + 2] = (val >>> 16) & 0xFF;
    arr[pos + 3] = (val >>> 24) & 0xFF;
  }

  function dosDateTime(date) {
    var d = date || new Date();
    var time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((Math.floor(d.getSeconds() / 2)) & 31);
    var day = (((d.getFullYear() - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
    return { time: time, day: day };
  }

  /*
   * files : objet { nom: contenuString ou tableau binaire }. Noms vides ou types ignorés.
   * Retour : Uint8Array (archive ZIP valide, méthode store).
   */
  function zip(files) {
    if (!files || typeof files !== 'object' || Array.isArray(files)) {
      throw new Error('PrismZip : aucun fichier valide à archiver.');
    }
    var names = [];
    for (var key in files) {
      if (Object.prototype.hasOwnProperty.call(files, key) && (typeof files[key] === 'string' || isBinary(files[key])) && key) {
        names.push(key);
      }
    }
    if (!names.length) {
      throw new Error('PrismZip : aucun fichier valide à archiver.');
    }
    names.sort();

    var stamp = dosDateTime(new Date());
    var locals = [];
    var centrals = [];
    var offset = 0;

    for (var i = 0; i < names.length; i++) {
      var nameBytes = utf8ToBytes(names[i]);
      var dataBytes = typeof files[names[i]] === 'string' ? utf8ToBytes(files[names[i]]) : new Uint8Array(files[names[i]].buffer, files[names[i]].byteOffset, files[names[i]].byteLength);
      var crc = crc32(dataBytes);

      var local = new Uint8Array(30 + nameBytes.length + dataBytes.length);
      u32(local, 0, 0x04034B50);
      u16(local, 4, 20);
      u16(local, 6, 0x0800);
      u16(local, 8, 0);
      u16(local, 10, stamp.time);
      u16(local, 12, stamp.day);
      u32(local, 14, crc);
      u32(local, 18, dataBytes.length);
      u32(local, 22, dataBytes.length);
      u16(local, 26, nameBytes.length);
      u16(local, 28, 0);
      local.set(nameBytes, 30);
      local.set(dataBytes, 30 + nameBytes.length);

      var central = new Uint8Array(46 + nameBytes.length);
      u32(central, 0, 0x02014B50);
      u16(central, 4, 20);
      u16(central, 6, 20);
      u16(central, 8, 0x0800);
      u16(central, 10, 0);
      u16(central, 12, stamp.time);
      u16(central, 14, stamp.day);
      u32(central, 16, crc);
      u32(central, 20, dataBytes.length);
      u32(central, 24, dataBytes.length);
      u16(central, 28, nameBytes.length);
      u16(central, 30, 0);
      u16(central, 32, 0);
      u16(central, 34, 0);
      u16(central, 36, 0);
      u32(central, 38, 0);
      u32(central, 42, offset);
      central.set(nameBytes, 46);

      locals.push(local);
      centrals.push(central);
      offset += local.length;
    }

    var centralSize = 0;
    for (var c = 0; c < centrals.length; c++) centralSize += centrals[c].length;

    var end = new Uint8Array(22);
    u32(end, 0, 0x06054B50);
    u16(end, 4, 0);
    u16(end, 6, 0);
    u16(end, 8, names.length);
    u16(end, 10, names.length);
    u32(end, 12, centralSize);
    u32(end, 16, offset);
    u16(end, 20, 0);

    var total = offset + centralSize + end.length;
    var out = new Uint8Array(total);
    var pos = 0;
    for (var l = 0; l < locals.length; l++) { out.set(locals[l], pos); pos += locals[l].length; }
    for (var ce = 0; ce < centrals.length; ce++) { out.set(centrals[ce], pos); pos += centrals[ce].length; }
    out.set(end, pos);
    return out;
  }

  var api = {
    zip: zip,
    crc32: crc32,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PrismZip = api;
})(typeof window !== 'undefined' ? window : globalThis);
