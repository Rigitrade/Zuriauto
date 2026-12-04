import { describe, expect, it } from "vitest";
import { extractFields } from "./extract";
import { detectLanguage } from "./language";
import { parseQrBill, type QrBill } from "./qrBill";
import {
  FUEL_INVOICE,
  KAPO_ZH_OCR,
  PARKPRO_PRIVATE,
  POLICE_TI_MULTA,
  POLICE_VD_RAPPEL,
  STADTPOLIZEI_KLOTEN_BUSSENZETTEL,
  STADTPOLIZEI_ZH_FAINT_SLIP,
} from "./__fixtures__/texts";

const KAPO_QR = parseQrBill(
  [
    "SPC", "0200", "1", "CH2430000001800000803", "S", "Kantonspolizei Zürich",
    "Ordnungsbussen", "", "8010", "Zürich", "CH", "", "", "", "", "", "", "",
    "40.00", "CHF", "S", "Rigitrade AG", "Tannenstrasse", "16", "8424",
    "Embrach", "CH", "QRR", "001980919800083055750601742",
    "Ordnungsbusse: 830557506 017 4", "EPD",
  ].join("\n")
) as QrBill;

const PARKPRO_QR: QrBill = {
  iban: "CH4431999123000889012",
  creditorName: "ParkPro AG",
  creditorPostalCode: "8001",
  creditorTown: "Zürich",
  amountCents: 5000,
  currency: "CHF",
  referenceType: "SCOR",
  reference: "RF18539007547034",
  message: "",
  billInfo: "",
};

describe("detectLanguage", () => {
  it("tells the three languages apart", () => {
    expect(detectLanguage(KAPO_ZH_OCR, null)).toBe("de");
    expect(detectLanguage(POLICE_VD_RAPPEL, null)).toBe("fr");
    expect(detectLanguage(POLICE_TI_MULTA, null)).toBe("it");
  });

  it("trusts the QR message's fine word over a short text", () => {
    expect(detectLanguage("ZH 513925 40.00", { ...KAPO_QR, message: "Amende d'ordre 4471" })).toBe("fr");
  });

  it("answers null for nothing", () => {
    expect(detectLanguage("", null)).toBeNull();
  });
});

describe("extractFields — Kantonspolizei Zürich Mahnung (the real OCR)", () => {
  const x = extractFields(KAPO_ZH_OCR, KAPO_QR, "de");

  it("classifies it", () => {
    expect(x.kind).toBe("REMINDER");
    expect(x.issuerKind).toBe("POLICE");
    expect(x.language).toBe("de");
  });

  it("takes money and numbers from the QR slip, exactly", () => {
    expect(x.amountCents).toMatchObject({ value: 4000, status: "CONFIRMED", source: "qr" });
    expect(x.fineNumber).toMatchObject({ value: "830557506 017 4", status: "CONFIRMED", source: "qr" });
    expect(x.paymentReference).toMatchObject({ value: "001980919800083055750601742", status: "CONFIRMED" });
    expect(x.issuerName).toMatchObject({ value: "Kantonspolizei Zürich", status: "CONFIRMED" });
    expect(x.issuerIban.value).toBe("CH2430000001800000803");
  });

  it("keeps the printed total to compare against the slip", () => {
    expect(x.printedAmountCents).toBe(4000);
  });

  it("reads the moment, place and plate under their labels", () => {
    expect(x.violationDate).toMatchObject({ value: "2026-07-02", status: "READ", source: "ocr" });
    expect(x.violationTime).toMatchObject({ value: "10:00", status: "READ" });
    expect(x.location).toMatchObject({ value: "Lufingen, Zürcherstrasse", status: "READ" });
    expect(x.plateText).toMatchObject({ value: "ZH 949636", status: "READ" });
  });

  it("reads the offence, the speeds and the letter's own date", () => {
    expect(x.offenceCode.value).toBe("303.1.a");
    expect(x.offenceText.value).toContain("Höchstgeschwindigkeit");
    expect(x.speedMeasuredKmh.value).toBe(55);
    expect(x.speedLimitKmh.value).toBe(50);
    expect(x.letterDate.value).toBe("2026-09-04");
  });

  it("quotes the line each field came from", () => {
    expect(x.violationDate.snippet).toContain("02.07.2026");
  });
});

