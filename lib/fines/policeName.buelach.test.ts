import { expect, it } from "vitest";
import { emailsOnLetter } from "./nomination";
import { policeNameFrom } from "./policeName";

const BUELACH = `Stadtpolizei Bülach Ordnungsbussenzentrale
Tel. +41 44 863 13 00
Mailbox: ordnungsbussen@buelach.ch
P.P. CH 8180 Bülach Post CH AG
Stadtpolizei, Allmendstrasse 4a, 8180 Bülach
Busse online bezahlen: bussen.buelach.ch
Mit dem Verkehrsüberwachungsgerät stellte die Stadtpolizei Bülach gemäss Bussenliste fest:`;

it("reads the Stadtpolizei Bülach's mailbox and name", () => {
  expect(emailsOnLetter(BUELACH, ["zuriauto.ch"])).toEqual(["ordnungsbussen@buelach.ch"]);
  expect(policeNameFrom(BUELACH)).toBe("Stadtpolizei Bülach");
});
