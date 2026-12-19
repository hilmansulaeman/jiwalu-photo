// The five kiosk effects share a fixed palette between CSS thumbnails and
// the downloadable raster. Canvas2D.filter can exist but do nothing in some
// browsers, so the raster never relies on its setter or parser.
const recipes = {
  'B&W': [['grayscale', 1]],
  WARM: [['sepia', .4], ['saturate', 1.4], ['hue-rotate', -15]],
  VINTAGE: [['sepia', .6], ['contrast', 1.2], ['brightness', .9]],
  COOL: [['saturate', 1.2], ['hue-rotate', 15], ['contrast', 1.1]],
};

export function getBoothPhotoFilterStyle(effect) {
  return (Object.hasOwn(recipes,effect) ? recipes[effect] : []).map(([name, value]) =>
    name + '(' + value + (name === 'hue-rotate' ? 'deg' : '') + ')').join(' ') || 'none';
}

const diagonal = (n, bias = 0) => [n,0,0,bias, 0,n,0,bias, 0,0,n,bias];
const mixMatrix = (weights, share) => weights.map((coef,i) =>
  coef * share + (i % 4 === 0 ? 1 - share : 0));
const cssRows = (coefficients) => [
  ...coefficients.slice(0,3),0, ...coefficients.slice(3,6),0, ...coefficients.slice(6,9),0,
];
const grayscaleRows = [.2126,.7152,.0722, .2126,.7152,.0722, .2126,.7152,.0722];
const saturationRows = [.213,.715,.072, .213,.715,.072, .213,.715,.072];
const sepiaRows = [.393,.769,.189, .349,.686,.168, .272,.534,.131];

function colorMatrix(name, value) {
  if (name === 'grayscale') return cssRows(mixMatrix(grayscaleRows,value));
  if (name === 'sepia') return cssRows(mixMatrix(sepiaRows,value));
  if (name === 'saturate') return cssRows(mixMatrix(saturationRows,1-value));
  if (name === 'contrast') return diagonal(value, 127.5*(1-value));
  if (name === 'brightness') return diagonal(value);
  const c = Math.cos(value*Math.PI/180), s = Math.sin(value*Math.PI/180);
  return cssRows([
    .213+.787*c-.213*s, .715-.715*c-.715*s, .072-.072*c+.928*s,
    .213-.213*c+.143*s, .715+.285*c+.140*s, .072-.072*c-.283*s,
    .213-.213*c-.787*s, .715-.715*c+.715*s, .072+.928*c+.072*s,
  ]);
}

const boothMatrices = Object.fromEntries(Object.entries(recipes).map(([id, steps]) =>
  [id, steps.map(([name,value]) => colorMatrix(name,value))]));
export const getBoothPhotoMatrices = effect => Object.hasOwn(boothMatrices,effect) ? boothMatrices[effect] : null;

const clampColor = n => Math.max(0, Math.min(255,n));
export function applyBoothPhotoMatrices(data, matrices) {
  // sRGB filter-function math on photo pixels. Keep alpha intact and clamp
  // after each operation just as a CSS photo filter chain does.
  for (const m of matrices) {
    for (let i=0; i<data.length; i+=4) {
      if (!data[i+3]) continue;
      const r=data[i], g=data[i+1], b=data[i+2];
      data[i] = clampColor(r*m[0]+g*m[1]+b*m[2]+m[3]);
      data[i+1] = clampColor(r*m[4]+g*m[5]+b*m[6]+m[7]);
      data[i+2] = clampColor(r*m[8]+g*m[9]+b*m[10]+m[11]);
    }
  }
}
