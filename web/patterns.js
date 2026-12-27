// Edo Kiriko patterns, drawn as repeating line work. Each cut is engraved with one.
const r3 = Math.sqrt(3);

function asanoha(s) {
  const h = s * r3;
  let d = '';
  const triangle = (a, b, c) => {
    const m = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
    d += `M${a}L${b}L${c}Z` + [a, b, c].map((p) => `M${p}L${m}`).join('');
  };
  for (let row = 0; row < 2; row++) {
    const y = (row * h) / 2;
    const shift = row ? s / 2 : 0;
    for (let i = -1; i < 2; i++) {
      const x = i * s + shift;
      triangle([x, y], [x + s, y], [x + s / 2, y + h / 2]);
      triangle([x + s, y], [x + 1.5 * s, y + h / 2], [x + s / 2, y + h / 2]);
    }
  }
  return { w: s, h, d };
}

export const patterns = {
  yarai: { label: 'Yarai, bamboo fence', w: 34, h: 54, d: 'M0 0L34 54M34 0L0 54' },
  nanako: { label: 'Nanako, fish roe', w: 16, h: 16, d: 'M0 0L16 16M16 0L0 16' },
  kagome: { label: 'Kagome, basket weave', w: 44, h: 44 * r3, d: `M0 0H44M0 ${22 * r3}H44M0 ${44 * r3}H44M0 0L44 ${44 * r3}M22 0L-22 ${44 * r3}M66 0L22 ${44 * r3}` },
  shippo: { label: 'Shippo, linked rings', w: 52, h: 52, d: [[0, 0], [52, 0], [0, 52], [52, 52], [26, 26]].map(([x, y]) => `M${x - 26} ${y}a26 26 0 1 0 52 0a26 26 0 1 0 -52 0`).join('') },
  hishi: { label: 'Hishi, diamonds', w: 56, h: 36, d: 'M0 18L28 0L56 18L28 36ZM14 18L28 9L42 18L28 27ZM-14 0L0 -9L14 0L0 9ZM42 0L56 -9L70 0L56 9ZM-14 36L0 27L14 36L0 45ZM42 36L56 27L70 36L56 45Z' },
  asanoha: { label: 'Asanoha, hemp leaf', ...asanoha(56) },
  kiku: { label: 'Kiku, chrysanthemum', w: 48, h: 48, d: 'M0 0L48 48M48 0L0 48M24 0V48M0 24H48M0 0H48M0 0V48M0 24L24 0L48 24L24 48Z' },
};

let count = 0;

/** An SVG that fills its parent with the pattern. Each groove has a lit edge and a shaded one. */
export function engrave(name, scale = 1) {
  const { w, h, d } = patterns[name] || patterns.yarai;
  const id = `p${count++}`;
  const holder = document.createElement('div');
  holder.innerHTML = `<svg class="engraving" aria-hidden="true" width="100%" height="100%"><defs><pattern id="${id}" width="${w}" height="${h}" patternUnits="userSpaceOnUse" patternTransform="scale(${scale})"><path class="shade" d="${d}" transform="translate(.9 .9)"/><path class="light" d="${d}"/></pattern></defs><rect width="100%" height="100%" fill="url(#${id})"/></svg>`;
  return holder.firstChild;
}
