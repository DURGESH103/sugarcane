// Renders the PNG app icons in public/ from the brand mark in public/favicon.svg.
// Run after changing the logo:  node scripts/generate-icons.mjs
// (Uses the Chromium that Playwright installs: npx playwright install chromium)
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from '@playwright/test'

const publicDir = path.resolve(import.meta.dirname, '..', 'public')
const svg = readFileSync(path.join(publicDir, 'favicon.svg'), 'utf-8')
// Full-bleed square: platforms apply their own corner mask.
const square = svg.replace(/<rect([^>]*?)rx="[^"]*"/, '<rect$1')
const BRAND = '#17563a'

const icons = [
  { file: 'icon-192.png', size: 192, art: square, inset: 0 },
  { file: 'icon-512.png', size: 512, art: square, inset: 0 },
  // Maskable: the mark sits inside the 80% safe zone on a solid background.
  { file: 'icon-maskable-512.png', size: 512, art: square, inset: 0.12 },
]

const browser = await chromium.launch()
try {
  for (const { file, size, art, inset } of icons) {
    const page = await browser.newPage({ viewport: { width: size, height: size } })
    const pad = Math.round(size * inset)
    await page.setContent(
      `<html><body style="margin:0;background:${BRAND}">
        <div style="width:${size}px;height:${size}px;box-sizing:border-box;padding:${pad}px">${art.replace(
          '<svg ',
          '<svg width="100%" height="100%" ',
        )}</div></body></html>`,
    )
    await page.screenshot({ path: path.join(publicDir, file), omitBackground: false })
    await page.close()
    console.log(`wrote public/${file}`)
  }
} finally {
  await browser.close()
}