describe("extractFields — French reminder, no QR", () => {
  const x = extractFields(POLICE_VD_RAPPEL, null, "fr");

  it("reads it", () => {
    expect(x.kind).toBe("REMINDER");
    expect(x.issuerKind).toBe("POLICE");
    expect(x.fineNumber).toMatchObject({ value: "4471 2093 55", status: "READ" });
    expect(x.plateText.value).toBe("ZH 513925");
    expect(x.violationDate.value).toBe("2026-03-14");
    expect(x.violationTime.value).toBe("08:15");
    expect(x.location.value).toBe("Lausanne, Avenue de Rhodanie");
    expect(x.offenceCode.value).toBe("303.1.a");
    expect(x.speedMeasuredKmh.value).toBe(56);
    expect(x.letterDate.value).toBe("2026-05-12");
  });

  it("reads the printed total when there is no slip, and says it was read", () => {
    expect(x.amountCents).toMatchObject({ value: 4000, status: "READ", source: "ocr" });
    expect(x.paymentReference.status).toBe("MISSING");
  });
});

describe("extractFields — Italian notice", () => {
  const x = extractFields(POLICE_TI_MULTA, null, "it");

  it("reads it", () => {
    expect(x.kind).toBe("NOTICE");
    expect(x.fineNumber.value).toBe("5521 8834 10");
    expect(x.plateText.value).toBe("ZH 401859");
    expect(x.violationDate.value).toBe("2026-08-01");
    expect(x.violationTime.value).toBe("17:40");
    expect(x.location.value).toBe("Lugano, Via Nassa");
    expect(x.dueDate.value).toBe("2026-09-19");
    expect(x.letterDate.value).toBe("2026-08-20");
  });
});

describe("extractFields — private parking charge", () => {
  const x = extractFields(PARKPRO_PRIVATE, PARKPRO_QR, "de");

  it("is a private fine with its moment read from the sentence", () => {
    expect(x.kind).toBe("NOTICE");
    expect(x.issuerKind).toBe("PRIVATE");
    expect(x.fineNumber).toMatchObject({ value: "PP-2026-118734", status: "READ" });
    expect(x.paymentReference.value).toBe("RF18539007547034");
    expect(x.plateText.value).toBe("ZH 513925");
    expect(x.violationDate).toMatchObject({ value: "2026-06-12", status: "READ" });
    expect(x.violationTime.value).toBe("14:32");
    expect(x.dueDate.value).toBe("2026-07-20");
  });
});

describe("extractFields — not a fine", () => {
  it("recognises a fuel invoice as something else", () => {
    expect(extractFields(FUEL_INVOICE, null, "de").kind).toBe("NOT_A_FINE");
  });

  it("calls a blank page unreadable", () => {
    expect(extractFields("  \n ", null, null).kind).toBe("UNREADABLE");
  });
});

describe("extractFields — an offence that wraps onto the next line", () => {
  it("joins the wrapped description, before the amount", () => {
    const text = [
      "Ziffer 303.1.a Überschreiten allgemeiner, fahrzeugbedingter oder",
      "signalisierter Höchstgeschwindigkeit innerorts    40.00",
      "Total Bussenbetrag CHF 40.00",
      "Kontrollschild ZH 513925",
    ].join("\n");
    expect(extractFields(text, null, "de").offenceText.value).toBe(
      "Überschreiten allgemeiner, fahrzeugbedingter oder signalisierter Höchstgeschwindigkeit innerorts"
    );
  });

  it("joins a word that wrapped after the amount, as on Ahmed's letter", () => {
    expect(extractFields(KAPO_ZH_OCR, null, "de").offenceText.value).toBe(
      "Überschreiten allgemeiner, fahrzeugbedingter oder signalisierter Höchstgeschwindigkeit innerorts"
    );
  });

  it("does not swallow the next labelled line", () => {
    const text = "Ziffer 303.1.a Überschreiten der Höchstgeschwindigkeit 40.00\nKontrollschild ZH 513925";
    expect(extractFields(text, null, "de").offenceText.value).toBe("Überschreiten der Höchstgeschwindigkeit");
  });
});

