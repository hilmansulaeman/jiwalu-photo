import { describe, expect, it } from 'vitest';
import { applyBoothPhotoMatrices, getBoothPhotoFilterStyle, getBoothPhotoMatrices } from '../src/utils/boothPhotoFilters.js';

const pixel = (effect, rgba) => {
  const values = new Uint8ClampedArray(rgba);
  const matrices = getBoothPhotoMatrices(effect);
  if (matrices) applyBoothPhotoMatrices(values, matrices);
  return [...values];
};

describe('portable booth photo palette', () => {
  it('leaves Original untouched and produces spec luma only for B&W', () => {
    expect(getBoothPhotoFilterStyle('ORIGINAL')).toBe('none');
    expect(pixel('ORIGINAL',[201,38,67,224])).toEqual([201,38,67,224]);
    expect(pixel('B&W',[201,38,67,224])).toEqual([75,75,75,224]);
  });
  it('keeps the exact booth menu effect recipes shared with the thumbnail', () => {
    expect(getBoothPhotoFilterStyle('B&W')).toBe('grayscale(1)');
    expect(getBoothPhotoFilterStyle('WARM')).toBe('sepia(0.4) saturate(1.4) hue-rotate(-15deg)');
    expect(getBoothPhotoFilterStyle('VINTAGE')).toBe('sepia(0.6) contrast(1.2) brightness(0.9)');
    expect(getBoothPhotoFilterStyle('COOL')).toBe('saturate(1.2) hue-rotate(15deg) contrast(1.1)');
    const source=[147,111,75,196];
    const variants=['ORIGINAL','WARM','VINTAGE','COOL','B&W'].map(id=>pixel(id,source));
    expect(new Set(variants.map(result=>result.join(','))).size).toBe(5);
    expect(variants.every(result=>result[3]===196)).toBe(true);
  });
  it('does not paint any pixels into transparent cutouts or use inherited property names', () => {
    expect(pixel('WARM',[200,37,84,0])).toEqual([200,37,84,0]);
    expect(getBoothPhotoMatrices('__proto__')).toBeNull();
    expect(getBoothPhotoFilterStyle('constructor')).toBe('none');
  });
});
