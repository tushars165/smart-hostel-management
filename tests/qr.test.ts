import { describe, expect, it } from "vitest";
import { encodeQrMatrix } from "../src/lib/qr";

describe("QR matrix encoder", () => {
  it("encodes resident and outpass tokens into valid square QR matrices", () => {
    const resMatrix = encodeQrMatrix("HHRES-0123456789abcdef0123456789abcdef");
    expect(resMatrix.length).toBeGreaterThanOrEqual(25);
    expect(resMatrix.length).toBe(resMatrix[0].length);

    // Top-left finder pattern outer border is 7x7 dark ring
    for (let i = 0; i < 7; i++) {
      expect(resMatrix[0][i]).toBe(true);
      expect(resMatrix[6][i]).toBe(true);
      expect(resMatrix[i][0]).toBe(true);
      expect(resMatrix[i][6]).toBe(true);
    }

    const opMatrix = encodeQrMatrix("HHOP-abcdef0123456789abcdef0123456789");
    expect(opMatrix.length).toBe(opMatrix[0].length);
  });

  it("throws when payload exceeds max supported byte length", () => {
    expect(() => encodeQrMatrix("x".repeat(120))).toThrow(/too long/i);
  });
});