describe("extractFields — the label with its plural, as the forms print it", () => {
  // A clean print of the Kantonspolizei's form reads "Ziffer/n", not the
  // "Ziffern" Tesseract made of Ahmed's scan — and lost the offence.
  for (const [label, language] of [
    ["Ziffer/n", "de"],
    ["Ziffer(n)", "de"],
    ["chiffre/s", "fr"],
    ["cifra/e", "it"],
  ] as const) {
    it(`reads the offence after "${label}"`, () => {
      const x = extractFields(`${label} 303.1.a Überschreiten der Höchstgeschwindigkeit 40.00`, null, language);
      expect(x.offenceCode.value).toBe("303.1.a");
      expect(x.offenceText.value).toBe("Überschreiten der Höchstgeschwindigkeit");
    });
  }
});

describe("extractFields — stray marks before a value", () => {
  it("drops the quote OCR leaves after a label", () => {
    const text = "Übertretungsort‘ Lufingen, Zürcherstrasse Datum / Zeit 02.07.2026 10:00";
    expect(extractFields(text, null, "de").location.value).toBe("Lufingen, Zürcherstrasse");
  });
});

describe("extractFields — Stadtpolizei Zürich, the moment under a bare \"Datum :\"", () => {
  // The lines as the reader read the letters of 06.10.2026 and 07.10.2026:
  // the moment's label is "Datum :" alone, and the letter's own date stands
  // in the heading as "Zürich, 06.10.2026" with no label at all.
  const STADT_ZH = [
    "Verzeigungs-Nr.: 260623408 007 6",
    "Zürich, 06.10.2026 / D011CH.docx 170 8021 Zürich",
    "Ziffer(n) 304.3 Nichtbeachten des Vorschriftssignals Verbot für Motorwagen",
    "Bussenbetrag: Fr. 100.00",
    "Kontrollschild-Nr. : ZH 615132 Kategorie: Personenwagen",
    "Übertretungsort : Zürich 4, Langstrasse / Dienerstrasse",
    "Datum : 02.10.2026, 10:21 Uhr",
    "Fahrtrichtung : Brauerstrasse",
  ].join("\n");

  it("reads the date and time as read, not as a guess", () => {
    const x = extractFields(STADT_ZH, null, "de");
    expect(x.violationDate).toMatchObject({ value: "2026-10-02", status: "READ" });
    expect(x.violationTime).toMatchObject({ value: "10:21", status: "READ" });
  });

  it("still does not take a bare Datum without a time for the moment: that is the letter's date", () => {
    const text = ["Datum: 06.10.2026", "Kontrollschild ZH 615132", "Am 02.10.2026 um 10:21 auf der Langstrasse"].join("\n");
    const x = extractFields(text, null, "de");
    expect(x.violationDate).toMatchObject({ value: "2026-10-02", status: "READ" });
  });

  it("looks past a letter-date Datum to the one that carries a time", () => {
    const text = ["Datum: 06.10.2026", "Kontrollschild ZH 615132", "Datum : 02.10.2026, 10:21 Uhr"].join("\n");
    const x = extractFields(text, null, "de");
    expect(x.violationDate).toMatchObject({ value: "2026-10-02", status: "READ" });
    expect(x.violationTime).toMatchObject({ value: "10:21", status: "READ" });
  });
});

describe("extractFields — Stadtpolizei Zürich, a slip too faint to decode (the real OCR)", () => {
  const x = extractFields(STADTPOLIZEI_ZH_FAINT_SLIP, null, "de");

  it("reads the Verzeigungs-Nr. as the fine's number", () => {
    expect(x.fineNumber).toMatchObject({ value: "29435921 005 3", status: "READ", source: "ocr" });
  });

  it("reads the account the slip prints, once its check digits agree", () => {
    expect(x.issuerIban).toMatchObject({ value: "CH7930000001800022317", status: "READ", source: "ocr" });
  });

  it("is a police notice, with what the earlier letters already gave", () => {
    expect(x.kind).toBe("NOTICE");
    expect(x.issuerKind).toBe("POLICE");
    expect(x.amountCents).toMatchObject({ value: 8000, status: "READ" });
    expect(x.plateText).toMatchObject({ value: "ZH 919906", status: "READ" });
    expect(x.violationDate).toMatchObject({ value: "2026-09-22", status: "READ" });
  });
});

