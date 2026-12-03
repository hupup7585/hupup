# Guide: Safety and System Switches (Other Section, Phase 1)

Phase 1 item O64 (Website-First p10 "guides"). Every switch below is in Admin > All Settings, is the Owner's to change,
and starts off (or blank), which is exactly how the system works today. Turning one on changes only what its line says.

## In an emergency
| Switch | What it does | When to use |
| --- | --- | --- |
| Emergency pause: stop all texts and emails now | Nothing is texted or emailed; sign-in codes still go. Each stop is logged; nothing is sent later by itself. | A wrong campaign, a job sending by mistake, a suspected leak. |
| Sign Out {name} Everywhere / Sign Out Everyone Else (Staff page) | Ends sign-ins at once. | A lost phone, a staff member leaving. |
| Clear {name}'s App (Staff page) | Removes a person's authenticator app. | They lost their phone and recovery codes. |

## Sign-in and access
| Switch | What it does |
| --- | --- |
| Sign-in: ask for an authenticator-app code | After the password or texted code, a 6-digit code from a phone app. Choices: Owner, Owner and Secretary, or Everyone. Only people who set it up on My Account are asked; nobody is locked out. Vercel SECOND_STEP_OFF=1 turns it off at once. |
| Admin: the Secretary may use Admin only from these internet addresses | For example the office connection. The Owner and drivers are never limited. Vercel IP_LIST_OFF=1 turns it off at once. |
| Staff page: show when each person last used Admin | To the nearest 5 minutes. |
| New-device email to the staff member | They are told when their account signs in on a new device. |

## Texts and emails
| Switch | What it does |
| --- | --- |
| Emails: send every email only to this test address | For testing: every email goes there, its subject naming who it was for. Sign-in codes still go to the person. |
| Do not send the same message to the same person again within (minutes) | Stops exact repeats (a double click, a job run twice). |
| Emails: skip addresses that bounced or marked us as spam | Until cleared in System Status. |
| Preview site: never send real texts or emails | Only on preview builds, never on the live site. |
| Texting consent: download one number's consent records | One file for a carrier or legal question. |

## System Status
| Switch | What it shows |
| --- | --- |
| Run Again button on a failed timed job | Runs it now (safe jobs only). Pausing a job is in System Status > Jobs. |
| Database size and largest tables | Against the free 1 GB, red from 70%. |
| Connections | Which services have their keys set (never a key). |
| Email domain check | SPF, DKIM and DMARC. |
| Email me when the website stops answering | From the free Cloudflare scheduler. |
| Weather alert on booked days | Serious National Weather Service alerts, emailed to you. |

## Backups
| Switch | What it does |
| --- | --- |
| Backups: how often | Weekly on your backup day (today) or daily; never on Shabbos or Yom Tov. |
| Backups: check each backup right after it is made | Reads it back and compares every table; a bad file is never sent. |

More: `incident-plan.md`, `outage-guide.md`, `backup-and-restore.md`, `services-and-costs.md`, `data-retention.md`.
