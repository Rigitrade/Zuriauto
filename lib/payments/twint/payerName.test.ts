import { describe, expect, it } from "vitest";
import { typedFamilyName } from "./payerName";

describe("typedFamilyName", () => {
  it.each([
    ["Aliyev", "Aliyev"],
    ["KANTE DIANE", "Ibrahim Kante Diane"],
    ["Müller", "MULLER Hans"],
    ["El-Khenany", "Hazem el khenany"],
  ])("finds %s in %s", (last, typed) => expect(typedFamilyName(last, typed)).toBe(true));

  it.each([
    ["Gassama", "Ahmed"],
    ["KANTE DIANE", "Kante"],
    ["Ali", "Aliyev"],
    ["Aliyev", null],
    ["—", "—"],
    ["", "Aliyev"],
  ])("does not find %s in %s", (last, typed) => expect(typedFamilyName(last, typed)).toBe(false));
});
