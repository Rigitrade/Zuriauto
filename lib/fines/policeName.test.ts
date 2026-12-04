import { describe, expect, it } from "vitest";
import { policeNameFrom } from "./policeName";
import {
  KAPO_ZH_OCR,
  POLICE_TI_MULTA,
  POLICE_VD_RAPPEL,
  PARKPRO_PRIVATE,
  STADTPOLIZEI_KLOTEN_BUSSENZETTEL,
  STADTPOLIZEI_ZH_FAINT_SLIP,
} from "./__fixtures__/texts";

describe("policeNameFrom", () => {
  it("names the Stadtpolizei Kloten, not the Stadtkasse the QR names", () => {
    expect(policeNameFrom(STADTPOLIZEI_KLOTEN_BUSSENZETTEL)).toBe("Stadtpolizei Kloten");
  });

  it("joins a header split over two lines", () => {
    expect(policeNameFrom(KAPO_ZH_OCR)).toBe("Kantonspolizei Zürich");
  });

  it("skips the department under the name on a faint slip", () => {
    expect(policeNameFrom(STADTPOLIZEI_ZH_FAINT_SLIP)).toBe("Stadtpolizei Zürich");
  });

  it("reads French and Italian forces", () => {
    expect(policeNameFrom(POLICE_VD_RAPPEL)).toBe("Police cantonale vaudoise");
    expect(policeNameFrom(POLICE_TI_MULTA)).toBe("Polizia cantonale");
  });

  it("finds none on a private company's letter", () => {
    expect(policeNameFrom(PARKPRO_PRIVATE)).toBeNull();
    expect(policeNameFrom("")).toBeNull();
    expect(policeNameFrom(null)).toBeNull();
  });
});
