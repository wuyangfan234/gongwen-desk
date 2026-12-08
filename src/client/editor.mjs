// Paper editor: Milkdown Crepe assembled through CrepeBuilder so that only the
// features the paper needs are bundled (the default Crepe entry statically pulls
// in every CodeMirror language and KaTeX, ~2.7 MB minified).
import { CrepeBuilder } from '@milkdown/crepe/builder'
import { placeholder } from '@milkdown/crepe/feature/placeholder'
import { toolbar } from '@milkdown/crepe/feature/toolbar'
import { listItem } from '@milkdown/crepe/feature/list-item'
import { table } from '@milkdown/crepe/feature/table'
import { linkTooltip } from '@milkdown/crepe/feature/link-tooltip'
import { cursor } from '@milkdown/crepe/feature/cursor'
// Fully bundled Milkdown CSS (see editor.css and scripts/build.mjs). Inlining the theme files
// as plain text would leave their @import lines pointing at the host URL (404).
import editorCss from 'virtual:editor-css'
import { $view } from '@milkdown/kit/utils'
import { editorViewCtx } from '@milkdown/kit/core'
import { imageSchema } from '@milkdown/kit/preset/commonmark'

export { editorCss }

/**
 * 正文里的图片（![说明](assets/文件名)）：Markdown 里存的是相对稿件目录的路径，页面上没有这个地址，
 * 所以用节点视图自己画——地址交给 resolveImage(src) 换成能显示的（blob URL）；换不到就画成「图片找不到」。
 * 只换显示，不动节点属性：存回去的 Markdown 一个字不变。
 */
export function imageView(resolveImage, doc = globalThis.document) {
  return node => {
    const dom = doc.createElement('span')
    dom.className = 'gd-img'
    dom.contentEditable = 'false'
    const img = doc.createElement('img')
    dom.append(img)
    let cur = null
    const paint = n => {
      cur = n
      const src = String(n.attrs.src || '')
      dom.dataset.src = src
      img.alt = n.attrs.alt || ''
      dom.title = n.attrs.alt || src
      dom.classList.remove('missing')
      dom.classList.add('loading')
      Promise.resolve(resolveImage ? resolveImage(src) : '').catch(() => '').then(url => {
        if (cur !== n) return
        dom.classList.remove('loading')
        if (url) { img.src = url; return }
        img.removeAttribute('src')
        dom.classList.add('missing')
        dom.dataset.note = `图片找不到：${src}`
      })
    }
    paint(node)
    return {
      dom,
      update: n => { if (n.type !== node.type) return false; if (n.attrs.src !== cur.attrs.src || n.attrs.alt !== cur.attrs.alt) paint(n); else cur = n; return true },
      ignoreMutation: () => true,
    }
  }
}

/** 在光标所在的那一块后面插一个只含这张图的段落；稿纸没被点过（光标还在开头）就放到文末。 */
export function insertImageAt(view, { src, alt = '' }, touched) {
  const { state } = view
  const para = state.schema.nodes.paragraph.create(null, state.schema.nodes.image.create({ src, alt, title: '' }))
  const $from = state.selection.$from
  const pos = touched && $from.depth > 0 ? $from.after(1) : state.doc.content.size
  view.dispatch(state.tr.insert(pos, para).scrollIntoView())
}

export async function createPaper(host, { markdown, readonly, onChange, resolveImage }) {
  const crepe = new CrepeBuilder({ root: host, defaultValue: markdown })
    .addFeature(placeholder, { text: '正文为空。可在右侧对话里让助手起草，或直接在此输入。', mode: 'doc' })
    .addFeature(toolbar)
    .addFeature(listItem)
    .addFeature(table)
    .addFeature(linkTooltip)
    .addFeature(cursor)
  crepe.editor.use($view(imageSchema.node, () => imageView(resolveImage, host.ownerDocument)))
  await crepe.create()
  let touched = false
  host.addEventListener('focusin', () => { touched = true })
  crepe.setReadonly(Boolean(readonly))
  const baseline = crepe.getMarkdown()
  crepe.on(listener => listener.markdownUpdated((_ctx, md) => onChange?.(md !== baseline, md)))
  return {
    getMarkdown: () => crepe.getMarkdown(),
    baseline,
    setReadonly: value => crepe.setReadonly(Boolean(value)),
    insertImage: (src, alt) => crepe.editor.action(ctx => insertImageAt(ctx.get(editorViewCtx), { src, alt }, touched)),
    destroy: () => crepe.destroy(),
  }
}
