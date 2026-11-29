# SMS Terms wording after the Nov 29 JOIN rule (for Abraham's yes; not live)

Abraham, Nov 29, 2026, 12:13 AM: JOIN signs up for promotional texts right away (no YES step); START asks YES first.
The live SMS Terms page (`src/app/sms-terms/SmsTermsV3.tsx`, "How to Join Promotional Texts") still says the old rule.
Nothing below is live until Abraham replies yes to the exact words.

**Now (live):**
"You may request our confirmation text by checking the promotional box on our website, pressing a key on our phone line,
asking our team, or texting JOIN to (845) 415-7585. You are enrolled only when you reply YES to that confirmation text
within 24 hours. Your YES reply is your express written consent. Texting JOIN alone does not enroll you."

**Proposed (exact):**
"Texting JOIN to (845) 415-7585 signs you up right away, and your JOIN text is your express written consent. You may also
request our confirmation text by checking the promotional box on our website, pressing a key on our phone line, asking
our team, or texting START to (845) 415-7585. You are then enrolled when you reply YES to that confirmation text within
24 hours, and your YES reply is your express written consent."

## Free setting to change in Twilio (Abraham or Hark)

After a STOP, Twilio itself blocks texts to that number until it texts START. For a JOIN after a STOP to reach the
customer, add JOIN as an opt-in keyword in Twilio: Messaging > Services > (the Hup Up Attractions service) > Opt-Out
Management > Opt-in keywords. Free. Until then, a JOIN after a STOP is recorded and promos are on in our system, but
Twilio refuses the texts (error 21610), and our 21610 rule then records a STOP again.
