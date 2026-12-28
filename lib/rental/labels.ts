/**
 * German and English strings for the pickup contract flow.
 *
 * These live here rather than in the i18n catalogue for the same reason
 * `locales/gtc.ts` and `whatsappMessage.ts` do: the contract is a
 * self-contained document, and routing it through `t()` would mean adding
 * keys to `locales/de.ts`, `locales/en.ts` and `types/i18n.ts` for strings
 * nothing else uses.
 *
 * The PDF labels are deliberately in the same table as the form labels, so a
 * field cannot be renamed on screen without the document following.
 */

import type { PaymentMethod } from "./returnSchema";

export type RentalLanguage = "de" | "en";

/** The site UI is German/English only; anything else falls back to German. */
export function asRentalLanguage(lang: string | undefined): RentalLanguage {
  return lang === "en" ? "en" : "de";
}

// Deliberately not `as const`: the literal types that would produce make
// `en: typeof de` unsatisfiable, since every English string differs.
const de = {
  pageTitle: "Mietvertrag – Fahrzeugübernahme",
  pageIntro:
    "Bitte füllen Sie das Formular aus, fotografieren Sie Ihre Ausweise und unterschreiben Sie direkt auf dem Bildschirm. Sie erhalten den Vertrag anschliessend per E-Mail.",

  /** The two pickup steps, as `lib/rental/pickupSteps.ts` splits them. */
  steps: {
    vehicle: "Fahrzeug & Miete",
    renter: "Mieter & Unterschrift",
  },

  vehicle: {
    heading: "Fahrzeug und Zustand",
    select: "Fahrzeug",
    selectPlaceholder: "Bitte wählen",
    plate: "Kontrollschild-Nr.",
    vin: "Fahrgestell-Nr.",
    mileage: "Kilometerstand (km)",
    mileageHint: "Ablesen am Armaturenbrett",
    mileageFilledHint:
      "Letzter bekannter Stand dieses Fahrzeugs. Bitte mit dem Armaturenbrett vergleichen und bei Abweichung ändern.",
    fuel: "Tankfüllung",
    fuelEmpty: "Leer",
    fuelFull: "Voll",
    damage: "Vorhandene Schäden",
    damageHint:
      "Beschreiben Sie sichtbare Schäden. Ohne Eintrag gilt das Fahrzeug als mängelfrei übernommen.",
    damageNone: "Keine sichtbaren Schäden",
    conditionPhotos: "Zustandsfotos (optional)",
    conditionPhotosHint: "Bis zu 4 Fotos des Fahrzeugs",
    /** Steht in der Fahrzeugauswahl, wenn noch kein Foto hinterlegt ist. */
    noPhoto: "Noch kein Foto",
  },

  /**
   * Wenn die ganze Flotte unterwegs ist.
   *
   * Eigener Block statt unter `vehicle`, weil dieselben Texte auch auf der
   * Buchungsseite stehen, wo es gar keine Fahrzeugauswahl gibt.
   */
  availability: {
    heading: "Zurzeit sind keine Fahrzeuge verfügbar",
    body: "Tragen Sie Ihre E-Mail-Adresse ein — wir melden uns, sobald ein Fahrzeug frei wird.",
    emailLabel: "E-Mail-Adresse",
    emailPlaceholder: "ihre@email.ch",
    submit: "Benachrichtigen",
    queued: "Danke — wir melden uns, sobald ein Fahrzeug frei ist.",
    failed: "Das hat nicht geklappt. Bitte versuchen Sie es erneut.",
    privacy:
      "Wir verwenden Ihre Adresse nur für diese eine Benachrichtigung. Abmeldung jederzeit mit einem Klick.",
  },

  terms: {
    heading: "Mietdauer und Preis",
    type: "Mietart",
    typeWeekly: "Geschäftlich – wöchentlich / monatlich",
    typeWeeklyHint: "Für die Arbeit, wöchentlich abgerechnet.",
    typeFixed: "Tourismus – Tagesmiete",
    typeFixedHint: "Pro Tag abgerechnet, bis zum vereinbarten Ende.",
    start: "Beginn",
    totalWeeks: "Anzahl Wochen",
    totalWeeksHint: "Leer lassen für 1 Woche",
    agreedReturn: "Rückgabe",
    startDate: "Datum",
    startTime: "Uhrzeit",
    end: "Ende",
    endDate: "Datum",
    endTime: "Uhrzeit",
    // Tag, Monat, Jahr — wie überall sonst im Vertrag. Das native
    // Datumsfeld zeigt dagegen das Format des Browsers.
    datePlaceholder: "TT.MM.JJJJ",
    weeklyAmount: "Wochenpreis (CHF)",
    dailyAmount: "Tagespreis (CHF)",
    /** "3 Tage × CHF 80.00 = CHF 240.00" under the price per day. */
    dailyTotal: "{days} × CHF {price} = CHF {total}",
    day: "Tag",
    days: "Tage",
    deposit: "Kaution (CHF)",
    depositHint: "0 eingeben, wenn keine Kaution erhoben wird.",
    paidBy: "Zahlungsart",
  },

  details: {
    heading: "Ihre Daten",
    lastName: "Name",
    firstName: "Vorname",
    birthDate: "Geburtsdatum",
    // German convention: Tag, Monat, Jahr.
    birthDatePlaceholder: "TT.MM.JJJJ",
    birthDateHint: "Eintippen oder über das Kalendersymbol auswählen",
    birthDatePick: "Datum im Kalender auswählen",
    street: "Strasse, Haus-Nr.",
    postalCode: "PLZ",
    city: "Ort",
    country: "Land",
    mobile: "Mobil-Nr.",
    email: "E-Mail",
    emailHint: "An diese Adresse senden wir Ihren Vertrag.",
    lookup: "Prüfen",
    lookupChecking: "Wird geprüft …",
    lookupFound: "Bestandskunde — {count} Mietverträge seit {since}",
    lookupNone: "Kein Eintrag zu dieser Nummer. Bitte neu erfassen.",
    lookupFailed: "Prüfung nicht möglich. Bitte Daten von Hand erfassen.",
    lookupBusy:
      "Zu viele Abfragen. Bitte kurz warten und nochmals «Prüfen» drücken — oder die Daten von Hand erfassen.",
    lookupLead:
      "Bestandskunde? Nummer eingeben und «Prüfen» drücken — die Felder unten füllen sich dann von selbst.",
    lookupPick: "Mehrere Einträge zu dieser Nummer — bitte auswählen:",
  },

  documents: {
    onFile:
      "Dokumente aus Vertrag {contract} vom {signed} werden übernommen.",
    onFileFresh: "Stattdessen neu aufnehmen",
    onFileAttest:
      "Ich habe Ausweis und Führerschein im Original gesehen; beide sind gültig.",
    heading: "Ausweisdokumente",
    intro:
      "Fotografieren Sie Vorder- und Rückseite beider Dokumente gut lesbar und vollständig im Bild. Sie können auch eine vorhandene Datei hochladen (Foto oder PDF).",
    portrait: "Personenfoto",
    portraitHint:
      "Ein Foto von Ihnen, damit wir es mit Ihrem Ausweis abgleichen können.",
    idFront: "Identitätskarte oder Pass – Vorderseite",
    idBack: "Identitätskarte oder Pass – Rückseite",
    licenceFront: "Führerausweis – Vorderseite",
    licenceBack: "Führerausweis – Rückseite",
    take: "Foto aufnehmen",
    retake: "Neues Foto",
    remove: "Entfernen",
    openCamera: "Kamera öffnen",
    chooseFile: "Datei wählen",
    shutter: "Aufnehmen",
    switchCamera: "Kamera wechseln",
    cancel: "Abbrechen",
    cameraStarting: "Kamera wird gestartet …",
    cameraDenied:
      "Kein Zugriff auf die Kamera. Bitte im Browser erlauben oder eine Datei wählen.",
    cameraUnavailable:
      "Keine Kamera gefunden. Bitte stattdessen eine Datei wählen.",
    cameraInsecure:
      "Die Kamera funktioniert nur über eine sichere Verbindung (https). Bitte eine Datei wählen.",
  },

  gtc: {
    heading: "Allgemeine Geschäftsbedingungen",
    intro: "Bitte lesen Sie die AGB und bestätigen Sie diese.",
    languageLabel: "Sprache der AGB",
    accept: "Ich habe die AGB gelesen und akzeptiere sie.",
    locked:
      "Bitte akzeptieren Sie zuerst die AGB und bestätigen Sie Art. 15.1 und 15.5.",
    version: "Fassung",
    /** "Art. 15.1 AGB" — how a confirmation names the clause it points at. */
    article: "Art.",
    short: "AGB",
    readArticle: "Artikel lesen",
    confirmedOn: "bestätigt am",
    confirmations: {
      truthfulInfoConfirmedAt: {
        title: "Wahrheitsgemässe Angaben",
        statement:
          "Ich bestätige, dass meine Angaben sowie die von mir vorgelegten Identitätsdokumente, Führerausweise, Bewilligungen und sonstigen Unterlagen nach bestem Wissen vollständig, richtig und gültig sind.",
      },
      deceptionNoticeConfirmedAt: {
        title: "Falsche Angaben und Unterlagen",
        statement:
          "Mir ist bekannt, dass vorsätzlich falsche oder irreführende Angaben sowie gefälschte oder ungültige Unterlagen eine wesentliche Vertragsverletzung darstellen können. Ob ein strafrechtlich relevanter Sachverhalt vorliegt, beurteilen die zuständigen Behörden und Gerichte.",
      },
    },
  },

  signature: {
    heading: "Unterschrift",
    hint: "Unterschreiben Sie mit dem Finger im Feld.",
    clear: "Löschen",
    place: "Ort, Datum, Uhrzeit",
    placeOnly: "Ort",
    dateTime: "Datum, Uhrzeit",
    dateOnly: "Datum",
    timeOnly: "Uhrzeit",
    stampedNote: "Datum und Uhrzeit werden beim Absenden festgehalten.",
  },

  submit: {
    button: "Vertrag abschliessen",
    working: "Vertrag wird erstellt …",
    sending: "Vertrag wird gesendet …",
  },

  result: {
    successTitle: "Vertrag abgeschlossen",
    successBody:
      "Der unterschriebene Vertrag wurde an Sie und an {company} gesendet.",
    partialTitle: "Vertrag an {company} gesendet",
    partialBody:
      "Ihre Kopie konnte nicht zugestellt werden. Bitte laden Sie den Vertrag hier herunter.",
    storedTitle: "Vertrag erfasst",
    storedBody:
      "Der Vertrag ist bei {company} hinterlegt. Der E-Mail-Versand hat nicht geklappt — bitte laden Sie ihn hier herunter.",
    offlineTitle: "Vertrag erstellt",
    offlineBody:
      "Der Versand per E-Mail ist derzeit nicht möglich. Bitte laden Sie den Vertrag herunter und senden Sie ihn an {company}.",
    download: "PDF herunterladen",
    share: "Teilen",
    contractNumber: "Vertrags-Nr.",
    payNow: "Jetzt bezahlen",
    payHint:
      "Sie können die Miete direkt und sicher per Kreditkarte oder TWINT bezahlen.",
    payWithCard: "Kreditkarte",
    payWithTwint: "TWINT",
  },

  /**
   * The vehicle return form and its document. Field labels the return shares
   * with the pickup flow (vehicle picker, name fields, signature block,
   * result-screen buttons) are reused from the sections above rather than
   * duplicated here.
   */
  ret: {
    pageTitle: "Fahrzeugrückgabe",
    pageIntro:
      "Bitte füllen Sie das Formular bei der Rückgabe aus und unterschreiben Sie direkt auf dem Bildschirm. Sie erhalten die Bestätigung per E-Mail.",

    /** The two return steps, as `lib/rental/returnSteps.ts` splits them. */
    steps: {
      vehicle: "Fahrzeug & Zustand",
      payment: "Zahlung & Unterschrift",
    },

    conditionHeading: "Zustand bei Rückgabe",
    paymentHeading: "Zahlung",
    renterHeading: "Ihre Daten",

    mileageReturn: "Kilometerstand bei Rückgabe (km)",
    mileagePickup: "Kilometerstand bei Übernahme (km)",
    mileagePickupHint:
      "Optional — steht auf Ihrem Mietvertrag. Das Büro kann ihn sonst nachschlagen.",
    drivenKm: "Gefahrene Kilometer",
    drivenKmHint:
      "Kilometerstand bei Rückgabe minus Kilometerstand bei Übernahme.",
    drivenKmPending:
      "Wird berechnet, sobald beide Kilometerstände eingetragen sind.",

    papers: "Fahrzeugausweis im Handschuhfach?",
    key: "Autoschlüssel retourniert?",
    bolt: "Haben Sie das Fahrzeug aus der Bolt-App entfernt?",
    clean: "Fahrzeug sauber?",
    cleanYes: "Sauber",
    cleanNeedsWash: "Muss gewaschen werden",
    damages: "Neue Schäden am Fahrzeug?",
    damagesHint:
      "Beschreiben Sie neue Schäden. Ohne Eintrag gilt das Fahrzeug als ohne neue Schäden zurückgegeben.",
    damagesNone: "Keine neuen Schäden",

    tickets: "Radar- oder Parkbussen, von denen Sie wissen?",
    ticketsNote: "Angaben zur Busse (optional)",
    fullyPaid: "Ist die Miete bis heute vollständig bezahlt?",
    methods: "Verwendete Zahlungsmethoden",
    methodCash: "Bar",
    methodTwint: "TWINT",
    methodCard: "Kreditkarte",
    methodBank: "Banküberweisung",
    paidAmount: "Bezahlter Betrag (CHF)",
    paidOn: "Bezahlt am",
    duePayment: "Gibt es noch offene Zahlungen?",
    dueAmount: "Offener Betrag (CHF)",
    dueDate: "Wird bezahlt am",
    dueMethod: "Zahlungsmethode",
    // Tag, Monat, Jahr, wie im ganzen Protokoll.
    datePlaceholder: "TT.MM.JJJJ",
    deposit: "Soll Ihnen ein Depot zurückgezahlt werden?",

    yes: "Ja",
    no: "Nein",
    optional: "(optional)",
    renterSignature: "Unterschrift Mieter",
    ownerSignature: "Unterschrift Eigentümer",
    returnedAt: "Ort, Datum und Uhrzeit der Rückgabe",
    returnedAtHint:
      "Ist das Fahrzeug früher zurückgekommen, ändern Sie Datum und Uhrzeit.",
    changeReturnDate: "Rückgabedatum ändern",
    useCurrentTime: "Aktuelle Zeit verwenden",
    notes: "Bemerkungen",
    emailHint: "An diese Adresse senden wir Ihre Bestätigung.",
    submit: "Rückgabe abschliessen",

    result: {
      successTitle: "Rückgabe übermittelt",
      successBody:
        "Das unterschriebene Rückgabeprotokoll wurde an Sie und an {company} gesendet.",
      partialTitle: "Protokoll an {company} gesendet",
      partialBody:
        "Ihre Kopie konnte nicht zugestellt werden. Bitte laden Sie das Protokoll hier herunter.",
      offlineTitle: "Protokoll erstellt",
      offlineBody:
        "Der Versand per E-Mail ist derzeit nicht möglich. Bitte laden Sie das Protokoll herunter und senden Sie es an {company}.",
      referenceNumber: "Rückgabe-Nr.",
    },

    pdf: {
      title: "RÜCKGABEPROTOKOLL – FAHRZEUGRÜCKGABE",
      returnNumber: "Rückgabe-Nr.",
      mileage: "Kilometerstand bei Rückgabe",
      mileagePickup: "Kilometerstand bei Übernahme",
      drivenKm: "Gefahrene Kilometer",
      papers: "Fahrzeugausweis im Handschuhfach",
      key: "Autoschlüssel retourniert",
      bolt: "Fahrzeug aus der Bolt-App entfernt",
      clean: "Sauberkeit",
      damages: "Neue Schäden",
      damagesNone: "Keine neuen Schäden gemeldet",
      tickets: "Bekannte Radar-/Parkbussen",
      ticketsNote: "Angaben zur Busse",
      fullyPaid: "Miete bis heute vollständig bezahlt",
      methods: "Zahlungsmethoden",
      paidAmount: "Bezahlter Betrag",
      paidOn: "Bezahlt am",
      duePayment: "Offene Zahlung vorhanden",
      dueAmount: "Offener Betrag",
      dueDate: "Wird bezahlt am",
      dueMethod: "Zahlungsmethode",
      deposit: "Depot zurückzuzahlen",
      returnedAt: "Fahrzeug zurückgegeben am",
      notes: "Bemerkungen",
      signatureSection: "Unterschriften",
      renterSignature: "Unterschrift Mieter",
      ownerSignature: "Unterschrift Eigentümer",
    },

    email: {
      officeSubject: "Fahrzeugrückgabe",
      customerSubject: "Ihre Rückgabebestätigung – {company}",
      /** The renter's name is appended: "Guten Tag Max Muster". */
      customerHello: "Guten Tag",
      customerBody:
        "Im Anhang finden Sie Ihr unterschriebenes Rückgabeprotokoll.",
    },
  },

  manage: {
    heading: "Ihre Miete",
    intro: "Bitte teilen Sie uns mit, wie Sie weiter vorgehen möchten.",
    vehicle: "Fahrzeug",
    plate: "Kontrollschild-Nr.",
    endsAt: "Vereinbarte Rückgabe",
    returnHeading: "Fahrzeug zurückgeben",
    returnBody: "Wir notieren die Rückgabe und melden uns bei Ihnen für die Übergabe.",
    returnCta: "Ich gebe das Fahrzeug zurück",
    returnDone: "Danke — wir haben Ihre Rückgabe notiert und melden uns.",
    extendHeading: "Miete verlängern",
    extendBody: "Wählen Sie, um wie viele Wochen Sie verlängern möchten.",
    extendWeeks: "Zusätzliche Wochen",
    extendPrice: "Zusätzlicher Betrag",
    extendNewEnd: "Neue Rückgabe",
    extendCta: "Verlängern",
    extendDone: "Ihre Miete wurde verlängert. Die Bestätigung ist unterwegs.",
    payNow: "Jetzt bezahlen",
    working: "Wird verarbeitet …",
    failed: "Das hat nicht funktioniert. Bitte rufen Sie uns an.",
    unusableTitle: "Link nicht mehr gültig",
    unusableBody: "Dieser Link wurde bereits verwendet oder ist abgelaufen. Bitte rufen Sie uns an oder antworten Sie auf unsere E-Mail — wir senden Ihnen einen neuen.",
    notExtendable: "Diese Miete kann nicht online verlängert werden. Bitte rufen Sie uns an.",
    tooManyWeeks: "Für eine längere Verlängerung rufen Sie uns bitte an.",
  },
  fines: {
    heading: "Busse bezahlt?",
    intro: "Bitte laden Sie einen Screenshot oder die Bestätigung Ihrer Zahlung hoch. Wir prüfen ihn und vermerken die Busse als bezahlt.",
    vehicle: "Fahrzeug",
    when: "Datum",
    amount: "Betrag",
    issuer: "Absender",
    number: "Nummer",
    file: "Screenshot oder PDF der Zahlung",
    fileHint: "Darauf sollten Betrag und Referenznummer zu sehen sein.",
    paidOn: "Bezahlt am (optional)",
    submit: "Zahlung bestätigen",
    working: "Wird geprüft …",
    verified: "Danke — Ihre Zahlung ist bestätigt.",
    pending: "Danke — wir haben Ihren Nachweis erhalten und prüfen ihn. Falls etwas fehlt, melden wir uns.",
    unreadable: "Wir konnten auf dem Bild weder Betrag noch Referenz lesen. Bitte laden Sie einen deutlicheren Screenshot hoch.",
    tooLarge: "Die Datei ist zu gross (max. 4 MB).",
    wrongType: "Bitte ein Bild (JPG, PNG) oder ein PDF hochladen.",
    failed: "Das hat nicht funktioniert. Bitte versuchen Sie es erneut oder rufen Sie uns an.",
    unusableTitle: "Link nicht mehr gültig",
    unusableBody: "Diese Busse ist bereits erledigt, oder der Link ist abgelaufen. Bei Fragen rufen Sie uns bitte an oder antworten Sie auf unsere E-Mail.",
  },
  errors: {
    identityCheck: "Bitte bestätigen, dass die Originale geprüft wurden.",
    required: "Pflichtfeld",
    email: "Bitte geben Sie eine gültige E-Mail-Adresse ein.",
    mileage: "Bitte geben Sie den Kilometerstand als ganze Zahl bis 2'000'000 ein.",
    birthDate: "Bitte geben Sie ein gültiges Geburtsdatum ein.",
    minor: "Der Mieter muss mindestens 18 Jahre alt sein.",
    vehicle: "Bitte wählen Sie ein Fahrzeug.",
    country: "Bitte wählen Sie ein Land.",
    portraitPhoto: "Bitte nehmen Sie ein Personenfoto auf.",
    idFrontPhoto: "Bitte fotografieren Sie die Vorderseite Ihres Ausweises.",
    idBackPhoto: "Bitte fotografieren Sie die Rückseite Ihres Ausweises.",
    licenceFrontPhoto:
      "Bitte fotografieren Sie die Vorderseite Ihres Führerausweises.",
    licenceBackPhoto:
      "Bitte fotografieren Sie die Rückseite Ihres Führerausweises.",
    signature: "Bitte unterschreiben Sie.",
    gtc: "Bitte akzeptieren Sie die AGB.",
    confirm: "Bitte bestätigen Sie beide Punkte zu Art. 15.1 und 15.5 der AGB.",
    paymentMethod: "Bitte wählen Sie mindestens eine Zahlungsmethode.",
    dueDate: "Bitte wählen Sie ein Datum.",
    amount: "Bitte geben Sie einen gültigen Betrag ein.",
    mileageBelowPickup:
      "Der Kilometerstand bei Rückgabe kann nicht kleiner sein als bei der Übernahme. Bitte prüfen Sie beide Werte.",
    dateNotFuture: "Das Datum kann nicht in der Zukunft liegen.",
    returnTime: "Bitte geben Sie Datum und Uhrzeit der Rückgabe ein.",
    returnInFuture: "Die Rückgabe kann nicht in der Zukunft liegen.",
    returnBeforeStart: "Die Rückgabe kann nicht vor der Übernahme liegen.",
    dateNotPast: "Das Datum kann nicht in der Vergangenheit liegen.",
    imageRead: "Das Bild konnte nicht gelesen werden. Bitte erneut aufnehmen.",
    fileRead:
      "Die Datei konnte nicht gelesen werden. Bitte wählen Sie eine andere Datei oder nehmen Sie ein Foto auf.",
    fileTooLarge:
      "Die Datei ist zu gross oder hat zu viele Seiten. Bitte wählen Sie eine kleinere Datei oder ein Foto.",
    tooLarge:
      "Die Fotos sind zu gross. Bitte nehmen Sie sie mit weniger Detail erneut auf.",
    sendFailed:
      "Der Vertrag konnte nicht gesendet werden. Bitte laden Sie ihn herunter.",
    deposit: "Bitte geben Sie eine gültige Kaution ein, oder 0.",
    paidBy: "Bitte wählen Sie die Zahlungsart.",
    totalWeeks: "Bitte geben Sie die Anzahl Wochen an (1 bis 104).",
    startAt: "Bitte geben Sie einen gültigen Beginn an.",
    endAt: "Bitte geben Sie ein gültiges Ende an.",
    endBeforeStart: "Das Ende muss nach dem Beginn liegen.",
  },

  pdf: {
    documentsOnFileTitle: "Identitätsdokumente",
    documentsOnFileBody:
      "Ausweis- und Führerscheinkopien liegen aus Vertrag {contract} vom {signed} vor.",
    documentsOnFileChecked:
      "Die Originale wurden bei der Übergabe geprüft: Büro, {checked}.",
    title: "MIETVERTRAG – FAHRZEUGÜBERNAHME",
    lessor: "Vermieter",
    contractNumber: "Vertrags-Nr.",
    issued: "Erstellt am",
    vehicleSection: "Fahrzeug",
    model: "Modell",
    plate: "Kontrollschild-Nr.",
    vin: "Fahrgestell-Nr.",
    mileage: "Kilometerstand bei Übernahme",
    fuel: "Tankfüllung",
    termsSection: "Mietdauer und Preis",
    rentalType: "Mietart",
    rentalTypeWeekly: "Geschäftlich – wöchentlich / monatlich",
    rentalTypeFixed: "Tourismus – Tagesmiete",
    rentalStart: "Beginn der Miete",
    rentalEnd: "Vereinbarte Rückgabe",
    rentalWeeks: "Anzahl Wochen",
    weeklyAmount: "Wochenpreis",
    dailyAmount: "Tagespreis",
    rentalDays: "Anzahl Tage",
    totalAmount: "Gesamtpreis",
    deposit: "Kaution",
    paidBy: "Zahlungsart",
    currency: "CHF",
    customerSection: "Mieter",
    lastName: "Name",
    firstName: "Vorname",
    birthDate: "Geburtsdatum",
    address: "Adresse",
    mobile: "Mobil-Nr.",
    email: "E-Mail",
    conditionSection: "Fahrzeugzustand bei Übernahme",
    damage: "Vorhandene Schäden",
    damageNone: "Keine sichtbaren Schäden gemeldet",
    conditionPhoto: "Zustandsfoto",
    documentsSection: "Ausweisdokumente",
    portraitPhoto: "Personenfoto",
    idFrontPhoto: "Identitätskarte / Pass – Vorderseite",
    idBackPhoto: "Identitätskarte / Pass – Rückseite",
    licenceFrontPhoto: "Führerausweis – Vorderseite",
    licenceBackPhoto: "Führerausweis – Rückseite",
    gtcSection: "Annahme der AGB",
    gtcAccepted:
      "Der Mieter hat die Allgemeinen Geschäftsbedingungen gelesen und akzeptiert.",
    gtcVersion: "Fassung",
    gtcLanguage: "Sprache",
    acceptedAt: "Akzeptiert am",
    signatureSection: "Unterschrift des Mieters",
    signedBy: "Name in Druckschrift",
    placeAndDate: "Ort, Datum, Uhrzeit",
    appendixTitle: "Anhang: Allgemeine Geschäftsbedingungen",
    page: "Seite",
    of: "von",
    km: "km",
  },

  email: {
    officeSubject: "Neuer Mietvertrag",
    customerSubject: "Ihr Mietvertrag – {company}",
    // Split so the payment link lands before the sign-off rather than trailing
    // after it, which reads as an afterthought.
    /** The renter's name is appended: "Guten Tag Max Muster". */
    customerHello: "Guten Tag",
    customerBody:
      "Im Anhang finden Sie Ihren unterschriebenen Mietvertrag.",
    customerPayment: "Zahlung per Kreditkarte:",
    customerPaymentTwint: "Zahlung per TWINT:",
    customerSignature: "Freundliche Grüsse\n{company}",
  },
};

