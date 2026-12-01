// Lossless printable-ASCII Base91 codec safe inside JS template literals (excludes `\`, `` ` ``, `$`).
// Encoding overhead: ~23.1% vs ~33.3% for Base64 (16 chars per 13 bits approx), zero control bytes or UTF-8 expansion.

export const BASE91_ALPHABET =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!#%&\'()*+,-./:;<=>?@[]^_{|}~"';

const BASE91_DEC = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE91_ALPHABET.length; i++) {
    BASE91_DEC[BASE91_ALPHABET.charCodeAt(i)] = i;
}

export function encodeBase91(bytes) {
    const src = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let b = 0;
    let n = 0;
    const chunks = [];
    for (let i = 0; i < src.length; i++) {
        b |= src[i] << n;
        n += 8;
        if (n > 13) {
            let v = b & 8191;
            if (v > 88) {
                b >>= 13;
                n -= 13;
            } else {
                v = b & 16383;
                b >>= 14;
                n -= 14;
            }
            chunks.push(BASE91_ALPHABET[v % 91], BASE91_ALPHABET[(v / 91) | 0]);
        }
    }
    if (n > 0) {
        chunks.push(BASE91_ALPHABET[b % 91]);
        if (n > 7 || b > 90) {
            chunks.push(BASE91_ALPHABET[(b / 91) | 0]);
        }
    }
    return chunks.join('');
}

export function decodeBase91(str) {
    if (typeof str !== 'string' || str.length === 0) return new Uint8Array(0);
    const out = [];
    let b = 0;
    let n = 0;
    let v = -1;
    for (let i = 0; i < str.length; i++) {
        const code = str.charCodeAt(i);
        if (code >= 128) continue;
        const c = BASE91_DEC[code];
        if (c === -1) continue;
        if (v < 0) {
            v = c;
        } else {
            v += c * 91;
            b |= v << n;
            n += (v & 8191) > 88 ? 13 : 14;
            do {
                out.push(b & 255);
                b >>= 8;
                n -= 8;
            } while (n > 7);
            v = -1;
        }
    }
    if (v >= 0) {
        out.push((b | (v << n)) & 255);
    }
    return new Uint8Array(out);
}
