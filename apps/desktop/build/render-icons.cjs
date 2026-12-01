// Renders build/icon.svg into build/icon.png (512) and build/icon.ico (16-256) with
// Electron's own Chromium, so no image library is needed (decision 0028, task T115).
// Each size is rendered from the vector at that size, which keeps small sizes crisp.
//
// Run from apps/desktop:  corepack pnpm exec electron build/render-icons.cjs

const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const BUILD = __dirname
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]

/** One offscreen page with every size side by side; each is cut out of one capture. Very
 *  small windows fail to load in Electron, hence one big page instead of a window per size. */
async function renderAll(svg, sizes) {
  const width = sizes.reduce((sum, size) => sum + size, 0)
  const height = Math.max(...sizes)
  const win = new BrowserWindow({
    width,
    height,
    show: false,
    frame: false,
    transparent: true,
    useContentSize: true,
    webPreferences: { offscreen: true, zoomFactor: 1 }
  })
  const page = path.join(svg.dir, 'render.html')
  let x = 0
  const placed = sizes.map((size) => {
    const at = { size, x }
    x += size
    return at
  })
  fs.writeFileSync(
    page,
    '<html><body style="margin:0;background:transparent;overflow:hidden;position:relative">' +
      placed
        .map(
          ({ size, x: left }) =>
            `<img src="icon.svg" width="${size}" height="${size}" ` +
            `style="position:absolute;left:${left}px;top:0">`
        )
        .join('') +
      '</body></html>'
  )
  await win.loadFile(page)
  await new Promise((resolve) => setTimeout(resolve, 300))
  const shot = await win.webContents.capturePage({ x: 0, y: 0, width, height })
  win.destroy()
  // The capture is in device pixels; scale its rectangles if the display is not at 100 %.
  const scale = shot.getSize().width / width
  return placed.map(({ size, x: left }) => ({
    size,
    png: shot
      .crop({
        x: Math.round(left * scale),
        y: 0,
        width: Math.round(size * scale),
        height: Math.round(size * scale)
      })
      .resize({ width: size, height: size, quality: 'best' })
      .toPNG()
  }))
}

/** An .ico of PNG entries (Windows Vista and later read PNG inside ICO). */
function ico(entries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)
  const directory = Buffer.alloc(16 * entries.length)
  let offset = 6 + directory.length
  entries.forEach(({ size, png }, index) => {
    const at = index * 16
    directory.writeUInt8(size >= 256 ? 0 : size, at)
    directory.writeUInt8(size >= 256 ? 0 : size, at + 1)
    directory.writeUInt8(0, at + 2)
    directory.writeUInt8(0, at + 3)
    directory.writeUInt16LE(1, at + 4)
    directory.writeUInt16LE(32, at + 6)
    directory.writeUInt32LE(png.length, at + 8)
    directory.writeUInt32LE(offset, at + 12)
    offset += png.length
  })
  return Buffer.concat([header, directory, ...entries.map((entry) => entry.png)])
}

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  // The pages live in a temporary folder next to a copy of the SVG, and go with it.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aecpilot-icon-'))
  try {
    fs.copyFileSync(path.join(BUILD, 'icon.svg'), path.join(dir, 'icon.svg'))
    const svg = { dir }
    const rendered = await renderAll(svg, [...ICO_SIZES, 512])
    const big = rendered.pop()
    fs.writeFileSync(path.join(BUILD, 'icon.ico'), ico(rendered))
    fs.writeFileSync(path.join(BUILD, 'icon.png'), big.png)
    console.log(`icon.ico (${ICO_SIZES.join(', ')}) and icon.png (512) written to ${BUILD}`)
  } catch (error) {
    console.error(error)
    process.exitCode = 1
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
    app.quit()
  }
})