const en: typeof de = {
  pageTitle: "Rental contract – vehicle handover",
  pageIntro:
    "Please complete the form, photograph your documents and sign on screen. You will receive the contract by email afterwards.",

  steps: {
    vehicle: "Vehicle & rental",
    renter: "Renter & signature",
  },

  vehicle: {
    heading: "Vehicle and condition",
    select: "Vehicle",
    selectPlaceholder: "Please select",
    plate: "Licence plate no.",
    vin: "Chassis no.",
    mileage: "Mileage (km)",
    mileageHint: "Read from the dashboard",
    mileageFilledHint:
      "Last known reading of this car. Please compare it with the dashboard and change it if it differs.",
    fuel: "Fuel level",
    fuelEmpty: "Empty",
    fuelFull: "Full",
    damage: "Pre-existing damage",
    damageHint:
      "Describe any visible damage. If left empty, the vehicle is taken as free of defects.",
    damageNone: "No visible damage",
    conditionPhotos: "Condition photos (optional)",
    conditionPhotosHint: "Up to 4 photos of the vehicle",
    /** Shown in the picker for a car whose photograph has not arrived yet. */
    noPhoto: "No photo yet",
  },

  availability: {
    heading: "No cars are available right now",
    body: "Leave your email address and we will write to you as soon as one is free.",
    emailLabel: "Email address",
    emailPlaceholder: "you@example.com",
    submit: "Notify me",
    queued: "Thank you — we will write to you as soon as a car is free.",
    failed: "That did not work. Please try again.",
    privacy:
      "We use your address for this one notification only. Unsubscribe any time with one click.",
  },

  terms: {
    heading: "Rental period and price",
    type: "Rental type",
    typeWeekly: "Business – weekly / monthly",
    typeWeeklyHint: "For work, billed each week.",
    typeFixed: "Tourism – daily rent",
    typeFixedHint: "Billed per day, until the agreed end.",
    start: "Start",
    totalWeeks: "Number of weeks",
    totalWeeksHint: "Leave empty for 1 week",
    agreedReturn: "Return",
    startDate: "Date",
    startTime: "Time",
    end: "End",
    endDate: "Date",
    endTime: "Time",
    // Day, month, year — as everywhere else on the contract. The native date
    // field shows the browser's format instead.
    datePlaceholder: "DD.MM.YYYY",
    weeklyAmount: "Weekly price (CHF)",
    dailyAmount: "Price per day (CHF)",
    dailyTotal: "{days} × CHF {price} = CHF {total}",
    day: "day",
    days: "days",
    deposit: "Deposit (CHF)",
    depositHint: "Enter 0 if no deposit is taken.",
    paidBy: "Paid by",
  },

  details: {
    heading: "Your details",
    lastName: "Family name",
    firstName: "First name",
    birthDate: "Date of birth",
    birthDatePlaceholder: "DD.MM.YYYY",
    birthDateHint: "Type it, or tap the calendar icon to pick",
    birthDatePick: "Pick the date from a calendar",
    street: "Street, house no.",
    postalCode: "Postal code",
    city: "City",
    country: "Country",
    mobile: "Mobile no.",
    email: "Email",
    emailHint: "We will send your contract to this address.",
    lookup: "Check",
    lookupChecking: "Checking …",
    lookupFound: "Returning customer — {count} rentals since {since}",
    lookupNone: "No record for this number. Please enter the details.",
    lookupFailed: "Could not check. Please enter the details by hand.",
    lookupBusy:
      "Too many checks just now. Wait a moment and press Check again — or enter the details by hand.",
    lookupLead:
      "Been here before? Enter the number and press Check — the fields below then fill in by themselves.",
    lookupPick: "More than one record for this number — please choose:",
  },

  documents: {
    onFile: "Documents from contract {contract} of {signed} will be reused.",
    onFileFresh: "Use fresh photos instead",
    onFileAttest:
      "I have seen the original ID and driving licence today and they are valid.",
    heading: "Identity documents",
    intro:
      "Photograph the front and back of both documents fully in frame and clearly legible. You can also upload an existing file (photo or PDF).",
    portrait: "Personal photo",
    portraitHint: "A photo of you, so we can match it against your ID.",
    idFront: "ID card or passport – front",
    idBack: "ID card or passport – back",
    licenceFront: "Driving licence – front",
    licenceBack: "Driving licence – back",
    take: "Take photo",
    retake: "Retake",
    remove: "Remove",
    openCamera: "Open camera",
    chooseFile: "Choose file",
    shutter: "Capture",
    switchCamera: "Switch camera",
    cancel: "Cancel",
    cameraStarting: "Starting the camera …",
    cameraDenied:
      "No access to the camera. Allow it in your browser, or choose a file instead.",
    cameraUnavailable: "No camera found. Please choose a file instead.",
    cameraInsecure:
      "The camera only works over a secure connection (https). Please choose a file instead.",
  },

  gtc: {
    heading: "General Terms and Conditions",
    intro: "Please read the GTC and confirm your acceptance.",
    languageLabel: "Language of the terms",
    accept: "I have read and accept the GTC.",
    locked: "Please accept the GTC and confirm Art. 15.1 and 15.5 first.",
    version: "Version",
    article: "Art.",
    short: "GTC",
    readArticle: "Read article",
    confirmedOn: "confirmed on",
    confirmations: {
      truthfulInfoConfirmedAt: {
        title: "Truthful information",
        statement:
          "I confirm that my information and the identity documents, driving licences, permits and other documents I have presented are, to the best of my knowledge, complete, correct and valid.",
      },
      deceptionNoticeConfirmedAt: {
        title: "False information and documents",
        statement:
          "I understand that intentionally false or misleading information and forged or invalid documents may constitute a material breach of contract. Whether the facts are relevant under criminal law is assessed by the competent authorities and courts.",
      },
    },
  },

  signature: {
    heading: "Signature",
    hint: "Sign with your finger in the field.",
    clear: "Clear",
    place: "Place, date, time",
    placeOnly: "Place",
    dateTime: "Date, time",
    dateOnly: "Date",
    timeOnly: "Time",
    stampedNote: "The date and time are recorded when you submit.",
  },

  submit: {
    button: "Complete contract",
    working: "Creating contract …",
    sending: "Sending contract …",
  },

  result: {
    successTitle: "Contract completed",
    successBody: "The signed contract has been sent to you and to {company}.",
    partialTitle: "Contract sent to {company}",
    partialBody:
      "Your copy could not be delivered. Please download the contract here.",
    storedTitle: "Contract recorded",
    storedBody:
      "The contract is on file with {company}. The email did not go out — please download it here.",
    offlineTitle: "Contract created",
    offlineBody:
      "Email delivery is currently unavailable. Please download the contract and send it to {company}.",
    download: "Download PDF",
    share: "Share",
    contractNumber: "Contract no.",
    payNow: "Pay now",
    payHint:
      "You can pay the rental securely by credit card or TWINT right away.",
    payWithCard: "Credit card",
    payWithTwint: "TWINT",
  },

  ret: {
    pageTitle: "Vehicle return",
    pageIntro:
      "Please complete this form when returning the vehicle and sign on screen. You will receive the confirmation by email.",

    steps: {
      vehicle: "Vehicle & condition",
      payment: "Payment & signature",
    },

    conditionHeading: "Condition at return",
    paymentHeading: "Payment",
    renterHeading: "Your details",

    mileageReturn: "Mileage at return (km)",
    mileagePickup: "Mileage at handover (km)",
    mileagePickupHint:
      "Optional — it is on your rental contract. The office can look it up otherwise.",
    drivenKm: "Kilometres driven",
    drivenKmHint: "Mileage at return minus mileage at handover.",
    drivenKmPending: "Calculated once both readings are filled in.",

    papers: "Vehicle registration document in the glovebox?",
    key: "Car key returned?",
    bolt: "Did you remove the car from the Bolt app?",
    clean: "Vehicle clean?",
    cleanYes: "Clean",
    cleanNeedsWash: "Needs to be washed",
    damages: "New damage to the vehicle?",
    damagesHint:
      "Describe any new damage. If left empty, the vehicle is taken as returned without new damage.",
    damagesNone: "No new damage",

    tickets: "Radar or parking tickets you know of?",
    ticketsNote: "Details of the ticket (optional)",
    fullyPaid: "Is the rental fully paid up to today?",
    methods: "Payment methods used",
    methodCash: "Cash",
    methodTwint: "TWINT",
    methodCard: "Credit card",
    methodBank: "Bank transfer",
    paidAmount: "Amount paid (CHF)",
    paidOn: "Paid on",
    duePayment: "Any payment still open?",
    dueAmount: "Open amount (CHF)",
    dueDate: "Will be paid on",
    dueMethod: "Payment method",
    // Day, month, year, as across the whole protocol.
    datePlaceholder: "DD.MM.YYYY",
    deposit: "Deposit to be paid back to you?",

    yes: "Yes",
    no: "No",
    optional: "(optional)",
    renterSignature: "Renter's signature",
    ownerSignature: "Owner's signature",
    returnedAt: "Place, date and time of return",
    returnedAtHint:
      "If the car came back earlier, change the date and time.",
    changeReturnDate: "Change return date",
    useCurrentTime: "Use the current time",
    notes: "Notes",
    emailHint: "We will send your confirmation to this address.",
    submit: "Complete return",

    result: {
      successTitle: "Return submitted",
      successBody:
        "The signed return report has been sent to you and to {company}.",
      partialTitle: "Report sent to {company}",
      partialBody:
        "Your copy could not be delivered. Please download the report here.",
      offlineTitle: "Report created",
      offlineBody:
        "Email delivery is currently unavailable. Please download the report and send it to {company}.",
      referenceNumber: "Return no.",
    },

    pdf: {
      title: "RETURN REPORT – VEHICLE RETURN",
      returnNumber: "Return no.",
      mileage: "Mileage at return",
      mileagePickup: "Mileage at handover",
      drivenKm: "Kilometres driven",
      papers: "Vehicle registration document in the glovebox",
      key: "Car key returned",
      bolt: "Car removed from the Bolt app",
      clean: "Cleanliness",
      damages: "New damage",
      damagesNone: "No new damage reported",
      tickets: "Known radar/parking tickets",
      ticketsNote: "Ticket details",
      fullyPaid: "Rental fully paid up to today",
      methods: "Payment methods",
      paidAmount: "Amount paid",
      paidOn: "Paid on",
      duePayment: "Outstanding payment",
      dueAmount: "Open amount",
      dueDate: "Will be paid on",
      dueMethod: "Payment method",
      deposit: "Deposit to be paid back",
      returnedAt: "Vehicle returned on",
      notes: "Notes",
      signatureSection: "Signatures",
      renterSignature: "Renter's signature",
      ownerSignature: "Owner's signature",
    },

    email: {
      officeSubject: "Vehicle return",
      customerSubject: "Your return confirmation – {company}",
      customerHello: "Hello",
      customerBody: "Please find your signed return report attached.",
    },
  },

  manage: {
    heading: "Your rental",
    intro: "Please let us know how you would like to proceed.",
    vehicle: "Vehicle",
    plate: "Licence plate no.",
    endsAt: "Agreed return",
    returnHeading: "Return the car",
    returnBody: "We will note the return and contact you to arrange the handover.",
    returnCta: "I will return the car",
    returnDone: "Thank you — we have noted your return and will be in touch.",
    extendHeading: "Extend the rental",
    extendBody: "Choose how many more weeks you would like.",
    extendWeeks: "Additional weeks",
    extendPrice: "Additional amount",
    extendNewEnd: "New return date",
    extendCta: "Extend",
    extendDone: "Your rental has been extended. The confirmation is on its way.",
    payNow: "Pay now",
    working: "Working …",
    failed: "That did not work. Please call us.",
    unusableTitle: "Link no longer valid",
    unusableBody: "This link has already been used or has expired. Please call us or reply to our email and we will send a new one.",
    notExtendable: "This rental cannot be extended online. Please call us.",
    tooManyWeeks: "For a longer extension, please give us a call.",
  },
  fines: {
    heading: "Paid the fine?",
    intro: "Please upload a screenshot or the confirmation of your payment. We check it and mark the fine as paid.",
    vehicle: "Vehicle",
    when: "Date",
    amount: "Amount",
    issuer: "Issued by",
    number: "Number",
    file: "Screenshot or PDF of the payment",
    fileHint: "It should show the amount and the reference number.",
    paidOn: "Paid on (optional)",
    submit: "Confirm payment",
    working: "Checking …",
    verified: "Thank you — your payment is confirmed.",
    pending: "Thank you — we have received your confirmation and will check it. We will be in touch if anything is missing.",
    unreadable: "We could not read the amount or the reference on the image. Please upload a clearer screenshot.",
    tooLarge: "The file is too large (max. 4 MB).",
    wrongType: "Please upload an image (JPG, PNG) or a PDF.",
    failed: "That did not work. Please try again or call us.",
    unusableTitle: "This link no longer works",
    unusableBody: "This fine has already been dealt with, or the link has expired. If you have questions, please call us or reply to our email.",
  },
  errors: {
    identityCheck: "Please confirm the originals were checked.",
    required: "Required",
    email: "Please enter a valid email address.",
    mileage: "Please enter the mileage as a whole number up to 2,000,000.",
    birthDate: "Please enter a valid date of birth.",
    minor: "The renter must be at least 18 years old.",
    vehicle: "Please select a vehicle.",
    country: "Please select a country.",
    portraitPhoto: "Please take a personal photo.",
    idFrontPhoto: "Please photograph the front of your ID.",
    idBackPhoto: "Please photograph the back of your ID.",
    licenceFrontPhoto: "Please photograph the front of your driving licence.",
    licenceBackPhoto: "Please photograph the back of your driving licence.",
    signature: "Please sign.",
    gtc: "Please accept the GTC.",
    confirm: "Please confirm both points on Art. 15.1 and 15.5 of the GTC.",
    paymentMethod: "Please select at least one payment method.",
    dueDate: "Please choose a date.",
    amount: "Please enter a valid amount.",
    mileageBelowPickup:
      "The mileage at return cannot be lower than at handover. Please check both readings.",
    dateNotFuture: "The date cannot be in the future.",
    returnTime: "Please enter the date and time of the return.",
    returnInFuture: "The return cannot be in the future.",
    returnBeforeStart: "The return cannot be before the pickup.",
    dateNotPast: "The date cannot be in the past.",
    imageRead: "The image could not be read. Please take it again.",
    fileRead:
      "The file could not be read. Please choose a different file or take a photo.",
    fileTooLarge:
      "The file is too large or has too many pages. Please choose a smaller file or a photo.",
    tooLarge:
      "The photos are too large. Please retake them with less detail.",
    sendFailed: "The contract could not be sent. Please download it.",
    deposit: "Please enter a valid deposit, or 0.",
    paidBy: "Please choose how the rental is paid.",
    totalWeeks: "Please give the number of weeks (1 to 104).",
    startAt: "Please give a valid start.",
    endAt: "Please give a valid end.",
    endBeforeStart: "The end must be after the start.",
  },

  pdf: {
    documentsOnFileTitle: "Identity documents",
    documentsOnFileBody:
      "ID and driving licence copies are on file from contract {contract} of {signed}.",
    documentsOnFileChecked:
      "The originals were checked at handover: office, {checked}.",
    title: "RENTAL CONTRACT – VEHICLE HANDOVER",
    lessor: "Lessor",
    contractNumber: "Contract no.",
    issued: "Issued",
    vehicleSection: "Vehicle",
    model: "Model",
    plate: "Licence plate no.",
    vin: "Chassis no.",
    mileage: "Mileage at handover",
    fuel: "Fuel level",
    termsSection: "Rental period and price",
    rentalType: "Rental type",
    rentalTypeWeekly: "Business – weekly / monthly",
    rentalTypeFixed: "Tourism – daily rent",
    rentalStart: "Start of rental",
    rentalEnd: "Agreed return",
    rentalWeeks: "Number of weeks",
    weeklyAmount: "Weekly price",
    dailyAmount: "Price per day",
    rentalDays: "Number of days",
    totalAmount: "Total price",
    deposit: "Deposit",
    paidBy: "Paid by",
    currency: "CHF",
    customerSection: "Renter",
    lastName: "Family name",
    firstName: "First name",
    birthDate: "Date of birth",
    address: "Address",
    mobile: "Mobile no.",
    email: "Email",
    conditionSection: "Vehicle condition at handover",
    damage: "Pre-existing damage",
    damageNone: "No visible damage reported",
    conditionPhoto: "Condition photo",
    documentsSection: "Identity documents",
    portraitPhoto: "Personal photo",
    idFrontPhoto: "ID card / passport – front",
    idBackPhoto: "ID card / passport – back",
    licenceFrontPhoto: "Driving licence – front",
    licenceBackPhoto: "Driving licence – back",
    gtcSection: "Acceptance of the GTC",
    gtcAccepted:
      "The renter has read and accepted the General Terms and Conditions.",
    gtcVersion: "Version",
    gtcLanguage: "Language",
    acceptedAt: "Accepted at",
    signatureSection: "Renter's signature",
    signedBy: "Name in block capitals",
    placeAndDate: "Place, date, time",
    appendixTitle: "Appendix: General Terms and Conditions",
    page: "Page",
    of: "of",
    km: "km",
  },

  email: {
    officeSubject: "New rental contract",
    customerSubject: "Your rental contract – {company}",
    customerHello: "Hello",
    customerBody: "Please find your signed rental contract attached.",
    customerPayment: "Pay by credit card:",
    customerPaymentTwint: "Pay by TWINT:",
    customerSignature: "Kind regards\n{company}",
  },
};

