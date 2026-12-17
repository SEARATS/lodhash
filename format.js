// Three orthographic masks, stored consecutively in XY, YZ, ZX order.
export function maskSize([x, y, z]) {
  return x * y + y * z + z * x;
}

const prefix = "lh1_";
const maxLength = prefix.length + 4 + (3 * 64 * 64) / 6;

export function stringify(bytes) {
  return (
    prefix +
    btoa(String.fromCharCode(...bytes))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "")
  );
}

export function pack(dims, bits) {
  const literal = new Uint8Array(Math.ceil(bits.length / 8));
  const runs = [];
  for (let i = 0; i < bits.length; i++) {
    literal[i >> 3] |= bits[i] << (i & 7);
    if (i === 0 || bits[i] !== bits[i - 1] || (runs.at(-1) & 127) === 127) {
      runs.push(bits[i] << 7);
    } else {
      runs[runs.length - 1]++;
    }
  }

  const [x, y, z] = dims;
  const bytes = runs.length < literal.length ? [x | 128, y, z, ...runs] : [x, y, z, ...literal];
  return bytes;
}

export function unpack(hash) {
  function invalid() {
    throw new RangeError("Invalid or unsupported LodHash");
  }

  if (
    typeof hash !== "string" ||
    hash.length > maxLength ||
    !hash.startsWith(prefix) ||
    !/^[A-Za-z0-9_-]+$/.test(hash)
  )
    invalid();

  const text = hash.slice(prefix.length).replaceAll("-", "+").replaceAll("_", "/");
  if (text.length < 6 || text.length % 4 === 1) invalid();
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  if (bytes[0] === 0) {
    if (stringify(bytes) !== hash) invalid();
    return { packet: bytes };
  }
  const dims = [bytes[0] & 127, bytes[1], bytes[2]];
  if (dims.some((n) => n < 1 || n > 64)) invalid();

  const bits = new Uint8Array(maskSize(dims));
  const payload = bytes.subarray(3);
  if (bytes[0] & 128) {
    let at = 0;
    for (const byte of payload) {
      const end = at + (byte & 127) + 1;
      if (end > bits.length) invalid();
      bits.fill(byte >> 7, at, end);
      at = end;
    }
    if (at !== bits.length) invalid();
  } else {
    if (payload.length !== Math.ceil(bits.length / 8)) invalid();
    for (let i = 0; i < bits.length; i++) {
      bits[i] = (payload[i >> 3] >> (i & 7)) & 1;
    }
  }

  // Reject alternate encodings, including nonzero padding and split runs.
  if (stringify(pack(dims, bits)) !== hash) invalid();
  return { dims, bits };
}
