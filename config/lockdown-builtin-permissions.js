/**
 * 门户纠偏 A2：彻底下线内置「提示词 / 记忆」（连带收敛书签 / 多会话）。
 *
 * 机制结论（LibreChat 1.3.19，实证见 _probe/ui-correction/portal-side.md）：
 * - 侧栏入口与服务端接口都读 Mongo `roles` 集合文档里的 `permissions.<TYPE>.<PERM>`，
 *   客户端经 `GET /api/roles/:roleName` 拉取，服务端 `/api/prompts/*`、`/api/memories/*`
 *   用同一套角色权限做二次守卫；yaml `interface.*` 只决定 startupConfig 界面开关，
 *   不直接删除侧栏入口。
 * - 本脚本对系统角色 ADMIN / USER 做幂等 $set，把下列权限位置 false；
 *   其余权限块原样保留，不做整体覆盖。
 *
 * 用法：
 *   node config/lockdown-builtin-permissions.js --dry-run   # 只打印将落库的字段
 *   node config/lockdown-builtin-permissions.js             # 落库
 *
 * 环境变量：MONGO_URI 覆盖默认库（默认取 .env / connectDb 既有口径）。
 */
const path = require('path');
require('module-alias/register');
const connect = require('./connect');

const ROLE_NAMES = ['ADMIN', 'USER'];

/** 要关闭的权限块 → 权限位（与 data-provider Permissions 枚举字符串一致）。 */
const CLOSED_BLOCKS = {
  PROMPTS: ['USE', 'CREATE', 'SHARE', 'SHARE_PUBLIC'],
  MEMORIES: ['USE', 'CREATE', 'UPDATE', 'READ', 'OPT_OUT'],
  BOOKMARKS: ['USE'],
  MULTI_CONVO: ['USE'],
};

function buildSetOps() {
  const ops = {};
  for (const [block, perms] of Object.entries(CLOSED_BLOCKS)) {
    for (const perm of perms) {
      ops[`permissions.${block}.${perm}`] = false;
    }
  }
  return ops;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  await connect();

  const mongoose = require('mongoose');
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('Mongo 连接未建立，无法读取 roles 集合');
  }

  const setOps = buildSetOps();
  const rolesCol = db.collection('roles');
  const before = await rolesCol.find({ name: { $in: ROLE_NAMES } }).toArray();

  console.log(`\n=== ${dryRun ? 'DRY-RUN' : 'APPLY'} 关闭内置权限（角色: ${ROLE_NAMES.join(', ')}）===`);
  console.log('将置 false 的字段：', JSON.stringify(setOps, null, 2));

  for (const role of before) {
    const p = role.permissions || {};
    const snapshot = {};
    for (const block of Object.keys(CLOSED_BLOCKS)) {
      snapshot[block] = p[block];
    }
    console.log(`\n[前] ${role.name} 当前相关权限：`, JSON.stringify(snapshot, null, 2));
  }

  if (dryRun) {
    console.log('\nDRY-RUN：未写库。去掉 --dry-run 落库。');
    process.exit(0);
  }

  const results = [];
  for (const name of ROLE_NAMES) {
    const res = await rolesCol.updateOne({ name }, { $set: setOps });
    results.push({ name, matched: res.matchedCount, modified: res.modifiedCount });
  }

  const after = await rolesCol.find({ name: { $in: ROLE_NAMES } }).toArray();
  for (const role of after) {
    const p = role.permissions || {};
    const snapshot = {};
    for (const block of Object.keys(CLOSED_BLOCKS)) {
      snapshot[block] = p[block];
    }
    console.log(`\n[后] ${role.name} 相关权限：`, JSON.stringify(snapshot, null, 2));
  }

  console.log('\n落库结果：', JSON.stringify(results, null, 2));
  console.log('\n注意：角色权限带进程内缓存；已运行的门户实例需重启（或等待缓存失效）后读到新值。');
  process.exit(0);
}

main().catch((err) => {
  console.error('权限锁定失败：', err);
  process.exit(1);
});
