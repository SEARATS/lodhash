// Each printable symbol holds six bits. Keep the header readable in URLs.
export const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export const version = "L2";

export function header(mode, size) {
  const major = size.indexOf(Math.max(...size));
  const ratio = (i) =>
    alphabet[Math.max(1, Math.round((63 * size[(major + i) % 3]) / size[major]))];
  return version + alphabet[mode * 3 + major] + ratio(1) + ratio(2);
}

// M through Q carry 2 through 6 bits per bound. "_" is the original fixed layout.
export function isAssembly(hash) {
  return /^L2[M-Q_]/.test(hash);
}

export function precisionOf(bits = 6) {
  if (!Number.isInteger(bits) || bits < 2 || bits > 6)
    throw new RangeError("Expected precision from 2 to 6 bits");
  return bits;
}

export function single(shape, size) {
  if (shape < 14) return header(6 + shape, size);
  const major = size.indexOf(Math.max(...size));
  const ratios = size
    .filter((_, i) => i !== major)
    .map((x) => alphabet[Math.max(1, Math.round((63 * x) / size[major]))]);
  if (shape === 14) return version + "R" + alphabet[major] + ratios.join("");
  const normal = (shape - 15) % 3;
  const minor = 3 - normal - major;
  return (
    version +
    "R" +
    alphabet[3 + 2 * (shape - 15) + Number(major > minor)] +
    alphabet[Math.max(1, Math.round((63 * size[minor]) / size[major]))]
  );
}

function extended(values) {
  const [, code, x, y] = values;
  if (code < 3) {
    if (values.length !== 4 || !x || !y) throw new RangeError("Invalid icosphere");
    const size = [x / 63, y / 63];
    size.splice(code, 0, 1);
    return { shape: 14, size };
  }
  if (code > 20 || values.length !== 3 || !x) throw new RangeError("Invalid planar primitive");
  const shape = 15 + Math.floor((code - 3) / 2);
  const size = (code - 3) % 2 ? [x / 63, 1] : [1, x / 63];
  size.splice((shape - 15) % 3, 0, 0);
  return { shape, size };
}

export function parse(hash) {
  if (
    typeof hash !== "string" ||
    hash.length < 5 ||
    hash.length > (isAssembly(hash) ? 256 : 77) ||
    !hash.startsWith(version) ||
    !/^[\w-]+$/.test(hash)
  )
    throw new RangeError("Invalid LodHash");
  const values = Array.from(hash.slice(2), (c) => alphabet.indexOf(c));
  if (values[0] === 17) return extended(values);
  if (values[0] >= 12 && values[0] <= 16)
    return { parts: values.slice(1), precision: values[0] - 10 };
  if (values[0] === 63) {
    if (values.length < 8) throw new RangeError("Invalid parts");
    return { parts: values.slice(1) };
  }
  if (values[0] >= 60) throw new RangeError("Expected a preview");
  if (!values[1] || !values[2]) throw new RangeError("Invalid proportions");
  const major = values[0] % 3,
    mode = Math.floor(values[0] / 3);
  const size = [1, 1, 1];
  size[(major + 1) % 3] = values[1] / 63;
  size[(major + 2) % 3] = values[2] / 63;
  if (mode >= 6) {
    if (hash.length !== 5) throw new RangeError("Unexpected primitive data");
    return { shape: mode - 6, size };
  }
  if (mode > 3 || hash.length > 70) throw new RangeError("Unknown mode");
  return { a: major, flags: mode, size, section: values[3], weights: values.slice(4) };
}
