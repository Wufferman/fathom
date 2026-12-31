# Phishing training

Sends mails that look fake on purpose to the people in Fathom, shows those who click what gave the mail away, and gives
everyone a place to report suspicious mail. It is a module of its own (`phishing`): enable it in **Admin → Modules**.

## Before the first round

1. Set the mail server and Fathom's address up in **Admin → Mail**, and send yourself a test.
2. Let the mails through. Mail filters are there to stop mail like this, so allow the server Fathom sends through (by its
   address, not by something in the mail, which an attacker can copy). Mails with links are also often opened by a
   program that checks them.
3. Tell your colleagues that training mails can happen, without saying when, and check your rules on staff agreements
   and data protection. Clicks and reports are personal data while names are kept.

## A round

**Controls → Phishing training → New training mail.** Pick a ready-made mail (English or Danish, from easy to hard) or
write one, choose who gets it and over how many days, and look at the preview. Nothing is sent until you press Start.

- **Who:** everyone, people with a role, or people you choose. Only people with an active account in Fathom: addresses
  cannot be typed in.
- **When:** at random moments between 8 and 16 on working days, in the server's time (`TZ`).
- **Sender:** any name, but an address at the domain Fathom normally sends from, or below it.
- **Look:** design the mail with a toolbar (headings, colours, lists, links and buttons), or paste HTML with its styling in
  `style` attributes. Two layouts, an ordinary mail and a notice with a button, lay the text out for you.
- **Plain text:** every mail also carries a plain-text version for mail programs that show no styling. It is written from
  the styled mail, or by you.
- **What is left out:** pictures, scripts, `<style>` blocks, forms and fields. Every link goes to the training page,
  whatever address it had, so a mail copied from a real phishing attempt becomes harmless.
- **Warning signs:** the words that should make people stop, and why. People see them afterwards.

The link goes to a page that asks people to press Continue, and only then counts the click, so a program that checks
links does not count. The page then says that it was a training mail and marks the signs. It never asks for a password.

A round ends 7 days after its last mail (or when you end it). With the Training module enabled it then becomes a training
session with a record for each person who took part, without who clicked.

## Reporting mail

**Incidents & CVEs → Report a suspicious mail** is open to everyone who can sign in. A training mail is recognised by its
link or subject. Anything else becomes an incident in the category phishing, or a task when Incidents is not enabled.

## Who sees what

| Permission         | Who has it                    | What                                                                        |
| ------------------ | ----------------------------- | --------------------------------------------------------------------------- |
| `phishing.read`    | everyone who can read         | Totals of finished rounds that reached at least 5 people                    |
| `phishing.results` | administrators, ISMS managers | All rounds, also while they run                                             |
| `phishing.names`   | administrators, ISMS managers | Who clicked and who reported. Each look is in the audit log                 |
| `admin.phishing`   | administrators                | Prepare, start, end and delete rounds. Each start and end is in the log too |

Names are forgotten 90 days after a round ends; the totals stay. Change that and the 7 days in the module's settings
(`namesKeptDays`, `openDays`). A backup holds the names for as long as you keep the backup.