describe("extractFields — a printed account", () => {
  const letter = (account: string) =>
    ["Stadtpolizei Zürich", "Bussenbetrag: Fr. 80.00", "Konto / Zahlbar an", account].join("\n");

  it("takes nothing whose check digits disagree: one misread digit", () => {
    expect(extractFields(letter("CH79 3000 0001 8000 2231 8"), null, "de").issuerIban.status).toBe("MISSING");
  });

  it("takes nothing when the letter prints two different valid accounts", () => {
    const text = `${letter("CH79 3000 0001 8000 2231 7")}\n${letter("CH24 3000 0001 8000 0080 3")}`;
    expect(extractFields(text, null, "de").issuerIban.status).toBe("MISSING");
  });

  it("leaves the QR slip's account as it is", () => {
    const x = extractFields(letter("CH79 3000 0001 8000 2231 7"), KAPO_QR, "de");
    expect(x.issuerIban).toMatchObject({ value: "CH2430000001800000803", status: "CONFIRMED", source: "qr" });
  });
});

describe("extractFields — Stadtpolizei Kloten, a Bussenzettel (the real OCR)", () => {
  const KLOTEN_QR = parseQrBill(
    [
      "SPC", "0200", "1", "CH7630000001800011119", "S", "Stadtkasse Kloten",
      "Kirchgasse", "7", "8302", "Kloten", "CH", "", "", "", "", "", "", "",
      "40.00", "CHF", "S", "Rigitrade AG", "Tannenstrasse", "16", "8424",
      "Embrach", "CH", "QRR", "000000000000000000002994594", "Reg. Nr 223280", "EPD",
    ].join("\n")
  ) as QrBill;
  const x = extractFields(STADTPOLIZEI_KLOTEN_BUSSENZETTEL, KLOTEN_QR, "de");

  it("reads the Bussenzettel Nr. as the fine's number", () => {
    expect(x.fineNumber).toMatchObject({ value: "299459", status: "READ", source: "ocr" });
  });

  it("trusts the moment the sentence gives, though it wraps over two lines", () => {
    expect(x.violationDate).toMatchObject({ value: "2026-09-19", status: "READ" });
    expect(x.violationTime).toMatchObject({ value: "16:00", status: "READ" });
  });

  it("takes the plate that follows \"Fahrzeug\"", () => {
    expect(x.plateText).toMatchObject({ value: "ZH 615132", status: "READ" });
  });

  it("reads the offence after \"Ziffer/n:\", without its amount", () => {
    expect(x.offenceCode).toMatchObject({ value: "203.3", status: "READ" });
    expect(x.offenceText).toMatchObject({ value: "Nichtingangsetzen der Parkuhr" });
  });

  it("dates the letter from a line that is only a date", () => {
    expect(x.letterDate).toMatchObject({ value: "2026-10-19", status: "READ" });
  });

  it("is a police notice from the account on the slip", () => {
    expect(x.kind).toBe("NOTICE");
    expect(x.issuerKind).toBe("POLICE");
    expect(x.issuerIban).toMatchObject({ value: "CH7630000001800011119", status: "CONFIRMED" });
    expect(x.amountCents).toMatchObject({ value: 4000, status: "CONFIRMED" });
    expect(x.location).toMatchObject({ value: "8302 Kloten, Schluefweg", status: "READ" });
  });

  it("does not take \"Fahrzeug\" for a plate label without a plate after it", () => {
    const y = extractFields(["Ihr Fahrzeug am 19.09.2026 um 16:00", "Kontrollschild ZH 615132"].join("\n"), null, "de");
    expect(y.plateText).toMatchObject({ value: "ZH 615132" });
  });
});
