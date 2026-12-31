import { layOut, type Look } from "./html.js";
import type { MailText } from "./message.js";

/**
 * Ready-made training mails. The senders are made up: never use a real company's name or logo here. Each has its
 * warning signs, which people see afterwards.
 */
export interface Example extends MailText {
  id: string;
  title: string;
  level: "easy" | "medium" | "hard";
}
export type Language = "en" | "da";

const TEXTS: Record<Language, (Omit<Example, "html"> & { look: Look })[]> = {
  en: [
    {
      id: "parcel",
      look: "notice",
      title: "A parcel is waiting",
      level: "easy",
      fromName: "Parcel Express Notice",
      subject: "Your parcel could NOT be delivered",
      body: `Dear customer,

We tried to deliver your parcel today, but a fee of 1.95 is missing.

If it is not paid within 12 hours, your parcel is sent back.

[Pay the fee and get your parcel](link)

Parcel Express`,
      signs: [
        {
          quote: "Parcel Express Notice",
          why: "The name says a parcel company, but the address is not one's.",
        },
        { quote: "Dear customer", why: "They do not know your name. A company you ordered from does." },
        { quote: "within 12 hours", why: "A short deadline is there to stop you from thinking." },
        { quote: "a fee of 1.95", why: "A small amount feels harmless, but they are after your card." },
      ],
    },
    {
      id: "password",
      look: "notice",
      title: "Your password expires",
      level: "medium",
      fromName: "IT Support",
      subject: "Your password expires today",
      body: `Hi {{first_name}},

Your password at {{company}} expires today. You lose access to your mail and files at 17:00.

Keep your current password by confirming it here:

[Keep my password](link)

Regards
IT Support`,
      signs: [
        { quote: "expires today", why: "Sudden pressure. A real change is announced well ahead." },
        {
          quote: "confirming it here",
          why: "IT never asks for your password, and never by a link in a mail.",
        },
        {
          quote: "IT Support",
          why: "No person's name and no phone number. Call the number you know instead.",
        },
      ],
    },
    {
      id: "document",
      look: "notice",
      title: "A document is shared with you",
      level: "medium",
      fromName: "Document Sharing",
      subject: "A document was shared with you: Salary adjustments {{company}}",
      body: `Hi {{first_name}},

A colleague shared a document with you:

Salary adjustments – confidential.xlsx

[Open the document](link)

The link works for 24 hours.`,
      signs: [
        { quote: "A colleague", why: "It does not say who. A real share has a name you can ask." },
        { quote: "Salary adjustments", why: "It plays on curiosity: would you be sent this by mistake?" },
        {
          quote: "Open the document",
          why: "Point at the link without clicking: the address is not where your documents are.",
        },
      ],
    },
    {
      id: "invoice",
      look: "notice",
      title: "An unpaid invoice",
      level: "medium",
      fromName: "Nordhavn Office Supplies, Accounts",
      subject: "Second reminder: invoice 48213",
      body: `Hello,

We have still not received payment for invoice 48213 from {{company}}.

Please note that our account number has changed. The new one is on the invoice.

[See the invoice](link)

If payment is not made this week, the matter goes to debt collection.

Accounts, Nordhavn Office Supplies`,
      signs: [
        {
          quote: "Second reminder",
          why: "Was there a first one? Check with the person who orders, not in the mail.",
        },
        {
          quote: "our account number has changed",
          why: "The classic fraud. Always call the supplier on a number you already had.",
        },
        { quote: "debt collection", why: "A threat, to make you pay first and ask later." },
      ],
    },
    {
      id: "boss",
      look: "simple",
      title: "A favour for the boss",
      level: "hard",
      fromName: "The management",
      subject: "Quick question",
      body: `Hi {{first_name}},

Are you at your desk? I am in a meeting and cannot talk on the phone.

I need you to look through this before 14:00, and please keep it between us for now:

[Notes for the meeting](link)

Thanks, I appreciate it.

Sent from my phone`,
      signs: [
        {
          quote: "cannot talk on the phone",
          why: "It stops you from checking. That is when you should call.",
        },
        { quote: "keep it between us", why: "Secrecy keeps you from asking a colleague. Ask one." },
        {
          quote: "The management",
          why: "Look at the address, not only at the name: anyone can write a name.",
        },
        { quote: "before 14:00", why: "Hurry, and from someone you would rather not disappoint." },
      ],
    },
  ],
  da: [
    {
      id: "parcel",
      look: "notice",
      title: "En pakke venter",
      level: "easy",
      fromName: "Pakke Ekspres Besked",
      subject: "Din pakke kunne IKKE leveres",
      body: `Kære kunde,

Vi forsøgte at levere din pakke i dag, men der mangler et gebyr på 14,95 kr.

Hvis det ikke er betalt inden for 12 timer, sendes pakken retur.

[Betal gebyret, og få din pakke](link)

Pakke Ekspres`,
      signs: [
        {
          quote: "Pakke Ekspres Besked",
          why: "Navnet siger et pakkefirma, men adressen er ikke et pakkefirmas.",
        },
        { quote: "Kære kunde", why: "De kender ikke dit navn. Det gør et firma, du har handlet hos." },
        { quote: "inden for 12 timer", why: "En kort frist skal få dig til ikke at tænke dig om." },
        {
          quote: "et gebyr på 14,95 kr.",
          why: "Et lille beløb virker harmløst, men de er ude efter dit kort.",
        },
      ],
    },
    {
      id: "password",
      look: "notice",
      title: "Din adgangskode udløber",
      level: "medium",
      fromName: "IT-support",
      subject: "Din adgangskode udløber i dag",
      body: `Hej {{first_name}}

Din adgangskode hos {{company}} udløber i dag. Kl. 17.00 mister du adgangen til mail og filer.

Behold din nuværende adgangskode ved at bekræfte den her:

[Behold min adgangskode](link)

Venlig hilsen
IT-support`,
      signs: [
        { quote: "udløber i dag", why: "Pludseligt pres. En rigtig ændring bliver varslet i god tid." },
        {
          quote: "bekræfte den her",
          why: "IT beder aldrig om din adgangskode, og aldrig gennem et link i en mail.",
        },
        {
          quote: "IT-support",
          why: "Intet navn på en person og intet telefonnummer. Ring til det nummer, du kender.",
        },
      ],
    },
    {
      id: "document",
      look: "notice",
      title: "Et dokument er delt med dig",
      level: "medium",
      fromName: "Dokumentdeling",
      subject: "Et dokument er delt med dig: Lønreguleringer {{company}}",
      body: `Hej {{first_name}}

En kollega har delt et dokument med dig:

Lønreguleringer – fortroligt.xlsx

[Åbn dokumentet](link)

Linket virker i 24 timer.`,
      signs: [
        { quote: "En kollega", why: "Der står ikke hvem. En rigtig deling har et navn, du kan spørge." },
        { quote: "Lønreguleringer", why: "Den spiller på nysgerrighed: ville du få det her ved en fejl?" },
        {
          quote: "Åbn dokumentet",
          why: "Peg på linket uden at klikke: adressen er ikke dér, hvor jeres dokumenter ligger.",
        },
      ],
    },
    {
      id: "invoice",
      look: "notice",
      title: "En ubetalt faktura",
      level: "medium",
      fromName: "Nordhavn Kontorartikler, Bogholderiet",
      subject: "Rykker nr. 2: faktura 48213",
      body: `Hej

Vi har stadig ikke modtaget betaling for faktura 48213 fra {{company}}.

Vær opmærksom på, at vores kontonummer er ændret. Det nye står på fakturaen.

[Se fakturaen](link)

Hvis beløbet ikke er betalt i denne uge, går sagen til inkasso.

Bogholderiet, Nordhavn Kontorartikler`,
      signs: [
        {
          quote: "Rykker nr. 2",
          why: "Var der en nr. 1? Spørg den, der bestiller varerne, og ikke gennem mailen.",
        },
        {
          quote: "vores kontonummer er ændret",
          why: "Den klassiske svindel. Ring altid til leverandøren på et nummer, I havde i forvejen.",
        },
        { quote: "inkasso", why: "En trussel, der skal få dig til at betale først og spørge bagefter." },
      ],
    },
    {
      id: "boss",
      look: "simple",
      title: "En tjeneste for chefen",
      level: "hard",
      fromName: "Ledelsen",
      subject: "Hurtigt spørgsmål",
      body: `Hej {{first_name}}

Sidder du ved din plads? Jeg er i møde og kan ikke tale i telefon.

Jeg har brug for, at du ser det her igennem inden kl. 14, og hold det lige mellem os indtil videre:

[Noter til mødet](link)

Tak, det sætter jeg pris på.

Sendt fra min telefon`,
      signs: [
        {
          quote: "kan ikke tale i telefon",
          why: "Det forhindrer dig i at tjekke. Netop dér skal du ringe.",
        },
        {
          quote: "hold det lige mellem os",
          why: "Hemmelighed holder dig fra at spørge en kollega. Spørg en.",
        },
        { quote: "Ledelsen", why: "Se på adressen og ikke kun navnet: alle kan skrive et navn." },
        { quote: "inden kl. 14", why: "Hastværk, og fra en, du nødigt vil skuffe." },
      ],
    },
  ],
};

const styled = (language: Language): Example[] =>
  TEXTS[language].map(({ look, ...x }) => ({ ...x, html: layOut(x.body, look) }));
export const EXAMPLES: Record<Language, Example[]> = { en: styled("en"), da: styled("da") };
