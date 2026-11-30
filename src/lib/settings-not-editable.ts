/**
 * Settings plan, step 9 (Nov 30, 2026): every place whose words or switches cannot be changed from Settings yet, in
 * plain English, shown in the "Not editable yet" box on the Settings page. Remove a line when its part is built.
 */
export const NOT_EDITABLE_YET: { area: string; what: string; why?: string }[] = [
  { area: "Call log", what: "The phone menu names on each call's journey (for example \"Key 1, Extension 3\").", why: "Waiting for your OK on the menu names list first." },
  { area: "Voicemail, Campaigns, Compliance", what: "The words on these pages and their limits.", why: "The voicemail password limits (3 wrong tries, then locked 15 minutes) stay fixed on purpose: they stop someone guessing a password." },
  { area: "New booking", what: "The labels and buttons of the booking form, and the size of the \"still free\" number.", why: "Payment choices, item photos and the longest hold are already on Settings." },
  { area: "Calendar", what: "Which week lengths are offered (1, 2, 4 or 5 weeks) and a switch for the 5-weeks view.", why: "The Calendar's words are already on Settings > Wording." },
  { area: "Customers", what: "A switch for the directory suggestions on the Customers list." },
  { area: "Deliveries", what: "The driver screen's buttons other than the stage names (for example \"Mark delivered\", \"Report a problem\")." },
  { area: "Staff", what: "A switch for each card on the staff screens." },
  { area: "Website", what: "The lines you dictated exactly (the hero subtitle, the slogan and section copy).", why: "Locked on purpose so nobody changes them by mistake; your question 1 on the settings plan asks if you want them unlocked." },
];
