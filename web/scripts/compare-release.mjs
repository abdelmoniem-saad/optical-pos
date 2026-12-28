import png from 'pngjs'

// The CDN can recompress icons losslessly. Require the exact color and alpha
// of every pixel and leave all code, CSS, HTML and manifests byte-exact.
export function sameFile(name, local, hosted) {
  if (local.equals(hosted)) return true
  if (!/^(?:apple-touch-icon|pwa-192x192|pwa-512x512)\.png$/.test(name)) return false
  if (hosted.length < 33 || hosted.length > 2_000_000 ||
      !hosted.subarray(0, 24).equals(local.subarray(0, 24))) return false
  try {
    const a = png.PNG.sync.read(local)
    const b = png.PNG.sync.read(hosted)
    return a.width === b.width && a.height === b.height && a.data.equals(b.data)
  } catch { return false }
}

// Workbox enumerates static assets in filesystem order. Compare the exact
// entries, including every revision and duplicate, and all surrounding code.
function normalizeWorker(source) {
  return source.replace(/(precacheAndRoute\(\[)([^\]]+)(\])/, (match, start, list, end) => {
    const entries = list.match(/\{url:"[\w./-]+",revision:(?:null|"[a-f0-9]+")\}/g)
    if (!entries || entries.join(',') !== list) return match
    return start + entries.sort().join(',') + end
  })
}

export function sameWorker(local, hosted) {
  return normalizeWorker(local) === normalizeWorker(hosted)
}
