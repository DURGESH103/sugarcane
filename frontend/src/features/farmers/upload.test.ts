import { describe, expect, it } from 'vitest'
import { UploadError, checkDocument, fitWithin, formatBytes, prepareDocument } from './upload'

const file = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type })

describe('document uploads', () => {
  it('scales the longer side down and keeps the aspect ratio', () => {
    expect(fitWithin(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 })
    expect(fitWithin(1080, 1920, 2000)).toEqual({ width: 1080, height: 1920 })
    expect(fitWithin(3000, 6000, 2000)).toEqual({ width: 1000, height: 2000 })
  })

  it('accepts JPG, PNG and PDF only', () => {
    expect(() => checkDocument(file('id.jpg', 'image/jpeg'))).not.toThrow()
    expect(() => checkDocument(file('id.png', 'image/png'))).not.toThrow()
    expect(() => checkDocument(file('id.pdf', 'application/pdf'))).not.toThrow()
    expect(() => checkDocument(file('id.gif', 'image/gif'))).toThrow(UploadError)
    expect(() => checkDocument(file('id.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'))).toThrow(/JPG or PNG/)
  })

  it('explains that iPhone HEIC photos are not supported', () => {
    expect(() => checkDocument(file('IMG_0001.HEIC', ''))).toThrow(/HEIC/)
  })

  it('rejects PDFs over 5 MB before uploading', () => {
    expect(() => checkDocument(file('big.pdf', 'application/pdf', 5 * 1024 * 1024 + 1))).toThrow(/limit is 5.0 MB/)
  })

  it('passes PDFs through unchanged', async () => {
    const pdf = file('bank.pdf', 'application/pdf')
    expect(await prepareDocument(pdf)).toBe(pdf)
  })

  it('formats sizes for people', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2 KB')
    expect(formatBytes(3.5 * 1024 * 1024)).toBe('3.5 MB')
  })
})
