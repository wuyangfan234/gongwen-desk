// #27 索引库损坏的恢复：本地文件库索引（fts.mjs LocalIndex）与稿库索引（docindex.mjs DocIndex）都是插件数据目录里的
// 派生缓存，内容可以从原文件 / 稿件仓库重建。库文件被写坏（不是 SQLite 文件、页损坏）时，「重建」不能接着往坏库里写——
// 真机 #27：设置页提示「索引库可能已损坏，点『重建索引』」，点了却报「重建索引失败」，只能手动删文件再重载插件。
// 这里判定「库坏了」，并把库文件连同 -wal / -shm 删掉，调用方随后重新打开一个空库从头建。
import { rm } from 'node:fs/promises'

/** node:sqlite 抛的「文件不是数据库 / 库已损坏」：SQLITE_NOTADB(26)、SQLITE_CORRUPT(11)。其余错误（磁盘满、权限）不算，原样抛。 */
export function isCorruptDb(error) {
  const code = Number(error?.errcode)
  if (code === 26 || code === 11) return true
  return /file is not a database|database disk image is malformed/i.test(String(error?.message || ''))
}

/** 删掉坏库（含 WAL 与共享内存文件）；':memory:' 无文件可删。 */
export async function removeDbFiles(file) {
  if (!file || file === ':memory:') return
  for (const f of [file, `${file}-wal`, `${file}-shm`]) await rm(f, { force: true })
}
