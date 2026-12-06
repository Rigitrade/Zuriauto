import { describe, expect, it } from "vitest";
import { newPartnerSchema, normaliseUid, suggestUsername, uidCheckDigitOk, uidProblem, usernameProblem } from "./partners";
import { isValidCompanySlug, suggestSlug } from "@/lib/company/slug";

/**
 * Creating a partner company from Konten (15.11.2026): the minimum a partner
 * needs before its owner can sign in and fill in the rest under Firma.
 */

const valid = {
  brandName: "  MEIER CARS ",
  legalName: "Meier Mietwagen GmbH",
  uid: "CHE123456788",
  slug: " Meier ",
  officeEmail: " Office@Meier-Cars.ch ",
  owner: { displayName: "Hans Meier", username: " Meier ", password: "lang-genug-123" },
};

describe("newPartnerSchema", () => {
  it("accepts the minimum, trimmed and lower-cased where it is typed to sign in or link", () => {
    expect(newPartnerSchema.parse(valid)).toEqual({
      brandName: "MEIER CARS",
      legalName: "Meier Mietwagen GmbH",
      uid: "CHE-123.456.788",
      slug: "meier",
      officeEmail: "office@meier-cars.ch",
      owner: { displayName: "Hans Meier", username: "meier", password: "lang-genug-123" },
    });
  });

  it.each(["brandName", "legalName", "uid", "slug", "officeEmail"] as const)("requires %s", (field) => {
    const result = newPartnerSchema.safeParse({ ...valid, [field]: "   " });
    expect(result.success).toBe(false);
    expect(result.error!.issues.map((issue) => issue.path.join("."))).toContain(field);
  });

  it("requires the owner's name, username and a password of 10+ characters", () => {
    const result = newPartnerSchema.safeParse({
      ...valid,
      owner: { displayName: "", username: "a b", password: "short" },
    });
    expect(result.error!.issues.map((issue) => issue.path.join(".")).sort()).toEqual([
      "owner.displayName",
      "owner.password",
      "owner.username",
    ]);
  });

  it("refuses a short name the site already uses, or one that is not a link word", () => {
    for (const slug of ["admin", "pickup", "-meier", "m", "meier cars"]) {
      expect(newPartnerSchema.safeParse({ ...valid, slug }).success, slug).toBe(false);
    }
  });

  it("refuses one office address that is not an email, and line breaks in names", () => {
    expect(newPartnerSchema.safeParse({ ...valid, officeEmail: "office" }).success).toBe(false);
    expect(newPartnerSchema.safeParse({ ...valid, brandName: "MEIER\r\nBcc: x@y.ch" }).success).toBe(false);
  });

  it("refuses anything else, such as a company id", () => {
    expect(newPartnerSchema.safeParse({ ...valid, organisationId: "x" }).success).toBe(false);
  });
});

describe("suggestSlug", () => {
  it.each([
    ["MEIER CARS", "meier-cars"],
    ["Zürich Auto AG", "zuerich-auto-ag"],
    ["Émile & Söhne", "emile-soehne"],
    ["  --Auto  ", "auto"],
    ["", ""],
  ])("%s → %s", (name, slug) => {
    expect(suggestSlug(name)).toBe(slug);
  });

  it("keeps a long name to a valid short name", () => {
    const slug = suggestSlug("Die allerbeste Autovermietung im ganzen Kanton Zürich GmbH");
    expect(slug.length).toBeLessThanOrEqual(32);
    expect(isValidCompanySlug(slug)).toBe(true);
  });
});

describe("the UID (06.12.2026)", () => {
  it("reads the common spellings and stores the register's", () => {
    for (const typed of ["CHE-199.884.159", "CHE199884159", "che 199 884 159", "CHE-199.884.159 MWST", " CHE.199.884.159 TVA "]) {
      expect(normaliseUid(typed), typed).toBe("CHE-199.884.159");
    }
    for (const typed of ["199.884.159", "CHE-199.884.15", "CHE-199.884.1590", "DE123456789", "CHE-199.884.159 XYZ"]) {
      expect(normaliseUid(typed), typed).toBeNull();
    }
  });

  it("checks the register's check digit (Rigitrade AG's real UID passes)", () => {
    expect(uidCheckDigitOk("CHE-199.884.159")).toBe(true);
    expect(uidCheckDigitOk("CHE-123.456.788")).toBe(true);
    expect(uidCheckDigitOk("CHE-199.884.158")).toBe(false);
    expect(uidCheckDigitOk("CHE-123.456.789")).toBe(false);
  });

  it("says what is wrong, for the message by the field", () => {
    expect(uidProblem("  ")).toBe("empty");
    expect(uidProblem("199.884.159")).toBe("format");
    expect(uidProblem("CHE-199.884.158")).toBe("checkDigit");
    expect(uidProblem("che199884159")).toBeNull();
  });
});

describe("the owner's username", () => {
  it("names the problem instead of repeating the rule ('BOULIFA Fouad', 06.12.2026)", () => {
    expect(usernameProblem("BOULIFA Fouad")).toBe("space");
    expect(usernameProblem("")).toBe("empty");
    expect(usernameProblem("müller")).toBe("characters");
    expect(usernameProblem("fouad@sonix")).toBe("characters");
    expect(usernameProblem("fb")).toBe("length");
    expect(usernameProblem("a".repeat(33))).toBe("length");
    // Capitals are fine: the server lower-cases them.
    expect(usernameProblem("Fouad.Boulifa")).toBeNull();
  });

  it("suggests a valid one from the person's name", () => {
    expect(suggestUsername("BOULIFA Fouad")).toBe("boulifa.fouad");
    expect(suggestUsername("Jürg Müller-Weiss")).toBe("juerg.mueller.weiss");
    expect(suggestUsername("  Léa  N'Diaye ")).toBe("lea.n.diaye");
    expect(usernameProblem(suggestUsername("BOULIFA Fouad"))).toBeNull();
  });
});
