// 正文配图（纯逻辑，DOM / 画布 / RPC 由调用方注入，便于单测）。
// 图片存进本稿 assets/（asset.add），正文里写 ![说明](assets/文件名)；出件脚本只认稿件目录内的这种相对路径。

/** 出件脚本（python-docx）认得的格式；其余（webp / heic / avif…）先在页面转成 jpg。 */
export const DOC_IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'bmp']
/** 单张上限：RPC JSON 2MB，服务端收 1.4MB，这里留余量。超过就缩小重编码。 */
export const DOC_IMAGE_MAX = 1300000
export const DOC_IMAGE_SIDE = 2400
export const DOC_IMAGE_ACCEPT = 'image/*'

const extOf = name => (/\.([A-Za-z0-9]{1,8})$/.exec(String(name || ''))?.[1] || '').toLowerCase()
const stemOf = name => String(name || '').replace(/\.[A-Za-z0-9]{1,8}$/, '').trim()

export const isImageFile = file => String(file?.type || '').startsWith('image/') || /^(png|jpe?g|gif|bmp|webp|heic|heif|avif|tiff?)$/.test(extOf(file?.name))
/** 正文里能直接显示 / 出件的图片引用：只认 assets/<文件名>。 */
export const isAssetSrc = src => /^assets\/[^/\\]+\.(png|jpe?g|gif|bmp)$/i.test(String(src || '')) && !String(src).includes('..')
/** 这张图要不要先重编码：格式出件脚本不认，或太大。 */
export const needsRecode = (file, max = DOC_IMAGE_MAX) => !DOC_IMAGE_EXTS.includes(extOf(file?.name)) || Number(file?.size) > max
/** 图片说明的默认值：文件名去掉扩展名；方括号与换行会弄坏 Markdown，换成空格。 */
export const imageAlt = name => (stemOf(name) || '图片').replace(/[[\]\r\n]+/g, ' ').trim() || '图片'
export const imageMarkdown = (path, alt = '') => `![${String(alt).replace(/[[\]\r\n]+/g, ' ').trim()}](${path})`

/** 随消息告诉助手：这几张图已经在本稿里了，路径是什么、怎么引用。 */
export function imagesNote(saved) {
  if (!saved?.length) return ''
  return `图片已存入本稿：${saved.map(s => (s.name && !s.path.endsWith(`/${s.name}`) ? `${s.path}（原名 ${s.name}）` : s.path)).join('、')}。要放进正文，在修改里让图片单独占一行，写成 ![图片说明](上面的路径)。`
}

/**
 * 把一张图片整理成能存进稿件的样子：格式认得且不超限 → 原样；否则解码后缩到最长边 ≤ side，
 * 编成 jpg，还超限就再缩（每次 ×0.75，最多 6 次）。decode(file) → {width, height, …}；
 * render(bitmap, w, h) → Promise<Blob>（白底 jpg）；make(blob, name) → File。
 */
export async function fitImage(file, { decode, render, make = (blob, name) => new File([blob], name, { type: 'image/jpeg' }), max = DOC_IMAGE_MAX, side = DOC_IMAGE_SIDE } = {}) {
  if (!needsRecode(file, max)) return file
  let bitmap
  try { bitmap = await decode(file) } catch { throw new Error(`「${file.name}」这张图片浏览器打不开，没有存入（可先另存为 PNG 或 JPG）`) }
  const long = Math.max(bitmap.width, bitmap.height) || 1
  let scale = Math.min(1, side / long)
  for (let i = 0; i < 6; i++) {
    const blob = await render(bitmap, Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)))
    if (blob.size <= max) return make(blob, `${stemOf(file.name) || '图片'}.jpg`)
    scale *= 0.75
  }
  throw new Error(`「${file.name}」缩小后仍超过 ${Math.round(max / 100000) / 10}MB，没有存入`)
}

/**
 * 稿纸上图片的地址：assets/… → blob URL（asset.get 读回来的，或刚上传的那份原件）。按「稿件 + 路径」缓存，
 * 读不到返回 ''（稿纸上画成「图片找不到」）。clear() 把建过的 URL 全部回收。
 */
export class AssetUrls {
  constructor({ load, urls = globalThis.URL, toBlob }) {
    this.load = load
    this.urls = urls
    this.toBlob = toBlob
    this.map = new Map()
  }

  key(docId, path) { return `${docId}\n${path}` }

  /** 刚存进去的图片：直接用手里的这份，不再读一遍。 */
  put(docId, path, blob) {
    const url = this.urls.createObjectURL(blob)
    const old = this.map.get(this.key(docId, path))
    this.map.set(this.key(docId, path), Promise.resolve(url))
    old?.then(u => { if (u && u !== url) this.urls.revokeObjectURL(u) })
    return url
  }

  get(docId, path) {
    if (!docId || !isAssetSrc(path)) return Promise.resolve('')
    const k = this.key(docId, path)
    if (!this.map.has(k)) {
      const p = Promise.resolve().then(() => this.load(docId, path)).then(res => this.urls.createObjectURL(this.toBlob(res)))
        // 读不到不缓存：图片可能稍后才放进来（助手先写了引用、用户后补图）
        .catch(() => { if (this.map.get(k) === p) this.map.delete(k); return '' })
      this.map.set(k, p)
    }
    return this.map.get(k)
  }

  clear() {
    for (const p of this.map.values()) p.then(u => { if (u) this.urls.revokeObjectURL(u) })
    this.map.clear()
  }
}
