// Lo mínimo de DER (el formato binario de los certificados) para firmar el pedido de acceso a ARCA y
// para armar el pedido de certificado. Usa WebCrypto: anda igual en el navegador, en Node y en Workers.
export type Bytes = Uint8Array<ArrayBuffer>;

export const unir = (...partes: Uint8Array[]): Bytes => {
  const r = new Uint8Array(partes.reduce((s, p) => s + p.length, 0));
  let i = 0;
  for (const p of partes) { r.set(p, i); i += p.length; }
  return r;
};
export const utf8 = (s: string): Bytes => new Uint8Array(new TextEncoder().encode(s));
export function deBase64(s: string): Bytes {
  const b = atob(s.replace(/\s/g, ""));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
export function aBase64(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}

/** Un elemento DER: etiqueta + largo + contenido. */
export function tlv(etiqueta: number, ...contenido: Uint8Array[]): Bytes {
  const c = unir(...contenido);
  const largo: number[] = [];
  if (c.length < 128) largo.push(c.length);
  else {
    for (let n = c.length; n; n = Math.floor(n / 256)) largo.unshift(n % 256);
    largo.unshift(0x80 | largo.length);
  }
  return unir(new Uint8Array([etiqueta, ...largo]), c);
}
export const sec = (...c: Uint8Array[]) => tlv(0x30, ...c);
export const conjunto = (...c: Uint8Array[]) => tlv(0x31, ...c);
export const entero = (n: number) => tlv(0x02, new Uint8Array([n])); // solo 0 a 127
export const octetos = (b: Uint8Array) => tlv(0x04, b);
export const bits = (b: Uint8Array) => tlv(0x03, new Uint8Array([0]), b);
export const NULO = new Uint8Array([0x05, 0x00]);
export function oid(texto: string): Bytes {
  const [a, b, ...resto] = texto.split(".").map(Number) as [number, number, ...number[]];
  const r = [a * 40 + b];
  for (const n of resto) {
    const p = [n % 128];
    for (let x = Math.floor(n / 128); x; x = Math.floor(x / 128)) p.unshift((x % 128) | 0x80);
    r.push(...p);
  }
  return tlv(0x06, new Uint8Array(r));
}

/** Los elementos que hay adentro de otro (`todo`: con etiqueta y largo; `dentro`: solo el contenido). */
export function hijos(b: Uint8Array): { etiqueta: number; todo: Uint8Array; dentro: Uint8Array }[] {
  const r = [];
  for (let i = 0; i < b.length;) {
    const etiqueta = b[i]!;
    let largo = b[i + 1]!, inicio = i + 2;
    if (largo & 0x80) {
      const n = largo & 0x7f;
      largo = 0;
      for (let k = 0; k < n; k++) largo = largo * 256 + b[inicio + k]!;
      inicio += n;
    }
    if (!(inicio + largo <= b.length)) throw new Error("DER cortado");
    r.push({ etiqueta, todo: b.subarray(i, inicio + largo), dentro: b.subarray(inicio, inicio + largo) });
    i = inicio + largo;
  }
  return r;
}

/** De texto PEM a binario. Aguanta que al pegarlo se hayan perdido los saltos de línea. */
export function dePem(pem: string, tipo: string): Bytes | null {
  const m = pem.replace(/\\r|\\n/g, "\n").match(new RegExp(`-----BEGIN ${tipo}-----([\\s\\S]+?)-----END ${tipo}-----`));
  try { return m ? deBase64(m[1]!) : null; } catch { return null; }
}
export const aPem = (b: Uint8Array, tipo: string) => `-----BEGIN ${tipo}-----\n${aBase64(b).match(/.{1,64}/g)!.join("\n")}\n-----END ${tipo}-----\n`;

export const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
export const OID = {
  datos: "1.2.840.113549.1.7.1", firmado: "1.2.840.113549.1.7.2", sha256: "2.16.840.1.101.3.4.2.1",
  rsa: "1.2.840.113549.1.1.1", sha256rsa: "1.2.840.113549.1.1.11",
  tipoContenido: "1.2.840.113549.1.9.3", resumen: "1.2.840.113549.1.9.4", cuando: "1.2.840.113549.1.9.5",
};
