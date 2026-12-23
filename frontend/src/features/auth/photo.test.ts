import { describe, expect, it } from 'vitest'
import { checkPhoto, PHOTO_MAX_BYTES } from './photo'

const file = (type: string, size = 10) => new File([new Uint8Array(size)], 'me', { type })

describe('checkPhoto', () => {
  it('accepts JPEG and PNG within the limit', () => {
    expect(checkPhoto(file('image/jpeg'))).toBeNull()
    expect(checkPhoto(file('image/png', PHOTO_MAX_BYTES))).toBeNull()
  })

  it('refuses other types and large files', () => {
    expect(checkPhoto(file('application/pdf'))).toMatch(/JPEG or PNG/)
    expect(checkPhoto(file('image/gif'))).toMatch(/JPEG or PNG/)
    expect(checkPhoto(file('image/png', PHOTO_MAX_BYTES + 1))).toMatch(/larger than 5 MB/)
  })
})