export const RENTAL_LABELS = { de, en } as const;

export type RentalLabels = typeof de;

/**
 * How a payment method reads, on the pickup's terms as on the return form —
 * one set of names, kept with the return form where they began.
 */
export function paymentMethodName(
  L: RentalLabels,
  method: PaymentMethod
): string {
  const names: Record<PaymentMethod, string> = {
    cash: L.ret.methodCash,
    twint: L.ret.methodTwint,
    card: L.ret.methodCard,
    bank: L.ret.methodBank,
  };
  return names[method];
}

export function labelsFor(lang: RentalLanguage): RentalLabels {
  return RENTAL_LABELS[lang];
}

/**
 * The sentence above the payment buttons names only the ways the company
 * offers (multi-company phase B): a partner with only a card link must not
 * promise TWINT.
 */
const PAY_HINT_ONE_WAY = {
  de: {
    card: "Sie können die Miete direkt und sicher per Kreditkarte bezahlen.",
    twint: "Sie können die Miete direkt und sicher per TWINT bezahlen.",
  },
  en: {
    card: "You can pay the rental securely by credit card right away.",
    twint: "You can pay the rental securely by TWINT right away.",
  },
} as const;

export function payHintFor(
  language: RentalLanguage,
  result: { payHint: string },
  links: { paymentUrl: string | null; twintUrl: string | null }
): string {
  if (links.paymentUrl && links.twintUrl) return result.payHint;
  return PAY_HINT_ONE_WAY[language][links.twintUrl ? "twint" : "card"];
}

/**
 * A partner's pickup page with no free car (multi-company phase C,
 * 16.11.2026). ZURIAUTO's page offers its waiting list here; that list is
 * ZURIAUTO's, so a partner's renter is sent to the partner instead. Kept
 * outside the labels so ZURIAUTO's wording cannot move.
 */
const NO_CAR_PARTNER = {
  de: "Gerade ist kein Fahrzeug frei. Bitte wenden Sie sich direkt an {brand}.",
  en: "No vehicle is free right now. Please contact {brand} directly.",
} as const;

export function noCarForPartner(language: RentalLanguage, brandName: string): string {
  return NO_CAR_PARTNER[language].replace("{brand}", brandName);
}
