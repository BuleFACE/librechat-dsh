/**
 * 流式 ZIP（STORE，不压缩）写入器。
 *
 * 约束：worktree 不许装新依赖（jszip 非流式、archiver 没有）；这里只用 Node 内置能力，
 * 按条目顺序逐条写出本地头 + 数据，中央目录只收元数据（不含载荷），整包不一次性读进内存。
 * 每条产物在任一时刻只驻留其自身 Buffer；条目之间顺序处理。
 *
 * 仅实现 ZIP32 STORE（method=0），覆盖 out/ 小产物场景；不支持加密 / 数据描述符 / 压缩。
 */
'use strict';

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

/** CRC32（IEEE），返回无符号 32 位整数。 */
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** 当前时刻转 DOS 时间 / 日期（UTC 口径，ZIP 通用字段）。 */
function dosDateTime(date = new Date()) {
  const time =
    ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((date.getSeconds() / 2) & 0x1f);
  const day =
    (((date.getFullYear() - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0xf) << 5) | (date.getDate() & 0x1f);
  return { time: time & 0xffff, date: day & 0xffff };
}

const CENTRAL_ENTRY_FIXED = 46;
const LOCAL_HEADER_FIXED = 30;
const EOCD_FIXED = 22;

/**
 * 绑定一个可写流（HTTP res），逐条追加条目，最后 `finalize()` 写中央目录与 EOCD。
 * 调用方负责在 finalize 后 `res.end()`。
 */
class ZipStoreWriter {
  constructor(out) {
    this.out = out;
    this.central = [];
    this.offset = 0;
    this.finished = false;
  }

  _write(chunk) {
    return new Promise((resolve, reject) => {
      this.out.write(chunk, (err) => (err ? reject(err) : resolve()));
    });
  }

  /**
   * 追加一个条目。
   * @param {string} name ZIP 内 POSIX 相对路径（调用方已做规范化 / 越界校验）
   * @param {Buffer} data 条目字节（单条缓冲，整包不聚合）
   */
  async addEntry(name, data) {
    if (this.finished) throw new Error('ZIP 已收尾，不能再追加条目');
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const size = data.length;
    const { time, date } = dosDateTime();

    const local = Buffer.alloc(LOCAL_HEADER_FIXED);
    local.writeUInt32LE(0x04034b50, 0); // local file header signature
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // flags: UTF-8 名称
    local.writeUInt16LE(0, 8); // method: STORE
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(size, 18); // compressed size
    local.writeUInt32LE(size, 22); // uncompressed size
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // extra length

    const localOffset = this.offset;
    await this._write(local);
    await this._write(nameBuf);
    await this._write(data);
    this.offset += LOCAL_HEADER_FIXED + nameBuf.length + size;

    this.central.push({ nameBuf, crc, size, localOffset });
  }

  /** 写中央目录 + EOCD，返回中央目录字节数。 */
  async finalize() {
    if (this.finished) return;
    this.finished = true;

    const centralChunks = [];
    let centralSize = 0;
    for (const entry of this.central) {
      const c = Buffer.alloc(CENTRAL_ENTRY_FIXED);
      c.writeUInt32LE(0x02014b50, 0); // central header signature
      c.writeUInt16LE(20, 4); // version made by
      c.writeUInt16LE(20, 6); // version needed
      c.writeUInt16LE(0x0800, 8); // flags UTF-8
      c.writeUInt16LE(0, 10); // method STORE
      const { time, date } = dosDateTime();
      c.writeUInt16LE(time, 12);
      c.writeUInt16LE(date, 14);
      c.writeUInt32LE(entry.crc, 16);
      c.writeUInt32LE(entry.size, 20);
      c.writeUInt32LE(entry.size, 24);
      c.writeUInt16LE(entry.nameBuf.length, 28);
      c.writeUInt16LE(0, 30); // extra length
      c.writeUInt16LE(0, 32); // comment length
      c.writeUInt16LE(0, 34); // disk number start
      c.writeUInt16LE(0, 36); // internal attrs
      c.writeUInt32LE(0, 38); // external attrs
      c.writeUInt32LE(entry.localOffset, 42);
      centralChunks.push(c, entry.nameBuf);
      centralSize += CENTRAL_ENTRY_FIXED + entry.nameBuf.length;
    }

    const centralOffset = this.offset;
    for (const chunk of centralChunks) {
      await this._write(chunk);
    }

    const eocd = Buffer.alloc(EOCD_FIXED);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4); // disk number
    eocd.writeUInt16LE(0, 6); // central dir disk
    eocd.writeUInt16LE(this.central.length, 8); // entries on this disk
    eocd.writeUInt16LE(this.central.length, 10); // total entries
    eocd.writeUInt32LE(centralSize, 12);
    eocd.writeUInt32LE(centralOffset, 16);
    eocd.writeUInt16LE(0, 20); // comment length
    await this._write(eocd);

    return centralSize;
  }
}

module.exports = { ZipStoreWriter, crc32 };
