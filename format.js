// Each printable symbol holds six bits. Keep the header readable in URLs.
export const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export const version = "L2";

export function header(mode, size) {
  const major = size.indexOf(Math.max(...size));
  const ratio = (i) =>
    alphabet[Math.max(1, Math.round((63 * size[(major + i) % 3]) / size[major]))];
  return version + alphabet[mode * 3 + major] + ratio(1) + ratio(2);
}

export function parse(hash) {
  if (
    typeof hash !== "string" ||
    hash.length < 5 ||
    hash.length > (hash.startsWith("L2_") ? 256 : 77) ||
    !hash.startsWith(version) ||
    !/^[\w-]+$/.test(hash)
  )
    throw new RangeError("Invalid LodHash");
  const values = Array.from(hash.slice(2), (c) => alphabet.indexOf(c));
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
