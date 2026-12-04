/**
 * The police force's own name, as its letter prints it.
 *
 * The QR bill names whoever collects the money — "Stadtkasse Kloten" for the
 * Stadtpolizei Kloten (letter of 19.10.2026) — which is not who the office
 * looks up or phones about the driver. The letter names the force in its
 * header, its first sentence and its footer, so the name it repeats most is
 * taken; OCR noise in any one of them does not decide it.
 */

/** "Stadtpolizei Kloten", "Kantonspolizei Zürich": a German force and its place. */
const GERMAN = /\b((?:Stadt|Kantons|Gemeinde|Regional|Kommunal|See)polizei)(?=\s+([\p{Lu}][\p{L}-]{2,}))/gu;

/** "Police cantonale vaudoise", "Polizia comunale di Lugano". */
const ROMANCE =
  /\b((?:Police|Polizia)\s+(?:cantonale|municipale|communale|comunale|r[ée]gionale|intercommunale|intercomunale))(?:\s+((?:de|du|des|di|della|del)\s+[\p{Lu}][\p{L}-]+|[\p{Ll}][\p{L}-]+(?:ise|ais|ese|oise|ais)))?/giu;

/** What follows "Stadtpolizei" on a letter that is not a place. */
const NOT_A_PLACE =
  /^(?:Stadtpolizei|Kantonspolizei|Gemeindepolizei|Regionalpolizei|Kommunalpolizei|Seepolizei|Polizei|Abteilung|Ordnungsbussen|Bussen|Postfach|Verkehr\p{L}*|\p{L}*abteilung\p{L}*|Fachbereich|Hauptwache|Wache|Kommando|Zentrale|Dienst\p{L}*|Stadt|Kanton|Gemeinde|Bitte|Seite)$/iu;

export function policeNameFrom(text: string | null | undefined): string | null {
  if (!text) return null;
  const counts = new Map<string, number>();
  const add = (name: string, weight = 1) => counts.set(name, (counts.get(name) ?? 0) + weight);

  for (const match of text.matchAll(GERMAN)) {
    if (NOT_A_PLACE.test(match[2])) continue;
    // A name on the same line counts in full; one only on the next line may
    // be whatever OCR found under the header ("Stadtpolizei / PONZE").
    const gapStart = match.index + match[1].length;
    const sameLine = !text.slice(gapStart, text.indexOf(match[2], gapStart)).includes("\n");
    add(`${match[1]} ${match[2]}`, sameLine ? 1 : 0.5);
  }
  for (const match of text.matchAll(ROMANCE)) {
    const force = match[1].replace(/\s+/g, " ");
    const name = match[2] ? `${force} ${match[2].replace(/\s+/g, " ")}` : force;
    add(name.charAt(0).toUpperCase() + name.slice(1));
  }

  let best: string | null = null;
  let most = 0;
  // Map keeps first-seen order, so a tie goes to the name printed first.
  for (const [name, count] of counts) {
    if (count > most) {
      best = name;
      most = count;
    }
  }
  return best;
}
