// ==UserScript==
// @name         tldraw 像素橡皮擦
// @namespace    local.tldraw.pixel-eraser
// @description  在原橡皮擦右侧增加可调大小的局部擦除工具
// @version      1.0.0
// @match        https://www.tldraw.com/*
// @match        https://tldraw.com/*
// @run-at       document-idle
// @grant        none
// @sandbox      raw
// @inject-into  page
// @noframes
// ==/UserScript==

// tldraw.com / Edge. Native vector strokes, no raster cover or new shape type.
(() => {
  'use strict'
  const TOOL = 'pixel-eraser'
  const EPS = 1e-8
  const same = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < EPS
  const mix = (a, b, t) => ({
    x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t, edge: b.edge
  })

  // Older Android WebViews may lack the native half-precision and base64 methods.
  function readHalf(view, pos) {
    if (view.getFloat16) return view.getFloat16(pos, true)
    const bits = view.getUint16(pos, true)
    const exp = (bits >> 10) & 31, m = bits & 1023
    if (exp === 31) return NaN
    return (bits & 32768 ? -1 : 1) * (exp ? (1024 + m) * 2 ** (exp - 25) : m * 2 ** -24)
  }
  function writeHalf(view, pos, value) {
    if (view.setFloat16) return view.setFloat16(pos, value, true)
    const x = Math.abs(value)
    const exp = Math.max(-14, Math.floor(Math.log2(x)))
    const bits = (exp + 14) * 1024 + Math.round(x / 2 ** (exp - 10))
    view.setUint16(pos, (value < 0 ? 32768 : 0) | bits, true)
  }
  function to64(data) {
    if (data.toBase64) return data.toBase64()
    let text = ''
    for (let i = 0; i < data.length; i += 4096) text += String.fromCharCode(...data.subarray(i,i+4096))
    return btoa(text)
  }

  // tldraw b64Vecs format: absolute float32 XY[Z], then float16 deltas.
  function unpack(seg) {
    const dim = seg.dim ?? 3
    const buf = Uint8Array.fromBase64 ? Uint8Array.fromBase64(seg.path) : Uint8Array.from(atob(seg.path), c => c.charCodeAt(0))
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    if (![2, 3].includes(dim) || buf.length < dim * 4 || buf.length % (dim * 2)) throw Error('笔画格式不兼容')
    const coords = [0, 0, 0.5], points = []
    for (let offset = 0; offset < buf.length;) {
      const first = offset === 0
      for (let j = 0; j < dim; j++) {
        coords[j] = first ? view.getFloat32(offset, true) : coords[j] + readHalf(view, offset)
        offset += first ? 4 : 2
        if (!Number.isFinite(coords[j])) throw Error('笔画坐标无效')
      }
      points.push({x: coords[0], y: coords[1], z: coords[2], edge: seg.type})
    }
    return points
  }

  function pack(points, dim, type) {
    const data = new Uint8Array((points.length + 1) * 2 * dim)
    const view = new DataView(data.buffer)
    let i = 0
    const prev = [0, 0, 0]
    for (const p of points) {
      const coord = [p.x, p.y, p.z]
      const first = i === 0
      for (let j = 0; j < dim; j++) {
        const value = coord[j] - prev[j]
        if (!Number.isFinite(value) || (!first && Math.abs(value) > 65504)) throw Error('线段过长，请先缩小笔画')
        if (first) view.setFloat32(i, value, true)
        else writeHalf(view, i, value)
        prev[j] += first ? view.getFloat32(i, true) : readHalf(view, i)
        i += first ? 4 : 2
      }
    }
    return {type, dim, path: to64(data)}
  }

  // Portion of A+t(B-A), t in [0,1], swept by a disk moving from U to V.
  // A capsule is convex. Its end disks and finite strip give a single interval.
  function cutInterval(a, b, u, v, r) {
    if (Math.max(a.x, b.x) < Math.min(u.x, v.x) - r ||
        Math.min(a.x, b.x) > Math.max(u.x, v.x) + r ||
        Math.max(a.y, b.y) < Math.min(u.y, v.y) - r ||
        Math.min(a.y, b.y) > Math.max(u.y, v.y) + r) return null
    const dx = b.x - a.x, dy = b.y - a.y
    const ex = v.x - u.x, ey = v.y - u.y
    const d2 = dx * dx + dy * dy, e2 = ex * ex + ey * ey
    if (d2 < EPS * EPS) {
      const t = e2 ? Math.max(0, Math.min(1, ((a.x - u.x) * ex + (a.y - u.y) * ey) / e2)) : 0
      return Math.hypot(a.x - u.x - t * ex, a.y - u.y - t * ey) < r ? [0, 1] : null
    }
    let lo = 1, hi = 0
    function disk(p) {
      const x = p.x - a.x, y = p.y - a.y
      const h = r * r * d2 - (x * dy - y * dx) ** 2
      if (h <= 0) return
      const dot = x * dx + y * dy, delta = Math.sqrt(h)
      lo = Math.min(lo, (dot - delta) / d2)
      hi = Math.max(hi, (dot + delta) / d2)
    }
    disk(u)
    if (e2 > EPS * EPS) {
      disk(v)
      const x = a.x - u.x, y = a.y - u.y, m = r * Math.sqrt(e2)
      let l = 0, h = 1
      function slab(start, diff, min, max) {
        if (Math.abs(diff) < 1e-14) return start > min && start < max
        const p = (min - start) / diff, q = (max - start) / diff
        l = Math.max(l, Math.min(p, q))
        h = Math.min(h, Math.max(p, q))
        return h > l
      }
      if (slab(x * ex + y * ey, dx * ex + dy * ey, 0, e2) &&
          slab(x * ey - y * ex, dx * ey - dy * ex, -m, m)) {
        lo = Math.min(lo, l)
        hi = Math.max(hi, h)
      }
    }
    lo = Math.max(0, lo)
    hi = Math.min(1, hi)
    return hi > lo + EPS ? [lo, hi] : null
  }

  // A frame only exposes the part of the stroke inside its clipping polygon.
  function clipToFrame(a, b, range, polygon) {
    let [lo, hi] = range
    if (polygon.length < 3) return null
    let orient = 0
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i], q = polygon[(i + 1) % polygon.length]
      orient += p.x * q.y - p.y * q.x
    }
    const side = Math.sign(orient)
    if (!side) return null
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i], q = polygon[(i + 1) % polygon.length]
      const distance = t => side * ((q.x - p.x) * (t.y - p.y) - (q.y - p.y) * (t.x - p.x))
      const x = distance(a), y = distance(b)
      if (x < 0 && y < 0) return null
      if (x < 0) lo = Math.max(lo, x / (x - y))
      if (y < 0) hi = Math.min(hi, x / (x - y))
    }
    return hi > lo + EPS ? [lo, hi] : null
  }

  function split(points, u, v, r, closed, mask) {
    if (!points.length) return null
    const result = []
    let run = [], touched = false
    const push = p => { if (!run.length || !same(run.at(-1), p)) run.push(p) }
    const finish = () => { if (run.length > 1) result.push(run); run = [] }
    const loop = closed && points.length > 2
    const count = Math.max(1, points.length - 1 + (loop && !same(points[0], points.at(-1)) ? 1 : 0))
    for (let i = 0; i < count; i++) {
      const a = points[i], b = points[(i + 1) % points.length]
      let range = cutInterval(a, b, u, v, r)
      if (range && mask) range = clipToFrame(a, b, range, mask)
      if (!range) { push(a); push(b); continue }
      touched = true
      if (range[0] > EPS) { push(a); push(mix(a, b, range[0])) }
      finish()
      if (range[1] < 1 - EPS) { push(mix(a, b, range[1])); push(b) }
    }
    if (!touched) return null
    finish()
    if (loop && result.length > 1 && same(result[0][0], result.at(-1).at(-1))) {
      result[0] = result.pop().concat(result[0].slice(1))
    }
    return result
  }
  // EDITOR
  function strokePoints(editor, shape) {
    const p = shape.props
    if (shape.type === 'line') {
      const points = p.spline === 'line'
        ? Object.values(p.points).sort((a,b) => a.index < b.index ? -1 : 1)
        : editor.getShapeGeometry(shape).vertices
      return points.map(q => ({x: q.x, y: q.y, z: .5, edge: 'straight'}))
    }
    const points = []
    for (const seg of p.segments) {
      for (const q of unpack(seg)) {
        q.x *= p.scaleX
        q.y *= p.scaleY
        if (!points.length || !same(q, points.at(-1))) points.push(q)
      }
    }
    return points
  }

  function encodePiece(shape, points) {
    const p = shape.props, start = points[0]
    const cos = Math.cos(shape.rotation), sin = Math.sin(shape.rotation)
    const piece = {
      x: shape.x + start.x * cos - start.y * sin,
      y: shape.y + start.x * sin + start.y * cos,
      props: {...p}
    }
    if (shape.type === 'line') {
      // Keep the fragment editable as a native polyline.
      piece.props.spline = 'line'
      piece.props.points = Object.fromEntries(points.map((q, i) => {
        const id = 'a1' + i.toString(36).padStart(5, '0') + 'V'
        return [id, {id, index: id, x: q.x - start.x, y: q.y - start.y}]
      }))
      return piece
    }
    if (shape.type === 'draw') piece.props.isClosed = false
    const dim = p.segments.some(s => s.dim !== 2) ? 3 : 2
    const pts = points.map(q => ({
      x: (q.x - start.x) / p.scaleX, y: (q.y - start.y) / p.scaleY, z: q.z, edge: q.edge
    }))
    const segments = []
    for (let i = 1; i < pts.length;) {
      const k = i - 1, edge = pts[i++].edge
      if (edge === 'free') while (i < pts.length && pts[i].edge === edge) i++
      segments.push(pack(pts.slice(k, i), dim, edge))
    }
    piece.props.segments = segments
    return piece
  }

  // Fractional layer indices: put the new pieces immediately above the original.
  function layerKey(lower, upper, suffix) {
    const gap = upper?.startsWith(lower) ? upper.slice(lower.length).match(/^0*/)[0] + '0' : ''
    return lower + gap + suffix + 'V'
  }

  function cutShapes(editor, a, b, radius, gesture) {
    if (editor.getIsReadonly() || gesture.page !== editor.getCurrentPageId()) return
    const Box = editor.getViewportPageBounds().constructor
    const box = Box.FromPoints([a, b]).expandBy(radius + 32 / editor.getZoomLevel())
    const create = [], update = [], remove = []
    for (const shape of editor.getSortedShapesInBounds(box, {renderingOnly:true})) {
      const p = shape.props
      if (!['draw', 'highlight', 'line'].includes(shape.type) ||
          (shape.type !== 'line' && (!p.isComplete || !p.scaleX || !p.scaleY)) ||
          (p.isClosed && p.fill !== 'none') || p.dash === 'none' ||
          shape.opacity === 0 || editor.isShapeOrAncestorLocked(shape) || editor.isShapeHidden(shape)) continue
      const local = q => editor.getPointInShapeSpace(shape, q)
      const mask = editor.getShapeMask(shape)?.map(local)
      const util = editor.getShapeUtil(shape)
      const {strokeWidth} = util.options.getDefaultDisplayValues(
        editor, shape, editor.getCurrentTheme(), editor.getColorMode()
      )
      // A vector stroke has round caps. Compensate so the visible gap matches the cursor.
      const cap = (strokeWidth + (shape.type === 'draw' ? 1 : 0)) * p.scale / 2
      const pts = strokePoints(editor, shape)
      const closed = p.isClosed && pts.length > 2 && same(pts[0], pts.at(-1))
      const parts = split(pts, local(a), local(b), radius + cap, closed, mask)
      if (parts === null) continue
      if (parts.length === 0) { remove.push(shape.id); continue }
      const [first, ...more] = parts.map(part => encodePiece(shape, part))
      update.push({id: shape.id, type: shape.type, ...first})
      if (!more.length) continue
      const ids = editor.getSortedChildIdsForParent(shape.parentId)
      const next = ids[ids.indexOf(shape.id) + 1]
      const upper = next && editor.getShape(next)?.index
      for (const part of more) {
        const key = crypto.randomUUID()
        create.push({...shape, ...part, id: 'shape:' + key, index: layerKey(shape.index, upper, key.slice(0, 7))})
      }
    }
    if (!update.length && !create.length && !remove.length) return
    if (editor.getCurrentPageShapeIds().size + create.length > editor.options.maxShapesPerPage) {
      throw Error('页面的图形数量已达上限')
    }
    if (!gesture.mark) gesture.mark = editor.markHistoryStoppingPoint(TOOL)
    editor.run(() => {
      if (create.length) {
        editor.createShapes(create)
        if (create.some(item => !editor.getShape(item.id))) throw Error('未能保留两侧笔画')
      }
      if (update.length) editor.updateShapes(update)
      if (remove.length) editor.deleteShapes(remove)
    })
  }
  // UI
  const TITLE = '像素橡皮擦'
  const css = [
    '.px-fit > button[data-toolbar-visible="true"]{width:var(--px-slot)!important;min-width:var(--px-slot)!important;padding-inline:0!important}',
    '.px-overflow{overflow-x:auto!important;scrollbar-width:none;overscroll-behavior:contain;touch-action:pan-x!important}',
    '.px-trigger{touch-action:manipulation}',
    '.px-trigger svg{z-index:1;pointer-events:none;flex-shrink:0}',
    '.px-trigger[aria-pressed="true"]{color:var(--tl-color-selected-contrast)!important}',
    '.px-trigger[aria-pressed="true"]::before{background:var(--tl-color-selected)!important}',
    '.px-options{position:absolute;display:flex;align-items:center;justify-content:center;gap:10px;height:42px;box-sizing:border-box;max-width:calc(100% - 16px);padding:0 13px;border-radius:var(--tl-radius-3);font:500 13px system-ui,sans-serif;color:var(--tl-color-text-0);background:var(--tl-color-panel);box-shadow:var(--tl-shadow-2);z-index:390;user-select:none;pointer-events:auto;white-space:nowrap}',
    '.px-options input{margin:0;flex:1 1 95px;min-width:60px;width:100px;height:36px;cursor:pointer;accent-color:var(--tl-color-selected);touch-action:none}',
    '.px-options output{min-width:37px;text-align:right;font-variant-numeric:tabular-nums}',
    '.px-options[hidden],.px-ring[hidden]{display:none!important}',
    '.px-ring{position:absolute;left:0;top:0;z-index:360;border:1.3px solid #18212f;box-sizing:border-box;pointer-events:none;border-radius:50%;background:#ffffff26;box-shadow:0 0 0 1px #fffe,inset 0 0 0 1px #fffe;will-change:transform}',
    '.px-ring::after{content:"";position:absolute;top:50%;left:50%;width:2px;height:2px;transform:translate(-50%,-50%);border-radius:50%;background:#18212f}',
    '.px-hover .tl-canvas,.px-hover .tl-canvas *{cursor:none!important}'
  ].join('\n')

  function mount(editor) {
    const root = editor.getContainer()
    const abort = new AbortController()
    const listen = (target, name, fn, capture = false) =>
      target.addEventListener(name, fn, {capture, signal:abort.signal})
    const el = (tag, cls, text) => {
      const item = document.createElement(tag)
      if (cls) item.className = cls
      if (text) item.textContent = text
      return item
    }
    const btn = el('button', 'tlui-button tlui-button__tool px-trigger')
    btn.type = 'button'
    btn.title = TITLE + '  Shift+E'
    btn.setAttribute('aria-label', btn.title)
    btn.setAttribute('aria-pressed','false')
    // Exclude this additional slot from tldraw's fixed list of numbered / overflow tools.
    btn.setAttribute('data-radix-popper-content-wrapper','')
    btn.setAttribute('data-toolbar-visible','true')
    btn.setAttribute('data-testid', 'tools.' + TOOL)
    btn.setAttribute('data-value', TOOL)
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox','0 0 24 24')
    svg.setAttribute('width','21')
    svg.setAttribute('height','21')
    svg.setAttribute('aria-hidden','true')
    const outline = document.createElementNS(svg.namespaceURI,'path')
    outline.setAttribute('d','M5.9 18.7 2.8 15.6Q1.6 14.4 2.8 13.2L12.7 3.3Q13.9 2.1 15.1 3.3L19.6 7.8Q20.8 9 19.6 10.2L11.1 18.7Z M7.4 8.6 14.3 15.5')
    outline.setAttribute('fill','none')
    outline.setAttribute('stroke','currentColor')
    outline.setAttribute('stroke-width','1.5')
    outline.setAttribute('stroke-linejoin','round')
    const dots = document.createElementNS(svg.namespaceURI,'path')
    dots.setAttribute('fill','currentColor')
    dots.setAttribute('d','M15 18h2.5v2.5H15z M18.5 14.5H21V17h-2.5z M20 19h2v2h-2z')
    svg.append(outline,dots)
    btn.append(svg)
    const style = el('style', '', css), ring = el('div', 'px-ring')
    const panel = el('label', 'px-options')
    const name = el('span', '', TITLE), slider = el('input'), size = el('output')
    slider.type = 'range'
    slider.min = '2'
    slider.max = '72'
    slider.step = '1'
    slider.value = '20'
    slider.setAttribute('aria-label','擦头直径')
    panel.append(name, slider, size)
    panel.hidden = ring.hidden = true
    root.append(style, panel, ring)
    let active = false, lastTool = 'select', drag = null, row, fittedWidth = ''
    const diameter = () => Number(slider.value)
    function changeSize() {
      size.value = slider.value + ' px'
      ring.style.width = ring.style.height = slider.value + 'px'
      slider.setAttribute('aria-valuetext', slider.value + ' 像素')
    }
    changeSize()
    function hideRing() {
      root.classList.remove('px-hover')
      ring.hidden = true
    }
    function showRing() {
      if (!active) return
      const p = editor.inputs.getCurrentScreenPoint()
      const r = (drag?.diameter ?? diameter()) / 2
      ring.style.transform = 'translate(' + (p.x-r) + 'px,' + (p.y-r) + 'px)'
      ring.hidden = false
      root.classList.add('px-hover')
    }
    function fit() {
      const original = root.querySelector('.tlui-main-toolbar__tools [data-testid="tools.eraser"]')
      if (!original || !original.parentElement || editor.getIsReadonly()) {
        btn.remove()
        panel.hidden = true
        return
      }
      if (original.nextElementSibling !== btn) original.after(btn)
      row = original.parentElement
      const bar = row.closest('.tlui-main-toolbar__inner')
      const outer = bar?.parentElement
      if (!outer) return
      const native = bar.querySelector('.tlui-main-toolbar__tools__mobile') ? 43 : 48
      const n = row.querySelectorAll('button[data-toolbar-visible="true"]').length
      const available = outer.clientWidth - 14
      const other = Math.round(bar.getBoundingClientRect().width - row.getBoundingClientRect().width) + 4
      const slot = Math.max(38, Math.min(native, Math.floor((available - other) / n + 4)))
      fittedWidth = slot + 'px'
      row.classList.add('px-fit')
      if (row.style.getPropertyValue('--px-slot') !== fittedWidth) row.style.setProperty('--px-slot',fittedWidth)
      const scroll = (slot - 4) * n + other > available
      row.classList.toggle('px-overflow',scroll)
      row.style.maxWidth = scroll ? Math.max(120, available - other + 4) + 'px' : ''
      panel.hidden = !active
      if (!active) return
      const mobile = root.clientWidth < 680
      const box = root.getBoundingClientRect(), bounds = row.getBoundingClientRect()
      const targetX = mobile ? root.clientWidth / 2 : bounds.right - box.left - 72
      panel.style.left = Math.max(8, Math.min(root.clientWidth - panel.offsetWidth - 8, targetX - panel.offsetWidth/2)) + 'px'
      panel.style.bottom = (box.bottom - bounds.top + (mobile ? 49 : 8)) + 'px'
    }
    function setActive(on) {
      active = on
      btn.setAttribute('aria-pressed',String(on))
      if (!on) hideRing()
      fit()
    }
    function finish(cancel = false) {
      const g = drag
      drag = null
      if (g?.mark) {
        if (cancel) editor.bailToMark(g.mark)
        else editor.squashToMark(g.mark)
      }
      hideRing()
    }
    function advance() {
      if (!drag) return
      const {x,y} = editor.inputs.getCurrentPagePoint(), p = {x,y}
      if (drag.prev && same(drag.prev,p)) return
      try {
        cutShapes(editor, drag.prev || p, p, drag.diameter / (2 * editor.getZoomLevel()), drag)
        drag.prev = p
      } catch (err) {
        finish(true)
        console.error('[tldraw pixel eraser]', err)
        name.textContent = '未擦除，请重试'
        setTimeout(() => { name.textContent = TITLE }, 2200)
      }
    }
    const StateNode = Object.getPrototypeOf(editor.root.constructor)
    class PixelEraser extends StateNode {
      static id = TOOL
      static isLockable = false
      onEnter() {
        editor.selectNone()
        editor.setCursor({type:'cross',rotation:0})
        setActive(true)
      }
      onExit() { finish(); setActive(false) }
      onPointerDown(info) {
        if (editor.getIsReadonly() || drag || info.button !== 0) return
        drag = {page:editor.getCurrentPageId(), diameter:diameter()}
        showRing()
        advance()
      }
      onPointerMove() { showRing(); advance() }
      onPointerUp() { advance(); finish(); if (!editor.getInstanceState().isCoarsePointer) showRing() }
      onComplete() { finish() }
      onInterrupt() { finish(true) }
      onCancel() {
        if (drag) finish(true)
        else editor.setCurrentTool(lastTool)
      }
    }
    editor.root.addChild(PixelEraser)
    function toggle() {
      if (editor.getIsReadonly()) return
      if (active) editor.setCurrentTool(lastTool)
      else {
        const id = editor.getCurrentToolId()
        lastTool = ['draw','line','highlight','hand','select','eraser'].includes(id) ? id : 'select'
        editor.complete()
        editor.setCurrentTool(TOOL)
      }
      editor.focus()
    }
    let pressed
    listen(btn,'pointerdown',e=>{
      if (!e.isPrimary || e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      pressed = e.pointerId
    })
    listen(btn,'pointercancel',()=>{pressed = undefined})
    listen(btn,'pointerup',e=>{
      if (e.pointerId !== pressed) return
      pressed = undefined
      e.stopPropagation()
      const b = btn.getBoundingClientRect()
      if (e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom) toggle()
    })
    listen(btn,'click',e=>{
      e.preventDefault()
      e.stopPropagation()
      if (e.detail === 0) toggle()
    })
    listen(slider,'input',changeSize)
    listen(slider,'change',()=>editor.focus())
    for (const event of ['pointerdown','pointermove','pointerup','click','dblclick','wheel']) {
      listen(panel,event,e=>e.stopPropagation())
    }
    listen(window,'keydown',e=>{
      if (e.repeat || e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey ||
          e.code !== 'KeyE' || !e.shiftKey || editor.getEditingShapeId() ||
          e.target?.closest?.('input,textarea,[contenteditable="true"],[role="textbox"]')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      toggle()
    },true)
    listen(root,'pointerover',e=>{if (!e.target.closest('.tl-canvas') && !drag) hideRing()})
    listen(root,'pointerleave',hideRing)
    listen(window,'blur',()=>finish())
    listen(window,'resize',fit)
    const resize = new ResizeObserver(fit)
    resize.observe(root)
    fit()
    return {
      check() { fit() },
      dispose() {
        abort.abort()
        resize.disconnect()
        btn.remove()
        panel.remove()
        ring.remove()
        style.remove()
        row?.classList.remove('px-fit','px-overflow')
        row?.style.removeProperty('--px-slot')
        if (row) row.style.maxWidth = ''
      }
    }
  }

  // The website replaces its editor when switching boards.
  if (window.top !== window || !['www.tldraw.com','tldraw.com'].includes(location.hostname)) return
  const key = Symbol.for('tldraw.pixel-eraser.v1')
  if (window[key]) { window[key](); return }
  let current, ui
  function refresh() {
    const editor = window.editor
    if (current && (editor !== current || current.isDisposed || !current.getContainer().isConnected)) {
      ui?.dispose()
      ui = current = undefined
    }
    if (!editor?.root?.addChild || editor.isDisposed || !editor.getContainer().isConnected) return
    if (editor !== current && !editor.root.children[TOOL] && !editor.getIsReadonly()) {
      current = editor
      ui = mount(editor)
    } else ui?.check()
  }
  window[key] = refresh
  refresh()
  setInterval(refresh, 800)
})()

