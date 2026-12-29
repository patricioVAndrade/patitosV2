import { describe, expect, it } from "vitest";
import { formasDelCodigo } from "@/lib/codigos";

describe("formasDelCodigo", () => {
  it("un UPC de 12 números y el mismo con 0 adelante son el mismo código", () => {
    expect(formasDelCodigo("036000291452")).toEqual(["036000291452", "0036000291452"]);
    expect(formasDelCodigo("0036000291452")).toEqual(["0036000291452", "036000291452"]);
  });
  it("los demás tienen una sola forma", () => {
    for (const c of ["4006381333931", "SBG266465", "12345", "036000291453"]) expect(formasDelCodigo(c)).toEqual([c]);
  });
});
