# Settings Keys

Generated from the code by `npx tsx scripts/handover-docs.ts` (do not edit by hand). Every setting by its key, names only: the values live in the database and are changed in Admin (All Settings, or the setting's own page), where each has its history and Undo. Secret keys are never listed.

2065 keys.

| Key | Admin label | Group | Changed in |
| --- | --- | --- | --- |
| accessoryNeeds | Accessories Each Item Needs (Item Number: Accessory Item Number and How Many per Unit) | Bookings | All Settings |
| accessoryStockCheck | Accessories Are Limited Stock (a Booking Needs Its Accessories Free) | Bookings | All Settings |
| achirdWholeLine | Whole lines from recorded pieces | Phone: voice | its own page |
| addedFees | Added fees (list) | Offers and discounts | its own page |
| addedFeesAutomatic | Added Fees for Every Order or Between Two Dates | Payments | All Settings |
| addOfferSaysPrice | Add Offers Say the Price | Phone: booking | All Settings |
| addressRecheckEarlyForMinutes | Address re-check: first period (minutes) | Delivery | its own page |
| addressRecheckEarlyMinutes | Address re-check every (minutes) at first | Delivery | its own page |
| addressRecheckLaterMinutes | Address re-check every (minutes) after that | Delivery | its own page |
| addressTriesBeforeMenu | Address tries before going back to the address menu | Phone: menus | All Settings |
| adminAutosaveOn | Admin: keep what is typed in long forms if the page reloads (autosave) | System | All Settings |
| adminCallTransferOn | Move a Call to Another Line (Calls on the Line) | Phone: call log | All Settings |
| adminExportExcelOn | Admin downloads: Download Excel button on All Orders | Admin | All Settings |
| adminExportSheetsOn | Admin downloads: Google Sheets buttons on Reports | Admin | All Settings |
| adminIpAllowList | Admin: the Secretary may use Admin only from these internet addresses (one per line; blank = anywhere) | System | All Settings |
| adminLinkHoldMinutes | Payment Link Hold: Admin New Booking (Minutes) | Payments | All Settings |
| afterLastTry | After the Last Card Try on the Phone | Payments | All Settings |
| afterSaleReferralChannel | After-Sale Messages: Referral Invitation: by Email, Text or Both | Texts and emails | All Settings |
| afterSaleReferralDaysAfter | After-Sale Messages: Referral Invitation: Days After Pickup | Texts and emails | All Settings |
| afterSaleReferralMessageWords | After-Sale Referral Invitation: Words (Approved) | Customer words | its own page |
| afterSaleReferralMessageWordsDraft | After-Sale Referral Invitation: Words (Draft) | Customer words | its own page |
| afterSaleReferralOn | After-Sale Messages: Send the Referral Invitation | Texts and emails | All Settings |
| afterSaleReferralSubjectWords | After-Sale Referral Invitation: Email Subject (Approved) | Customer words | its own page |
| afterSaleReferralSubjectWordsDraft | After-Sale Referral Invitation: Email Subject (Draft) | Customer words | its own page |
| afterSaleSurveyChannel | After-Sale Messages: Survey Message: by Email, Text or Both | Texts and emails | All Settings |
| afterSaleSurveyDaysAfter | After-Sale Messages: Survey Message: Days After Pickup | Texts and emails | All Settings |
| afterSaleSurveyLink | After-Sale Messages: Survey Link (Put {link} in the Words) | Texts and emails | All Settings |
| afterSaleSurveyMessageWords | After-Sale Survey Message: Words (Approved) | Customer words | its own page |
| afterSaleSurveyMessageWordsDraft | After-Sale Survey Message: Words (Draft) | Customer words | its own page |
| afterSaleSurveyOn | After-Sale Messages: Send the Survey Message | Texts and emails | All Settings |
| afterSaleSurveySubjectWords | After-Sale Survey Message: Email Subject (Approved) | Customer words | its own page |
| afterSaleSurveySubjectWordsDraft | After-Sale Survey Message: Email Subject (Draft) | Customer words | its own page |
| afterSaleUpsellChannel | After-Sale Messages: Add-On Suggestion: by Email, Text or Both | Texts and emails | All Settings |
| afterSaleUpsellDaysAfter | After-Sale Messages: Add-On Suggestion: Days After the Booking | Texts and emails | All Settings |
| afterSaleUpsellMessageWords | After-Sale Add-On Suggestion: Words (Approved) | Customer words | its own page |
| afterSaleUpsellMessageWordsDraft | After-Sale Add-On Suggestion: Words (Draft) | Customer words | its own page |
| afterSaleUpsellOn | After-Sale Messages: Send the Add-On Suggestion | Texts and emails | All Settings |
| afterSaleUpsellSubjectWords | After-Sale Add-On Suggestion: Email Subject (Approved) | Customer words | its own page |
| afterSaleUpsellSubjectWordsDraft | After-Sale Add-On Suggestion: Email Subject (Draft) | Customer words | its own page |
| alertNamesFirstFirst | Names in Alerts First Name First | Texts and emails | All Settings |
| allowLetsInPrompts | Allow "Let's" in Phone Lines | Phone: voice | All Settings |
| amendmentPdfOn | Order page: Changes After Booking with a PDF of every Edit Order change | Payments | All Settings |
| apiOfflineSyncOn | Staff App: a Resent Change Counts Once and Never Overwrites a Later Office Change | System | All Settings |
| apiV1On | Staff App Connection (Staff Keys Only; Read Only Plus Delivery Stop Steps) | System | All Settings |
| askBeforeMoveCustomer | Edit Order: ask before moving a booking to another customer | Bookings | All Settings |
| askBeforeRevive | Ask Before Reviving a Cancelled Order Paid in Cash | Payments | All Settings |
| assignedRingSeconds | Known Caller: Seconds Their Phone Rings First | Phone: ringing | All Settings |
| assignedStaffList | Known Caller: Staff Member by Hand (Customer Phone \| Staff Phone) | Phone: ringing | All Settings |
| assignedStaffRoute | Known Caller: Their Own Staff Member Rings First | Phone: ringing | All Settings |
| attractionMenuWordsMode | Key 2 and key 6: a changed attraction list (as_today = once the menu words say it, none = added attractions never offered, draft_voice = suggested words in the computer voice until recorded, approved_only = only once recorded) | Phone: menus | All Settings |
| authAppOn | Sign-In: Authenticator App for the Owner and the Secretary | System | All Settings |
| autoCheckInDays | Orders: Check-in After the Event, Days After the Pickup Day | Orders | All Settings |
| autoCheckInMarkOn | Orders: Check-in After the Event Marks Them Picked Up | Orders | All Settings |
| autoCheckInOn | Orders: Check-in After the Event List | Orders | All Settings |
| autoFeesOn | Automatic added fees: add Every Order and Between Two Dates fees to new bookings | Payments | All Settings |
| automationListOn | Automations list (every job: schedule, on or off, last run, failures) | System | All Settings |
| autoReplyTestWindow | Text auto-replies while texts go to test numbers only: test numbers only (today) or send to everyone who asked | Texts and emails | All Settings |
| backupCheckOn | Backups: check each backup right after it is made | System | All Settings |
| backupFilesOn | Backups: back up the files too (receipts, certificates, catalog files, pictures, inbox attachments; kept in storage) | Backups | All Settings |
| backupHowOften | Backups: how often (weekly = today, daily) | System | All Settings |
| backupKeepWeeks | Backups: keep the weekly backup in storage for this many weeks (blank = email only) | Backups | All Settings |
| backupLockOn | Backups: lock backups with a password (BACKUP_PASSWORD on the API Keys page) | Backups | All Settings |
| backupWeekday | Weekly backup day | System | its own page |
| blockedCallers | Blocked callers | Phone: ringing | its own page |
| blockPickupDay | Pickup Day Counts as Booked | Bookings | All Settings |
| bookingAlertPhones | New Booking Texts: More Staff Phones (Costs Money per Text) | Phone: call log | All Settings |
| bookingsRangeOn | Bookings by Date: Date Range, Print and Download CSV | Bookings | All Settings |
| bookOpeningCashCents | Book Opening Cash Cents | Bookkeeping | its own page |
| bookOpeningDate | Book Opening Date | Bookkeeping | its own page |
| bookReminderDays | Book Reminder Days | Bookkeeping | its own page |
| books1099AccountantOk | Bookkeeping: the accountant said OK to the 1099 amount | Bookkeeping | its own page |
| books1099Cents | Bookkeeping: 1099 amount (cents; empty = the law's) | Bookkeeping | its own page |
| booksAccountingSync | Bookkeeping: accounting sync preview | Bookkeeping | its own page |
| booksAccountPanel | Bookkeeping: customer account panel | Bookkeeping | its own page |
| booksAgingDays | Bookkeeping: aging days (where each days-late group ends) | Bookkeeping | its own page |
| booksAlertsDays | Bookkeeping: days back the Owner's alerts look | Bookkeeping | its own page |
| booksAlertsEmail | Bookkeeping: email the Owner's Books alerts | Bookkeeping | its own page |
| booksAlertsOver | Bookkeeping: alert amount | Bookkeeping | its own page |
| booksBackupPlan | Bookkeeping: backup plan (RPO and RTO) | Bookkeeping | its own page |
| booksBankBalance | Bookkeeping: bank balance from your statement | Bookkeeping | its own page |
| booksBankFeed | Bookkeeping: bank feed | Bookkeeping | its own page |
| booksBankFileDetails | Bookkeeping: bank file details | Bookkeeping | its own page |
| booksBankFileTypes | Bookkeeping: bank file types | Bookkeeping | its own page |
| booksBankLineTools | Bookkeeping: bank line tools | Bookkeeping | its own page |
| booksBankMatchDays | Bookkeeping: bank match days | Bookkeeping | its own page |
| booksBillApprovalOver | Bookkeeping: bills needing the Owner's OK | Bookkeeping | its own page |
| booksBillLines | Bookkeeping: bill lines | Bookkeeping | its own page |
| booksBookkeeperRole | Bookkeeping: ready-made Bookkeeper role | Bookkeeping | its own page |
| booksBudget | Bookkeeping: monthly budget | Bookkeeping | its own page |
| booksBusinessAddress | Bookkeeping: business address for reports | Bookkeeping | its own page |
| booksBusinessReports | Bookkeeping: repeat customers, quote conversion and item utilization reports | Bookkeeping | its own page |
| booksByItemOrder | Bookkeeping: by item order | Bookkeeping | its own page |
| booksCancelFeeTax | Bookkeeping: sales tax on a kept cancellation fee | Bookkeeping | its own page |
| booksCashByStaff | Bookkeeping: cash by staff | Bookkeeping | its own page |
| booksCashCount | Bookkeeping: end-of-day cash count | Bookkeeping | its own page |
| booksCashCushion | Bookkeeping: cash cushion | Bookkeeping | its own page |
| booksChargebackCases | Bookkeeping: chargeback cases | Bookkeeping | its own page |
| booksChargebackEvidence | Bookkeeping: chargeback proof checklist | Bookkeeping | its own page |
| booksChargebackRemindDays | Bookkeeping: days before a chargeback deadline to remind | Bookkeeping | its own page |
| booksChartLock | Bookkeeping: chart and opening cash after the accountant approves | Bookkeeping | its own page |
| booksCloseChecklist | Bookkeeping: month close checklist | Bookkeeping | its own page |
| booksCommissions | Bookkeeping: commissions | Bookkeeping | its own page |
| booksConfirmAgain | Bookkeeping: confirm again before reopening | Bookkeeping | its own page |
| booksContractorSplit | Bookkeeping: contractor split by item | Bookkeeping | its own page |
| booksContractRemindDays | Bookkeeping: days before a vendor contract ends to show it | Bookkeeping | its own page |
| booksCorrectionDate | Bookkeeping: corrections may use the original date | Bookkeeping | its own page |
| booksCostPackets | Bookkeeping: cost approval packets | Bookkeeping | its own page |
| booksCostScenarios | Bookkeeping: cost packet order counts | Bookkeeping | its own page |
| booksCountyTowns | Bookkeeping: towns added to the sales tax county list | Bookkeeping | its own page |
| booksCountyTownsAll | Bookkeeping: towns and their counties (the whole list) | Bookkeeping | its own page |
| booksCustomerGroups | Bookkeeping: customer groups | Bookkeeping | its own page |
| booksDailyReconInvoices | Bookkeeping: invoices in the daily reconciliation | Bookkeeping | its own page |
| booksDba | Bookkeeping: doing business as | Bookkeeping | its own page |
| booksDepositCategory | Bookkeeping: deposits in the books | Bookkeeping | its own page |
| booksDepositLateDays | Bookkeeping: days before an unmatched bank deposit is listed | Bookkeeping | its own page |
| booksDepositRecognition | Bookkeeping: deposits for future events | Bookkeeping | its own page |
| booksDisasterExport | Bookkeeping: full books export | Bookkeeping | its own page |
| booksDocCategories | Bookkeeping: document expense categories | Bookkeeping | its own page |
| booksDocCustomFields | Bookkeeping: document custom fields | Bookkeeping | its own page |
| booksDocDescriptions | Bookkeeping: document line details | Bookkeeping | its own page |
| booksDocEventInfo | Bookkeeping: guest count and event type on documents | Bookkeeping | its own page |
| booksDocItemPhotos | Bookkeeping: item photos on documents | Bookkeeping | its own page |
| booksDocLanguage | Bookkeeping: document language | Bookkeeping | its own page |
| booksDocNamedTerms | Bookkeeping: named payment terms on invoices | Bookkeeping | its own page |
| booksDocPriceQty | Bookkeeping: document prices and quantities | Bookkeeping | its own page |
| booksDocSender | Bookkeeping: who made the document | Bookkeeping | its own page |
| booksDocWordsApproved | Bookkeeping: document words approved by Abraham | Bookkeeping | its own page |
| booksDuplicateBills | Bookkeeping: duplicate bill check | Bookkeeping | its own page |
| booksDuplicateDays | Bookkeeping: days apart for a possible duplicate bill or invoice | Bookkeeping | its own page |
| booksDuplicatePayDays | Bookkeeping: days apart for a possible duplicate payment | Bookkeeping | its own page |
| booksEntryKinds | Bookkeeping: entry types | Bookkeeping | its own page |
| booksEntryStatus | Bookkeeping: entry status column | Bookkeeping | its own page |
| booksEquipmentConditions | Bookkeeping: equipment condition choices | Bookkeeping | its own page |
| booksEquipmentDetails | Bookkeeping: equipment details | Bookkeeping | its own page |
| booksEstimatedTax | Bookkeeping: estimated tax reminders | Bookkeeping | its own page |
| booksExemptRemindDays | Bookkeeping: days ahead to check exempt certificates | Bookkeeping | its own page |
| booksExemptReview | Bookkeeping: exempt certificate check | Bookkeeping | its own page |
| booksExpectedWindow | Bookkeeping: money expected window | Bookkeeping | its own page |
| booksExtraKinds | Bookkeeping: the Owner's own entry types | Bookkeeping | its own page |
| booksFilesBackup | Bookkeeping: back up the Books files | Bookkeeping | its own page |
| booksFreeToSpendDays | Bookkeeping: days of bills taken off Free to Spend | Bookkeeping | its own page |
| booksGiftCards | Bookkeeping: gift cards and sales tax | Bookkeeping | its own page |
| booksGiftSoldFrom | Bookkeeping: where gift cards sold are counted from | Bookkeeping | its own page |
| booksGoals | Bookkeeping: monthly goals | Bookkeeping | its own page |
| booksGovHolidays | Bookkeeping: government holidays for due dates | Bookkeeping | its own page |
| booksHealthCheck | Bookkeeping: books check | Bookkeeping | its own page |
| booksImportUndo | Bookkeeping: undo a statement upload | Bookkeeping | its own page |
| booksIncomeByCategory | Bookkeeping: income account by category | Bookkeeping | its own page |
| booksInterestOwnerMoney | Bookkeeping: bank interest and owner money in the sales tax report | Bookkeeping | its own page |
| booksInvoiceFooter | Invoices: footer | Bookkeeping | its own page |
| booksInvoicePrefixes | Bookkeeping: invoice number prefixes | Bookkeeping | its own page |
| booksInvoiceStreet | Invoices: street address line | Bookkeeping | its own page |
| booksInvoiceTermsLine | Invoices: terms line | Bookkeeping | its own page |
| booksInvoiceTracking | Bookkeeping: invoice tracking | Bookkeeping | its own page |
| booksInvoiceYear | Bookkeeping: year in the invoice number | Bookkeeping | its own page |
| booksItemCostCategories | Bookkeeping: item costs by category | Bookkeeping | its own page |
| booksLateFee | Bookkeeping: late fee on overdue invoices | Bookkeeping | its own page |
| booksLegalName | Bookkeeping: business legal name | Bookkeeping | its own page |
| booksLocations | Bookkeeping: business locations | Bookkeeping | its own page |
| booksMatchSuggestions | Bookkeeping: match suggestions | Bookkeeping | its own page |
| booksMilestones | Bookkeeping: payment milestones on an invoice | Bookkeeping | its own page |
| booksMissingOrders | Bookkeeping: orders missing from the books | Bookkeeping | its own page |
| booksMoneyDashboard | Bookkeeping: money dashboard | Bookkeeping | its own page |
| booksMoneyExceptions | Bookkeeping: money exceptions and daily reconciliation | Bookkeeping | its own page |
| booksMoneyGuard | Bookkeeping: money guard | Bookkeeping | its own page |
| booksMonthEndPackage | Bookkeeping: month-end package | Bookkeeping | its own page |
| booksMoveDueDates | Bookkeeping: move due dates off weekends and holidays | Bookkeeping | its own page |
| booksNotSalesCategories | Bookkeeping: categories that are bank interest or owner money | Bookkeeping | its own page |
| booksOptionsAccountantOk | Bookkeeping: Books options the accountant said OK for | Bookkeeping | its own page |
| booksOrderListDue | Bookkeeping: amount due on the order list | Bookkeeping | its own page |
| booksOverpaidExtra | Bookkeeping: money paid above the total | Bookkeeping | its own page |
| booksOverpaymentCustom | Bookkeeping: the accountant's name for overpayments | Bookkeeping | its own page |
| booksOverpaymentName | Bookkeeping: name for money paid above the total | Bookkeeping | its own page |
| booksPaidServices | Bookkeeping: paid services register | Bookkeeping | its own page |
| booksPayback | Bookkeeping: item payback | Bookkeeping | its own page |
| booksPdfAttach | Bookkeeping: attach the document as a PDF | Bookkeeping | its own page |
| booksPhoneCardCustom | Bookkeeping: my own name for card payments by phone | Bookkeeping | its own page |
| booksPhoneCardWord | Bookkeeping: name for card payments by phone | Bookkeeping | its own page |
| booksPlanning | Bookkeeping: budget and cash forecast | Bookkeeping | its own page |
| booksPnlPercent | Bookkeeping: P&L percent of income | Bookkeeping | its own page |
| booksPoExport | Bookkeeping: purchase orders in accounting downloads | Bookkeeping | its own page |
| booksProfitBy | Bookkeeping: profit by customer, channel, staff, offer, season or category | Bookkeeping | its own page |
| booksProtectAccounts | Bookkeeping: protect accounts in use | Bookkeeping | its own page |
| booksQbDiscountLines | Bookkeeping: discounts as their own line in the QuickBooks files | Bookkeeping | its own page |
| booksQuickbooksAccounts | Bookkeeping: QuickBooks account names | Bookkeeping | its own page |
| booksQuoteExpiry | Bookkeeping: quotes expire | Bookkeeping | its own page |
| booksQuoteValidDays | Bookkeeping: days a quote is good for | Bookkeeping | its own page |
| booksReceiptCamera | Bookkeeping: receipt camera | Bookkeeping | its own page |
| booksReceiptOver | Bookkeeping: ask for a receipt over | Bookkeeping | its own page |
| booksReceiptText | Bookkeeping: paste receipt text suggestion | Bookkeeping | its own page |
| booksReconciliation | Bookkeeping: statement reconciliation | Bookkeeping | its own page |
| booksRecords | Bookkeeping: books records | Bookkeeping | its own page |
| booksRefundApproval | Bookkeeping: who approves refunds | Bookkeeping | its own page |
| booksRenewRemindDays | Bookkeeping: days before a policy or permit ends to remind | Bookkeeping | its own page |
| booksReportEmails | Bookkeeping: scheduled report emails | Bookkeeping | its own page |
| booksRestoreTest | Bookkeeping: backup restore test reminder | Bookkeeping | its own page |
| booksRestoreTestedOn | Bookkeeping: last backup restore test day | Bookkeeping | its own page |
| booksRetentionRemove | Bookkeeping: remove old Books files after review | Bookkeeping | its own page |
| booksRetentionYears | Bookkeeping: keep books files for | Bookkeeping | its own page |
| booksReuseExemptCert | Bookkeeping: reuse a customer's exempt certificate | Bookkeeping | its own page |
| booksReview1099 | Bookkeeping: 1099 review | Bookkeeping | its own page |
| booksRptCustomers | Bookkeeping: customers report | Bookkeeping | its own page |
| booksRptExpected | Bookkeeping: money expected report | Bookkeeping | its own page |
| booksRptFeesTips | Bookkeeping: delivery fees and tips report | Bookkeeping | its own page |
| booksRptFulfillment | Bookkeeping: fulfillment download | Bookkeeping | its own page |
| booksRptInventory | Bookkeeping: inventory download | Bookkeeping | its own page |
| booksRptItems | Bookkeeping: items rented report | Bookkeeping | its own page |
| booksRptJobCost | Bookkeeping: profit per event report | Bookkeeping | its own page |
| booksRptKpi | Bookkeeping: business kpis by month | Bookkeeping | its own page |
| booksRptOverdue | Bookkeeping: overdue balances report | Bookkeeping | its own page |
| booksRptOverpaid | Bookkeeping: overpaid bookings report | Bookkeeping | its own page |
| booksRptPay | Bookkeeping: pay by person report | Bookkeeping | its own page |
| booksRptRouteCost | Bookkeeping: delivery day costs report | Bookkeeping | its own page |
| booksRptStaff | Bookkeeping: sales by staff report | Bookkeeping | its own page |
| booksRptTelecom | Bookkeeping: phone and text costs report | Bookkeeping | its own page |
| booksRptTowns | Bookkeeping: top towns report | Bookkeeping | its own page |
| booksRptVendors | Bookkeeping: vendor list download | Bookkeeping | its own page |
| booksRptYearCompare | Bookkeeping: year against year report | Bookkeeping | its own page |
| booksSalesTaxFrequency | Bookkeeping: how often sales tax is filed | Bookkeeping | its own page |
| booksSeasonReport | Bookkeeping: income by season | Bookkeeping | its own page |
| booksSettingsWho | Bookkeeping: who may change the Sola rate and reminders | Bookkeeping | its own page |
| booksSetupHelper | Bookkeeping: books setup helper | Bookkeeping | its own page |
| booksSimpleMode | Bookkeeping: view | Bookkeeping | its own page |
| booksSolaBatchDays | Bookkeeping: days a Sola batch can cover | Bookkeeping | its own page |
| booksSolaFees | Bookkeeping: Sola fees in the books | Bookkeeping | its own page |
| booksSolaMatchTolerance | Bookkeeping: Sola deposit match tolerance | Bookkeeping | its own page |
| booksStaffItemCost | Bookkeeping: staff cost per item | Bookkeeping | its own page |
| booksStatementStyles | Bookkeeping: statement styles | Bookkeeping | its own page |
| booksSupplierCredits | Bookkeeping: supplier credits taken off their bill | Bookkeeping | its own page |
| booksSupplies | Bookkeeping: supplies stock | Bookkeeping | its own page |
| booksTaxAccountantOk | Bookkeeping: the accountant said OK to the sales tax filing | Bookkeeping | its own page |
| booksTaxBasis | Bookkeeping: count sales tax by date paid or rental date | Bookkeeping | its own page |
| booksTaxChecklist | Bookkeeping: sales tax pre-filing checklist | Bookkeeping | its own page |
| booksTaxFilingDetails | Bookkeeping: sales tax filing details | Bookkeeping | its own page |
| booksTaxIds | Bookkeeping: keep tax ID numbers here | Bookkeeping | its own page |
| booksTaxOverrideFlag | Bookkeeping: flag tax overrides | Bookkeeping | its own page |
| booksTaxPeriodEdit | Bookkeeping: sales tax filing period can be changed | Bookkeeping | its own page |
| booksTelecomTwilio | Bookkeeping: phone and text costs from Twilio | Bookkeeping | its own page |
| booksTimeClock | Bookkeeping: time clock | Bookkeeping | its own page |
| booksTimeClockSelf | Bookkeeping: staff clock themselves | Bookkeeping | its own page |
| booksTipSplit | Bookkeeping: tip split | Bookkeeping | its own page |
| booksTrackDeposits | Bookkeeping: track cash and checks until deposited | Bookkeeping | its own page |
| booksUnitValues | Bookkeeping: equipment value and repairs report | Bookkeeping | its own page |
| booksUnitValuesWho | Bookkeeping: who enters equipment values | Bookkeeping | its own page |
| booksUnusualExpense | Bookkeeping: when an expense is unusual | Bookkeeping | its own page |
| booksUsageAlertLevels | Bookkeeping: usage alert levels | Bookkeeping | its own page |
| booksUsageAlerts | Bookkeeping: usage alerts for paid services | Bookkeeping | its own page |
| booksUseTaxCategories | Bookkeeping: use tax categories | Bookkeeping | its own page |
| booksUseTaxRate | Bookkeeping: use tax rate | Bookkeeping | its own page |
| booksVehicleCategories | Bookkeeping: vehicle expense categories | Bookkeeping | its own page |
| booksVendorContracts | Bookkeeping: vendor contracts | Bookkeeping | its own page |
| booksVendorEmails | Bookkeeping: vendor email templates | Bookkeeping | its own page |
| booksWorkerRecords | Bookkeeping: worker records | Bookkeeping | its own page |
| booksYearCloseExtra | Bookkeeping: extra year-end close steps | Bookkeeping | its own page |
| booksYearEndPdf | Bookkeeping: year-end PDF | Bookkeeping | its own page |
| bridgeVoidUnderGuard | Money Guard Also Covers the Admin-Key Sola Void Tool | Payments | All Settings |
| browserAlertsOn | Admin: Browser Pop-Up for New Website Orders | Admin | All Settings |
| budgetAlertsOn | Email me at 50%, 75% and 90% of the free database and email limits (and the text budget) | System | All Settings |
| bugReportOn | Report a Problem: staff can send a problem report from Admin | System | All Settings |
| bulkOrderTextsMax | Messages: group text, the most phone numbers at a time | Texts and emails | All Settings |
| bulkOrderTextsOn | Messages: one text to a group of orders (for example all weekend events; costs texts) | Texts and emails | All Settings |
| businessHotline | Business numbers: the hotline | Phone | its own page |
| calendarCompanyId | Google Calendar sync: the company calendar id | System | All Settings |
| calendarConflictsOn | Calendar: Show Over-Booked Days | Calendar | All Settings |
| calendarDayExtras | Your own days: names and which lines | Hours and calendar | its own page |
| calendarDaysAhead | Google Calendar sync: days ahead | System | All Settings |
| calendarEnabled | Shabbos and Yom Tov closing | Hours and calendar | not changeable |
| calendarHoverParts | Calendar: Hover Details | Calendar | All Settings |
| calendarJobsOn | Calendar: Job Colors per Day | Calendar | All Settings |
| calendarLatitude | Calendar Latitude | Hours and calendar | its own page |
| calendarLongitude | Calendar Longitude | Hours and calendar | its own page |
| calendarMonthView | New Booking Calendar: Whole Months | Bookings | All Settings |
| calendarOverrides | Dates opened or closed by hand | Hours and calendar | its own page |
| calendarRevenueOn | Calendar: Sales per Day | Calendar | All Settings |
| calendarSpansOff | Calendar: week lengths switched off | Orders | its own page |
| calendarStaffOn | Google Calendar sync: also each driver's own calendar | System | All Settings |
| calendarSyncOn | Google Calendar sync: on (deliveries and pickups on the company calendar) | System | All Settings |
| callbackCallerId | Business numbers: number shown when calling a customer back | Phone | its own page |
| callbackVerify | Call-Back Line: Identity Check Before Using the Saved Order | Phone: welcome | All Settings |
| callerIdCheck | Caller Check Before an Existing Order (P36) | Phone: main menu | All Settings |
| callerPopup | Calls on the Line (Caller Pop-Up) | Phone: call log | All Settings |
| callerPopupMinutes | Calls on the Line: Longest Call Shown (Minutes) | Phone: call log | All Settings |
| callEventsKeepDays | Call Journey: Days to Keep Each Step (0 = Keep Forever) | System | All Settings |
| callRecording | Call recording | Phone: ringing | not changeable |
| callRecordingKeepDays | Call Recordings: Days Kept (0 = Keep) | Phone: call log | All Settings |
| callStatsMore | Dashboard: Staff Calls Card | Phone: call log | All Settings |
| callTranscriptionOn | Call Transcription (Costs Money per Minute) | Phone: call log | All Settings |
| campaignFiltersOn | Promotions: Choose Customers by Filters | Texts and promotions | All Settings |
| candleLightingMinutes | Candle Lighting Minutes | Hours and calendar | its own page |
| cardApprovedCountsPaid | Card Approved Counts as Paid in the Balance (Owner's Screens) | Payments | All Settings |
| cardApprovedKeepMinutes | Card Approved: minutes the items stay held while Sola's records are checked | Payments | All Settings |
| cardApprovedMaxPerOrder | Card Approved: Most Sola References per Booking (0 = No Limit) | Payments | All Settings |
| cardApprovedShowPaid | Card Approved: Show the Payment Line as Paid (Staff Screens) | Payments | All Settings |
| cardApprovedShowPaidWho | Card Approved Shown as Paid: For Whom | Payments | All Settings |
| cardApprovedVerifyRef | Card Approved: Only for a Sola Reference Sola Knows (Checked in Sola First) | Payments | All Settings |
| cardHoldOn | Damage Deposit Card Hold | Payments | All Settings |
| cardHoldRelease | Card Hold: When It Is Released | Payments | All Settings |
| cardHoldReleaseDays | Card Hold: Days After the Event | Payments | All Settings |
| cardHoldWords | Card hold card page description (approved) | Payments | its own page |
| cardHoldWordsDraft | Card hold card page description (draft) | Payments | its own page |
| cardRetryNoKey | No Key Twice After the Card Retry Line | Payments | All Settings |
| careBlockOverdue | Equipment Units: block booking a unit when its inspection is overdue | Delivery | All Settings |
| careInspectEveryDays | Equipment Units: inspection due every this many days (0 = off) | Delivery | All Settings |
| careInspectEveryRentals | Equipment Units: inspection due after this many rentals (0 = off) | Delivery | All Settings |
| careRemindersOn | Equipment Units: care reminders (last cleaned, inspected, inspection due) | Delivery | All Settings |
| cartClearConfirmSeconds | Cart Key 4: Seconds to Wait Before Keeping the Cart | Phone: menus | All Settings |
| cartHoldP30 | Phone Cart Hold: Renewed Only by Keys, Warnings Before Release | Phone: menus | All Settings |
| cartKey4Mode | Cart Key 4 (Clear the Cart) | Phone: menus | All Settings |
| cashPerOrderOn | Hide Cash on One Order | Payments | All Settings |
| catalogAutoAttach | Attach the catalog file to the catalog email | Texts and emails | its own page |
| catalogDraftsOn | Catalog: Save as Draft and Publish Draft for items | Catalog | All Settings |
| catalogEmailBodyText | Catalog email words | Texts and emails | its own page |
| catalogEmailSubjectText | Catalog email subject | Texts and emails | its own page |
| catalogGotKeys | Catalog Email Read-Back: Keys | Phone: menus | All Settings |
| catalogHistoryOn | Catalog: change history with Put Back | Catalog | All Settings |
| catalogJoinInvite | Catalog by text: the JOIN invite (none = today, appended, separate, appended_and_order, separate_and_order, after_order) | Texts and emails | All Settings |
| catalogJoinInviteWords | Catalog by text: the JOIN invite words (blank = the approved invite) | Texts and emails | All Settings |
| catalogName | Catalog name (in the email subject) | Texts and emails | its own page |
| catalogOldLinkMode | Old catalog links: open the current catalog (today) or show a notice with the new link | Catalog | All Settings |
| catalogPhotoBgRemoveOn | Catalog photos: remove the background with remove.bg (a paid service: about $9 a month for 40 photos; Off = photos kept as uploaded, today) | Catalog | All Settings |
| catalogPhotoCrop | Catalog photos: cut each new photo to one shape from its middle (off = kept as uploaded, today) | Catalog | All Settings |
| catalogTextItems | Catalog pictures for texts | Texts and emails | its own page |
| catalogTextMaxPictures | Catalog by text: the most pictures sent (blank = all, as today; 1 to 10) | Texts and emails | All Settings |
| catalogTextMissingAt | Last catalog text asked for with no pictures | Texts and emails | not changeable |
| catalogTextMode | Catalog by text: how it is sent (series = today, one_message, first_two, first_text_only, pictures_only, link) | Texts and emails | All Settings |
| catalogTextPicture1 | Catalog text picture 1 | Texts and emails | its own page |
| catalogTextPicture2 | Catalog text picture 2 | Texts and emails | its own page |
| catBadgesOn | Item Tools: Badge on Items | Catalog | All Settings |
| catCollectionsOn | Item Tools: Collections | Catalog | All Settings |
| catExportOn | Item Tools: Download Item List | Catalog | All Settings |
| catGiftCardOn | Item Tools: Gift Card Item Mark | Catalog | All Settings |
| catParentsOn | Item Tools: Parent Categories | Catalog | All Settings |
| catPhotoCropOn | Item Tools: Photo Focus Point and Zoom | Catalog | All Settings |
| catsKey0Cart | Categories Key 0: Always Open the Cart | Phone: menus | All Settings |
| catStaffOnlyOn | Item Tools: Staff Only Items Hidden From the Website | Catalog | All Settings |
| catVideoOn | Item Tools: Video Link per Item | Catalog | All Settings |
| changedTimeSubjectWords | Changed delivery time email subject (approved) | Settings | its own page |
| changedTimeSubjectWordsDraft | Changed delivery time email subject (draft) | Settings | its own page |
| changedTimeTextWords | Changed delivery time message (approved) | Settings | its own page |
| changedTimeTextWordsDraft | Changed delivery time message (draft) | Settings | its own page |
| chargeCardAnyAmountOn | Charge Card Now: Any Amount (Owner Only) | Payments | All Settings |
| chargeCardOwnerOnly | Charge Card Now: Owner Only | Payments | All Settings |
| chartShareOn | Dashboard: Download Charts | Dashboard | All Settings |
| checkoutOrderMode | Checkout Steps: Which May Change Order | Phone: checkout | All Settings |
| checkoutStepOrder | Checkout Steps: Order After the Address | Phone: checkout | All Settings |
| checkUploadsOn | Check each upload automatically (the file loads and has a sensible length; a warning on its slot if not) | Phone: voice | All Settings |
| clickToCallOn | Click-to-Call (Owner Only; Costs Money per Call) | Phone: call log | All Settings |
| clickToCallRingSeconds | Click-to-Call: Seconds the Customer's Phone Rings | Phone: call log | All Settings |
| clickToCallWho | Click-to-Call: Who May Call | Phone: call log | All Settings |
| closeAreasField | Holidays and Calendar: the unused Close-by Areas box (show = labelled Not used now, hide) | Delivery | All Settings |
| closeChanukah | Close Chanukah | Hours and calendar | its own page |
| closeCholHamoed | Close Chol Hamoed | Hours and calendar | its own page |
| closedDayHolidayTimes | Closed day on Chanukah and Chol Hamoed: times each item's day price | Offers and discounts | All Settings |
| closedDayOfferOn | Closed day: offer keeping it from the day before to the day after | Offers and discounts | All Settings |
| closedDayPriceTimes | Closed day kept from the day before to the day after: times each item's day price | Offers and discounts | All Settings |
| closedDayTimesByType | Closed Day Kept From the Day Before: Times by Item Type | Offers | All Settings |
| closedGreetingFallback | Shabbos or Yom Tov while the closed greeting waits for approval | Phone: errors | All Settings |
| closedGreetingSaysDate | Closed greeting says the date too (draft words) | Phone: errors | All Settings |
| closeLagBaomer | Close Lag Baomer | Hours and calendar | its own page |
| closeMinorFasts | Close Minor Fasts | Hours and calendar | its own page |
| closeMutzeShabbos | Close Mutze Shabbos | Hours and calendar | its own page |
| closePurim | Close Purim | Hours and calendar | its own page |
| closeTishaBav | Close Tisha Bav | Hours and calendar | its own page |
| closingLinkOpenAfterMinutes | Shabbos closing line: minutes after that zman the payment link opens | Phone: timing | All Settings |
| closingLinkZman | Shabbos Closing Line: the Zman the Payment Link Opens After | Phone: timing | All Settings |
| codeSwitchOverrides | Switches that were in the code (Features page) | System | its own page |
| combinedBillingOn | Combined Billing Statement | Payments | All Settings |
| combinedSummaryTitle | Statement title (approved) | Payments | its own page |
| combinedSummaryTitleDraft | Statement title (draft) | Payments | its own page |
| combinedUploadApproval | Combined recordings: how Abraham approves uploads (each = one y per file, batch = one y for a listed batch) | Phone: voice | All Settings |
| configCompareOn | All Settings: Compare an Older Version With Now | System | All Settings |
| configDetailedView | All Settings: Detailed View (Setting Names and Where Each Is Read) | System | All Settings |
| configSecretaryReadOnly | All Settings: Secretary Can Look (View Only) | System | All Settings |
| confirmUnpaidNeedsReason | Reason needed to confirm an unpaid order | Bookings | All Settings |
| connectionsPanelOn | System Status: show which outside services are connected | System | All Settings |
| consentEvidenceExport | Texting consent: the Owner can download one number's consent records as a file | Texts and emails | All Settings |
| contractEmailOn | Rental agreement email: button on the order page | Texts and emails | All Settings |
| contractEmailSubjectDraft | Rental agreement email: subject (draft) | Customer words | All Settings |
| contractEmailWordsApproved | Rental agreement email: words approved (only then can it be sent) | Customer words | All Settings |
| contractEmailWordsDraft | Rental agreement email: the words (draft, must include {link}) | Customer words | All Settings |
| correctPaymentAskOwner | Secretary May Correct a Payment with the Owner's Approval | Payments | All Settings |
| couponCodes | Coupon codes, one a line (SUMMER10 = 10%, WELCOME = $25 until 2027-08-31) | Payments | All Settings |
| couponRulesOn | Coupon Conditions (Start Date, Minimum, Uses, Items, Weekdays, Customers, per Unit) | Payments | All Settings |
| couponsOn | Coupon codes on Add Discount | Payments | All Settings |
| customBookReports | Bookkeeping reports made by the Owner: columns and their order | Bookkeeping | its own page |
| customerBlockOn | Customers: Block a Customer with a Reason (Owner Only) | Customers | All Settings |
| customerChecklistItems | Customers: Checklist Items, One a Line | Customers | All Settings |
| customerChecklistOn | Customers: Checklist of Tick Boxes on Each Customer | Customers | All Settings |
| customerContactsOn | Customers: more phones, emails, addresses and people, and a customer type | Customers | All Settings |
| customerFieldList | Customers: Own Field Names, One a Line | Customers | All Settings |
| customerFieldsOn | Customers: Your Own Fields on Each Customer | Customers | All Settings |
| customerFromTextOn | Messages: Save as Customer on a conversation with no customer name | Texts and emails | All Settings |
| customerIdNoteOn | Customers: Note That ID Was Checked (Never a Picture) | Customers | All Settings |
| customerImportOn | Customers: Import From a Spreadsheet | Customers | All Settings |
| customerLastContactOn | Customers: Last Contact and Last Customer Action Dates | Customers | All Settings |
| customerLinksOn | Customers: Link Related Customers | Customers | All Settings |
| customerNoteOn | Orders: Note for the Customer (shown on the pay page as typed) | Orders | All Settings |
| customerPriceList | Customer Prices, One a Line ((845) 555-1234: Castle Bounce House = $150) | Payments | All Settings |
| customerPriceListsOn | Customer Price Lists | Payments | All Settings |
| customerProfileExtrasOn | Customers: Billing Address | Customers | All Settings |
| customerReferralOn | Customers: Referred By | Customers | All Settings |
| customersDirectoryMatchesOn | Customers: show directory matches | Bookings | All Settings |
| customerSurveyOn | Customers: Satisfaction Survey by Phone | Customers | All Settings |
| customerTagsOn | Customers: Tags on Each Customer (Filter by Tag) | Customers | All Settings |
| customerTimelineOn | Customers: one timeline with orders, invoices and quotes, emails and website inquiries | Customers | All Settings |
| customerTypes | Customer types staff choose from, one a line | Customers | All Settings |
| customOffers | The Owner's own offers (list) | Offers and discounts | its own page |
| customReports | Reports made by the Owner: columns, filter and who may download them | Reports | its own page |
| customServicePricesTick | Custom service amounts on an order need the Change Prices tick | Bookings | All Settings |
| cutoffRules | Shabbos Cut-Off: One Rule or Two | Phone: timing | All Settings |
| dailyDeliveryLimit | Route Planner: Most Deliveries a Day | Deliveries | All Settings |
| dailyPaymentsExport | Daily Export of Payment Records | Payments | All Settings |
| dailySolaReconcile | Daily Money Check Email | Payments | All Settings |
| dailySolaReconcileTime | Daily Money Check: Send Time (Eastern, HH:MM) | Payments | All Settings |
| damageWaiverCoverDollars | Damage waiver: damage covered up to (dollars) | Payments | All Settings |
| damageWaiverExcludedItems | Damage Waiver: Items Left Out, One a Line | Payments | All Settings |
| damageWaiverGiveBackOn | Give Back the Damage Waiver | Payments | All Settings |
| damageWaiverLineName | Damage Waiver: Line Name Customers See (Draft Until Approved; Empty = No Line) | Payments | All Settings |
| damageWaiverOn | Damage Waiver on New Booking Orders (Charges the Customer; Keep Off Until Abraham Approves) | Payments | All Settings |
| damageWaiverOptional | Damage Waiver: the Customer Chooses (Staff Add It on a Yes) | Payments | All Settings |
| damageWaiverPercent | Damage Waiver: Percent of the Item Prices (Empty = None) | Payments | All Settings |
| damageWaiverTaxed | Damage Waiver: Taxed | Payments | All Settings |
| damageWaiverWordsApproved | Damage waiver: words approved | Customer words | All Settings |
| damageWaiverWordsDraft | Damage waiver: the words (draft) | Customer words | All Settings |
| dashboardCardsByUser | Dashboard: each person's own cards shown | Orders | its own page |
| dashboardCardsOff | Dashboard: cards switched off | Orders | its own page |
| dashboardCardsOptIn | Dashboard: extra cards switched on (Inventory Problems, Money Problems) | Orders | its own page |
| dashboardFiltersOn | Dashboard: filters for item category, placed by, how it came in, status and area | Orders | All Settings |
| dashboardJobHealth | Dashboard: show the Scheduled Jobs card (each job's last run, failures first) | System | All Settings |
| dashboardPerUser | Dashboard: Each Person Keeps Their Own Cards Shown | System | All Settings |
| dashboardRolePresets | Dashboard: Cards for Each Role | Dashboard | All Settings |
| dashboardRolePresetsOn | Dashboard: Ready Cards per Role | Dashboard | All Settings |
| deadLetterListOn | System Status: list of messages and jobs that gave up (Try Again) | System | All Settings |
| declinedLineStyle | Card Declined: Payment Line | Payments | All Settings |
| deliveryAreas | Delivery map areas | Delivery | its own page |
| deliveryAreasLoadedAt | Delivery map last loaded | Delivery | not changeable |
| deliveryBalanceDueOk | Deliveries: drivers may mark Delivered while a balance is due | Bookings | All Settings |
| deliveryBounceKjCents | Delivery Bounce Kj Cents | Fees and tax | its own page |
| deliveryBounceOutCents | Delivery Bounce Out Cents | Fees and tax | its own page |
| deliveryChargeDays | Delivery Charge on a Booking of Several Days | Delivery | All Settings |
| deliveryCounties | Counties we deliver to outside every zone | Delivery | All Settings |
| deliveryCustomerCents | Delivery Price for One Customer (Phone = Cents) | Delivery | All Settings |
| deliveryDistanceBandsOn | Delivery Price by Distance (Paid Map Service Needed) | Delivery | not changeable |
| deliveryExtraBoatCents | Delivery Extra Boat Cents | Fees and tax | its own page |
| deliveryExtraBoatOn | Delivery Extra Boat On | Fees and tax | its own page |
| deliveryExtraItemCents | Delivery Extra Item Cents | Fees and tax | its own page |
| deliveryExtraItemOn | Delivery Extra Item On | Fees and tax | its own page |
| deliveryFeeAreaCents | Delivery Fee Area Cents | Fees and tax | its own page |
| deliveryFeeKjCents | Delivery Fee Kj Cents | Fees and tax | its own page |
| deliveryFeeOutsideCents | Delivery Fee Outside Cents | Fees and tax | its own page |
| deliveryFreeOverCents | Free Delivery From This Rentals Amount (Cents, 0 Is Off) | Delivery | All Settings |
| deliveryFreeTextOn | Deliveries: Drivers Can Write Their Own Message (Sent After Your OK) | Delivery | All Settings |
| deliveryLaserKjCents | Delivery Laser Kj Cents | Fees and tax | its own page |
| deliveryLaserOutCents | Delivery Laser Out Cents | Fees and tax | its own page |
| deliveryLaserPackExtra | Laser Tag and the Extra Item Delivery Amount | Delivery | All Settings |
| deliveryMapUrl | Delivery map link (Google My Maps; empty = today's map) | Delivery | All Settings |
| deliveryMarkDaysAhead | Deliveries: a stop can be marked done this many days before it (0 = that day only, 999 = any time) | Bookings | All Settings |
| deliveryMethodRules | Delivery Methods, One a Line (pickup: $0, staffed: $75 Items 12, 13) | Delivery | All Settings |
| deliveryMethodsOn | Delivery Methods: Customer Pickup and Staffed Service with Their Own Fees | Delivery | All Settings |
| deliveryMilesOn | Delivery Rules by Miles From the Warehouse (Straight Line, Free Map Services) | Delivery | All Settings |
| deliveryOceanAloneAsBalloon | Ocean Balls Only: Delivery Like a Jumping Balloon | Delivery | All Settings |
| deliveryOnlyTotal | Phone: Say Only the Delivery Total | Phone: menus | All Settings |
| deliveryOnTheWayText | Delivery: on-the-way link and page (W1) | Website: switches | All Settings |
| deliveryOtherKjCents | Other Catalog Items: Own Delivery Price in Kiryas Joel (Cents) | Delivery | All Settings |
| deliveryOtherOutCents | Other Catalog Items: Own Delivery Price Outside Kiryas Joel (Cents) | Delivery | All Settings |
| deliveryOtherPrice | Delivery Price of Other Catalog Items | Delivery | All Settings |
| deliveryOwnerOverrideOn | Owner May Set an Order's Delivery Price With a Reason | Delivery | All Settings |
| deliveryPaddleKjCents | Delivery Paddle Kj Cents | Fees and tax | its own page |
| deliveryPaddleOutCents | Delivery Paddle Out Cents | Fees and tax | its own page |
| deliveryPhotoDrivers | Deliveries: only these people need the photo (names as on the Staff page, comma separated; empty = everyone) | Bookings | All Settings |
| deliveryPhotoRequired | Deliveries: photo required before Delivered / Picked up | Bookings | All Settings |
| deliveryPhotoRequiredKind | Deliveries: Which Photo Is Required (Any or by Type) | Delivery | All Settings |
| deliveryPhotoStops | Deliveries: which stops need the photo (when photos are needed) | Bookings | All Settings |
| deliveryPriceBase | Delivery Price Base: Flat by Item or Map Zone | Delivery | All Settings |
| deliveryPromoAreaCents | Delivery promo price: nearby towns (cents) | Offers and discounts | its own page |
| deliveryPromoEnd | Delivery Promo End | Fees and tax | its own page |
| deliveryPromoKjCents | Delivery promo price: Kiryas Joel (cents) | Offers and discounts | its own page |
| deliveryPromoOn | Delivery Promo On | Fees and tax | its own page |
| deliveryPromoOutsideCents | Delivery promo price: anywhere else (cents; empty = no promo there) | Offers and discounts | its own page |
| deliveryPromoStart | Delivery Promo Start | Fees and tax | its own page |
| deliveryPromoWaivesExtraItem | Delivery Promo Waives the Extra Item Amount | Delivery | All Settings |
| deliveryReportOn | Reports: Delivery Report | Dashboard | All Settings |
| deliveryRuleOrder | Delivery Rule Order: written or zip-distance-state-mile | Delivery | All Settings |
| deliveryRules | ZIP and Town Delivery Rules (One per Line) | Delivery | All Settings |
| deliveryRulesOn | ZIP and Town Delivery Rules | Delivery | All Settings |
| deliveryRulesOnly | ZIP and Town Delivery Rules: No Price Outside Every Rule | Delivery | All Settings |
| deliveryStopOrder | Deliveries: the stop order set by hand, per day (set on Deliveries) | Delivery | All Settings |
| deliveryTaxFree | No Sales Tax on Delivery | Payments | All Settings |
| deliveryTrackLocationOn | Delivery: show the driver's live location on the on-the-way page (W1, needs the driver's phone to share it) | Website: switches | All Settings |
| deliveryTrackWords | Delivery: on-the-way page words (W1, one 'name: words' per line) | Website: words | All Settings |
| deliveryTwoZoneOceanFree | Two-Zone Fee: Ocean Balls Only Bookings Free | Delivery | All Settings |
| deliveryTwoZoneOnly | One Two-Zone Delivery Fee for Every Booking | Delivery | All Settings |
| deliveryTwoZonePhoneWords | Two-Zone Fee: Phone Key 7 Delivery Charges Words | Delivery | All Settings |
| deliveryTwoZoneSiteWords | Two-Zone Fee: Website Delivery Charges Words | Delivery | All Settings |
| deliveryZoneList | Delivery zones: on or off, order and which prices each zone uses | Delivery | All Settings |
| depositBalanceByLink | Balance After a Deposit Paid by the Payment Link | Payments | All Settings |
| depositBalanceDaysBefore | Deposit: rest due days before delivery | Bookings | its own page |
| depositBalanceWords | Balance words for customers (approved) | Payments | its own page |
| depositBalanceWordsDraft | Balance words for customers (draft) | Payments | its own page |
| depositKind | Deposit: percent or amount | Bookings | its own page |
| depositOn | Deposit confirms the order | Bookings | its own page |
| depositPerItemOn | Deposit per Item | Payments | All Settings |
| depositPerOrderOn | Deposit for One Order | Payments | All Settings |
| depositSplitRule | Set-Dollar Deposit Over Several Days: Leftover Cent | Payments | All Settings |
| depositValue | Deposit: the percent or amount | Bookings | its own page |
| depositWords | Deposit words for customers (approved) | Payments | its own page |
| depositWordsDraft | Deposit words for customers (draft) | Payments | its own page |
| directoryFuzzyOn | New Booking: Directory Search Also Finds Names Spelled a Little Differently | Bookings | All Settings |
| directorySuggestMax | New Booking: directory suggestions shown | Bookings | All Settings |
| dirSameAddress | Directory: Two Households at the Same Address and Unit | Phone: address | All Settings |
| dirUnitAsk | Directory: When to Ask for a Unit | Phone: address | All Settings |
| disconnectCheckSeconds | Disconnect check: seconds to wait for a key | Phone: after payment | All Settings |
| disconnectSilenceMinutes | Disconnect check: minutes of silence with items in the cart | Phone: after payment | All Settings |
| discountAfterTaxOn | Discounts Come Off After the Sales Tax | Payments | All Settings |
| discountCombine | Which discounts may combine | Offers and discounts | its own page |
| discountEndRule | Customer Discount After Its End Date | Offers | All Settings |
| discountRules | Discounts for groups and everyone (list) | Offers and discounts | its own page |
| docAccentColor | Invoices and Quotes: Accent Color | Payments | All Settings |
| docFontSize | Invoices and Quotes: Print Size | Payments | All Settings |
| docHideLineDetailOn | Invoices and Quotes: Hide the Line Under Each Item | Payments | All Settings |
| docHidePriceQtyOn | Invoices and Quotes: Hide Quantity and Price Columns | Payments | All Settings |
| docItemPhotosOn | Quotes: Item Photos on the Printed Quote | Payments | All Settings |
| docLanguage | Invoices and Quotes: Language of the Headings | Payments | All Settings |
| docLanguageFrenchApproved | Quotes and Invoices: French Headings Approved for Customers | Customer words | its own page |
| docLanguageSpanishApproved | Quotes and Invoices: Spanish Headings Approved for Customers | Customer words | its own page |
| docMarksOn | Documents: Bold and Highlight Marks | Orders | All Settings |
| docPrintDetails | Invoices and Quotes: Item Details That Print (One a Line) | Payments | All Settings |
| docShowEventOn | Invoices and Quotes: Show Guest Count and Event Type | Payments | All Settings |
| docShowSenderOn | Invoices and Quotes: Show Who Prepared It | Payments | All Settings |
| docViewEventTypeWords | Quotes and Invoices: Extra Lines: Event Type Label (Approved) | Customer words | its own page |
| docViewEventTypeWordsDraft | Quotes and Invoices: Extra Lines: Event Type Label (Draft) | Customer words | its own page |
| docViewGuestsWords | Quotes and Invoices: Extra Lines: Guest Count Label (Approved) | Customer words | its own page |
| docViewGuestsWordsDraft | Quotes and Invoices: Extra Lines: Guest Count Label (Draft) | Customer words | its own page |
| docViewSenderWords | Quotes and Invoices: Extra Lines: Sender Label (Approved) | Customer words | its own page |
| docViewSenderWordsDraft | Quotes and Invoices: Extra Lines: Sender Label (Draft) | Customer words | its own page |
| dollarDiscountDays | Dollar Customer Discount on a Booking of Several Days | Offers | All Settings |
| driverActionIdsOn | Deliveries: a Button Press Sent Twice Is Done Once | Delivery | All Settings |
| driverAppInstallOn | Drivers Can Save Deliveries to the Home Screen as an App | Delivery | All Settings |
| driverMileageDays | Deliveries: Mileage Days Back a Trip May Be Dated | Delivery | All Settings |
| driverMileageMode | Deliveries: Mileage Entry on the Delivery Screen (Off, Miles or Odometer) | Delivery | All Settings |
| driverMileageVehicles | Deliveries: Mileage Vehicles (One per Line) | Delivery | All Settings |
| driverPayOn | Team: Driver Pay Sheet | Staff | All Settings |
| duplicateGuardMinutes | Texts and emails: do not send the same message to the same person again within (minutes; 0 = today) | Texts and emails | All Settings |
| duplicatesSuggestOnly | Duplicate Customers: Suggest Only (No Merge Buttons) | Customers | All Settings |
| durationPriceRules | Day and Season Prices, One a Line (Sunday = 110%, Chol Hamoed = 120%, 2026-12-20 to 2027-01-05 = 90%) | Payments | All Settings |
| durationPricingOn | Day and Season Prices on Items | Payments | All Settings |
| editAddKeepDeliveryOn | Edit Order: Items Added to a Paid Order Keep Its Delivery Charge | Payments | All Settings |
| editDeliveredOrders | Edit Order on Delivered and Picked-up orders (yes = add items only, full = the Owner may also take items off and change the date and customer) | Bookings | All Settings |
| editLockOn | Edit Order Locks the Order for the First Person Who Opens It (15 Minutes or Until They Save) | Bookings | All Settings |
| editOrderAddedCollect | Edit Order: How Added Items Are Collected | Payments | All Settings |
| editOrderOwnerOnly | Edit Order: Owner Only | Bookings | All Settings |
| editPresenceOn | Edit Order: warn when someone else opened the same order in the last 15 minutes | Orders | All Settings |
| emailAutoReplyTrustCatalog | Email auto-replies: the built-in Catalog reply follows the same who-gets-them choice (off = today) | Texts and emails | All Settings |
| emailAutoReplyTrusted | Email auto-replies: trusted addresses and domains (one per line; used when who = list) | Texts and emails | All Settings |
| emailAutoReplyWho | Email auto-replies: who gets them (real = today; signed, customers, list or off) | Texts and emails | All Settings |
| emailBlastAudience | Email newsletters go to: promo_consent (said yes to promotions) or all_with_email | Texts and emails | All Settings |
| emailBlastOn | Campaigns: email newsletters | Texts and emails | All Settings |
| emailBlastPerDay | Email newsletters: at most this many a day | Texts and emails | All Settings |
| emailCardCheckOn | Emails: do not send one that looks like it holds a card number | System | All Settings |
| emailCcOn | Inbox: Copy Others on Staff Emails | Texts and emails | All Settings |
| emailDnsCheckOn | System Status: check the email domain (SPF, DKIM and DMARC) | System | All Settings |
| emailHoldRestKinds | Hold order emails: which emails (one per line) | Texts and emails | All Settings |
| emailHoldRestOn | Hold order emails over Shabbos and Yom Tov | Texts and emails | All Settings |
| emailLook | Email look (colors, logo and text size of every email) | Texts and emails | All Settings |
| emailMailingAddress | Mailing address in promotional emails | Texts and emails | its own page |
| emailReadReceiptsOn | Emails: keep a note when an email is opened or a link in it is clicked | Texts and emails | All Settings |
| emailSignature | Email signature | Texts and emails | its own page |
| emailSkipBadAddresses | Emails: skip addresses that bounced or marked us as spam | Texts and emails | All Settings |
| emailTagline | Email signature tagline (when you have not written your own signature): slogan = today, invoice, none | Texts and emails | All Settings |
| emailTestOnlyTo | Emails: send every email only to this test address (blank = today) | Texts and emails | All Settings |
| emergencyPauseSends | Emergency pause: stop all texts and emails now (sign-in codes still go) | Texts and emails | All Settings |
| equipmentDetailFields | Catalog: equipment detail names per category (Category: Field, Field) | Catalog | All Settings |
| equipmentDetailsOn | Catalog: equipment details on items (shown to staff and on the driver's stop) | Catalog | All Settings |
| equipmentDetailsPublicOn | Catalog: Equipment Details Marked Public Show on the Website | Catalog | All Settings |
| erevShabbosClose | Erev Shabbos Close | Hours and calendar | its own page |
| erevYomTovClose | Erev Yom Tov Close | Hours and calendar | its own page |
| errorAfterPaid | Technical Error After a Payment Went Through | Phone: errors | All Settings |
| eventDayDriverRoute | Event Day: The Driver Rings First | Phone: ringing | All Settings |
| eventDetailsOn | Orders: event details box (venue, on-site contact and phone, event type, surface, power, guests) | Orders | All Settings |
| eventFeedOn | Staff App: Event List of Order, Delivery, Lead and Consent Changes (Read Only) | System | All Settings |
| eventPlanBodyWords | Quote: Event Planning Form: Words Above the Form (Approved) | Customer words | its own page |
| eventPlanBodyWordsDraft | Quote: Event Planning Form: Words Above the Form (Draft) | Customer words | its own page |
| eventPlanButtonWords | Quote: Event Planning Form: Button (Approved) | Customer words | its own page |
| eventPlanButtonWordsDraft | Quote: Event Planning Form: Button (Draft) | Customer words | its own page |
| eventPlanDoneWords | Quote: Event Planning Form: After Sending (Approved) | Customer words | its own page |
| eventPlanDoneWordsDraft | Quote: Event Planning Form: After Sending (Draft) | Customer words | its own page |
| eventPlanErrorWords | Quote: Event Planning Form: When Something Is Wrong (Approved) | Customer words | its own page |
| eventPlanErrorWordsDraft | Quote: Event Planning Form: When Something Is Wrong (Draft) | Customer words | its own page |
| eventPlanFormOn | Quotes: Event Planning Form on the Customer's Quote | Bookings | All Settings |
| eventPlanHeadingWords | Quote: Event Planning Form: Heading (Approved) | Customer words | its own page |
| eventPlanHeadingWordsDraft | Quote: Event Planning Form: Heading (Draft) | Customer words | its own page |
| everyVoidWaitsForOwner | Every Void Waits for the Owner | Payments | All Settings |
| explicitSave | Save Button Instead of Saving at Once | System | All Settings |
| extMainKey | Added Extensions: Main Menu Key | Phone: ringing | All Settings |
| extraBalloonsMode | Extra Balloons on the Phone (Past the 12 Recorded) | Phone: booking | All Settings |
| extraCategories | Other Categories of an Item, One Item a Line (Castle Bounce House: Water Rides) | Bookings | All Settings |
| extraCategoriesOn | Items in More Than One Category | Bookings | All Settings |
| extraHelpWords | Text rules: extra words that mean HELP | Texts and emails | All Settings |
| extraNopromoWords | Text rules: extra words that mean NOPROMO | Texts and emails | All Settings |
| extraStopWords | Text rules: extra words that mean STOP | Texts and emails | All Settings |
| extraUnitStatusesOn | Equipment Units: Cleaning and Retired Statuses | Bookings | All Settings |
| extReachedBy | Added Extensions: Reached By | Phone: ringing | All Settings |
| featureApprovals | Paid features: approval dates, one a line (googleLiveVoice = 2026-12-10) | Sign-in | All Settings |
| featureRegisterPageOn | Feature Register Page (Owner Only, Read Only) | System | All Settings |
| feeAddOncePerOrder | Added Fees: Staff Add Each Fee Only Once per Order | Payments | All Settings |
| feeRules | Automatic Fees, One a Line (Draft Until Approved; surface concrete: Hard Surface Fee = $25) | Payments | All Settings |
| feeRulesOn | Automatic Surface, Sandbag, Guest, Item and Category Fees (Charges the Customer) | Payments | All Settings |
| firstTextEndingMode | First text ending: short for new numbers and long after consent (today), long both times, or short both times | Texts and promotions | All Settings |
| fourthSundayAfter | Free Sunday: after this many Sundays in a row | Offers and discounts | its own page |
| fourthSundayDeliveryTimes | Free 4th Sunday: Times the Delivery Price | Offers | All Settings |
| fourthSundayFreeDelivery | Free 4th Sunday Also Gives Free Delivery | Offers | All Settings |
| fourthSundayFrom | Free 4th Sunday: From Date (Blank Is Always) | Offers | All Settings |
| fourthSundayPercent | Free 4th Sunday: Percent Off | Offers | All Settings |
| fourthSundayReward | Free 4th Sunday: Free Rental or Percent Off | Offers | All Settings |
| fourthSundayTo | Free 4th Sunday: Until Date (Blank Is Always) | Offers | All Settings |
| fractionalSpanOn | Save Closed-Day Spans as Exact Numbers (Exact to the Cent) | Offers and discounts | All Settings |
| freeDeliveryOverDollars | Free delivery: the rentals amount, in dollars (empty = not used) | Delivery | All Settings |
| freeDeliveryOverOn | Free delivery when the rentals come to at least the amount below | Delivery | All Settings |
| friMutzeDates | Friday Plus Mutze Shabbos: Only on These Fridays | Offers | All Settings |
| friMutzeFactorWords | Friday Plus Mutze Shabbos Words When Not One and a Half Days | Offers | All Settings |
| fullJobsEveryHours | Full jobs every (hours) | System | its own page |
| geoBackupCensusOn | Address check backup 1: US Census Bureau | Delivery | its own page |
| geoBackupOsmOn | Address check backup 2: OpenStreetMap | Delivery | its own page |
| geoGoogleOn | Addresses: ask Google Maps first (needs GOOGLE_MAPS_API_KEY; can cost money) | Delivery | All Settings |
| geoOrder | Address checks: the order the map services are asked (google_census_osm = today) | Delivery | All Settings |
| giftCardPayPageDone | Gift card used line (approved) | Payments | its own page |
| giftCardPayPageDoneDraft | Gift card used line (draft) | Payments | its own page |
| giftCardPayPageNo | Gift card not used line (approved) | Payments | its own page |
| giftCardPayPageNoDraft | Gift card not used line (draft) | Payments | its own page |
| giftCardPayPageOn | Gift Card Box on the Payment Page | Payments | All Settings |
| giftCardPayPageWords | Gift card box words (approved) | Payments | its own page |
| giftCardPayPageWordsDraft | Gift card box words (draft) | Payments | its own page |
| giftCardsOn | Gift Cards | Payments | All Settings |
| glAccountingMethod | Gl Accounting Method | Bookkeeping | its own page |
| glApprovalThresholdCents | Gl Approval Threshold Cents | Bookkeeping | its own page |
| glBaseCurrency | Bookkeeping currency | Bookkeeping | not changeable |
| glChartApprovedBy | Gl Chart Approved By | Bookkeeping | its own page |
| glChartApprovedOn | Gl Chart Approved On | Bookkeeping | its own page |
| glFiscalYearStartMonth | Gl Fiscal Year Start Month | Bookkeeping | its own page |
| googleLiveVoice | Google voice for the changing parts | Phone: voice | not changeable |
| googleSpeechFreeMinutes | Google Free Minutes per Month | Phone: call log | All Settings |
| googleSpeechTimeoutSeconds | Google Speech: Seconds to Wait Before Twilio's Words | Phone: call log | All Settings |
| greyLineHome | Grey line under the home page sign-up box (short = today, long) | Website: look | All Settings |
| greyLinePay | Grey line under the payment page text boxes (short = today, long) | Website: look | All Settings |
| greyLineTextAlerts | Grey line on the Text Updates page (short = today, long) | Website: look | All Settings |
| guardConfirmMode | Safety Check on Sensitive Switches: What It Asks For | System | All Settings |
| guardPhraseStyle | Safety words for sensitive switches: shown in capitals (today) or Title Case | Sign-in | All Settings |
| hallLetterMethod | Hall Search: How Letters Are Typed (P28) | Phone: address | All Settings |
| hallSearchWays | Hall Search: Ways Offered After Key 4 (P28) | Phone: address | All Settings |
| hallsListOn | Directory: Show the Halls as Their Own List | Customers | All Settings |
| handPriceOn | Price on an order by hand (Owner, with a reason) | Offers and discounts | its own page |
| hangupAutoVoid | Hang-Up Check: Void a Charge Found on a Released Order (Money, Owner Only) | Payments | All Settings |
| helpReplyByApp | Text rules: the app answers HELP with the words above (turn off Twilio's own HELP reply first) | Texts and emails | All Settings |
| helpReplyText | Text rules: HELP reply words (empty = today's) | Texts and emails | All Settings |
| helpReplyUsesSiteContact | Text rules: the HELP reply uses the website's phone and email | Texts and emails | All Settings |
| hideCashInstructions | Hide Cash on the Payment Link Page | Payments | All Settings |
| holidayDeliveryPromo | Free Delivery Promo in Chanukah and Chol Hamoed Weeks | Delivery | All Settings |
| holidayEveBefore | Holiday Eve Before | Offers and discounts | its own page |
| holidayEveHours | Holiday Eve Hours | Offers and discounts | its own page |
| holidayFridayMutzeDays | Holiday Friday Mutze Days | Offers and discounts | its own page |
| holidayMutzeAloneDays | Holiday Mutze Alone Days | Offers and discounts | its own page |
| holidayMutzeDeliveryAfterMin | Old Mutze Shabbos delivery minutes (retired) | Bookings | not changeable |
| holidayNoPromos | Holiday No Promos | Offers and discounts | its own page |
| holidayPerDayChanukah | Holiday Per Day Chanukah | Offers and discounts | its own page |
| holidayPerDayCholHamoed | Holiday Per Day Chol Hamoed | Offers and discounts | its own page |
| holidayPickupAfterShabbesMin | Holiday Pickup After Shabbes Min | Offers and discounts | its own page |
| holidaySundayPickup | Holiday Sunday Pickup | Offers and discounts | its own page |
| hotlineVoice | Hotline voice (lines with no recording) | Phone: voice | its own page |
| hotlineVoiceRate | Hotline voice speed | Phone: voice | its own page |
| hoursChanukah | Hours Chanukah | Hours and calendar | its own page |
| hoursCholHamoed | Hours Chol Hamoed | Hours and calendar | its own page |
| hoursFridayOpen | Hours Friday Open | Hours and calendar | its own page |
| hoursLineFromSchedule | Hours Follow the Hours Page in the Whole Key 7 Recording | Phone: voice | All Settings |
| hoursMonThu | Hours Mon Thu | Hours and calendar | its own page |
| hoursMotzeiCloseSummer | Hours Motzei Close Summer | Hours and calendar | its own page |
| hoursMotzeiCloseWinter | Hours Motzei Close Winter | Hours and calendar | its own page |
| hoursMotzeiOpen | Hours Motzei Open | Hours and calendar | its own page |
| hoursMotzeiSeason | Hours Motzei Season | Hours and calendar | its own page |
| hoursSchedules | Every line's hours | Hours and calendar | its own page |
| hoursSunday | Hours Sunday | Hours and calendar | its own page |
| hoursWebsiteNote | Website note under the hours | Hours and calendar | its own page |
| identityCheckOn | Calls: an order opened from a call shows nothing private until staff tick Identity Confirmed | Bookings | All Settings |
| inboundQuietDays | Owner alerts: days without an info@ email before the "No email received" alert | Texts and emails | All Settings |
| inboxHideOn | Inbox: the Owner can hide one email from other staff | Texts and emails | All Settings |
| incidentBackupContact | Emergencies: who to call after Abraham (name and phone; blank = Abraham only) | System | All Settings |
| incomingTextEmail | Email copy of incoming texts | Texts and emails | its own page |
| incompleteOrdersOn | Orders: Incomplete Checkouts List | Orders | All Settings |
| infoAlertPhone | Business numbers: info@ email alerts by text (moved to Owner Alerts) | Phone | not changeable |
| infoTextMode | info@ Email Texts: Each Email, a Digest, or Once a Day | Texts and emails | All Settings |
| inquiryTasksOn | Website Inquiries: add follow-up tasks and appointments to an inquiry (Off = today) | Website: inquiry forms | All Settings |
| inspectOnReturnOn | Inspect every unit after pickup before it is booked again (waiting for Abraham's choice; keep Off) | Bookings | All Settings |
| invoiceAfterChangeStyle | Invoice After a Change | Payments | All Settings |
| invoiceBadgeOn | Paid or Unpaid Badge on Invoices | Payments | All Settings |
| invoiceCancelledBooking | A cancelled booking's invoice (draft) | Bookkeeping | its own page |
| invoiceCreditNoteWords | Invoice After a Change: Credit Note Line Words (Draft) | Payments | All Settings |
| invoiceEmailOn | Email invoices to customers | Payments | its own page |
| invoiceLinkDays | Invoice links stop working after (days, 0 = never) | Payments | All Settings |
| invoiceLinkExpiredOn | Invoice links: show the expired-link words (instead of the not-found page) | Payments | All Settings |
| invoiceLinkExpiredText | Invoice links: the expired-link words | Payments | All Settings |
| invoicePoLabel | Invoice PO number line (approved) | Payments | its own page |
| invoicePoLabelDraft | Invoice PO number line (draft) | Payments | its own page |
| invoiceTermsDays | Payment terms new invoices start with (days) | Bookkeeping | its own page |
| invoiceTextMessageWords | Invoice text message (approved) | Settings | its own page |
| invoiceTextMessageWordsDraft | Invoice text message (draft) | Settings | its own page |
| itemBulkOn | Item Tools: Change Many Items | Catalog | All Settings |
| itemDuplicateOn | Item Tools: Duplicate an Item | Catalog | All Settings |
| itemExtrasOn | Item Tools: Staff Details | Catalog | All Settings |
| itemFieldList | Item Tools: Own Fields | Catalog | All Settings |
| itemImportOn | Item Tools: Add Items From a Spreadsheet | Catalog | All Settings |
| itemSearchOn | Staff Item Search with Free, Price, Accessories, Alternatives and Conflicts | Bookings | All Settings |
| itemTakenMenuV2 | Item Taken Menu v2 | Phone: menus | All Settings |
| itemTotalsOn | Item Tools: Totals | Catalog | All Settings |
| itemTypes | Item types (what each category and laser item is) | Catalog | its own page |
| itemTypesLocked | Catalog > Item types: locked (no changes until the phone line and prices read them) | Bookings | All Settings |
| itemVariations | Product Versions, One Product a Line (Castle Bounce House: Small = #12, Large = #13) | Bookings | All Settings |
| ivrErrorLog | Keep Phone Steps That Ended in an Error | System | All Settings |
| ivrLogKeepDays | Days to Keep Slow or Failed Phone Steps | System | All Settings |
| ivrProblemLog | Slow or Failed Phone Steps | System | not changeable |
| jobEveryHours | Jobs that run less often: {"job name": hours} (blank = every run, as today) | System | All Settings |
| jobFailureEmails | Who is emailed when a job fails | System | its own page |
| jobGuardOn | Timed Jobs: One Run at a Time, Stopped After Repeated Failures | System | All Settings |
| jobRerunButtons | System Status: a Run Again button on a failed timed job | System | All Settings |
| jobsOff | Jobs turned off | System | its own page |
| jobStopAfterFails | Timed Jobs: Failed Runs in a Row Before a Job Is Stopped | System | All Settings |
| joinConfirmWhen | Sign-up confirmation text: the first time ever only (first_time = today) or on each new join (every_join) | Texts and emails | All Settings |
| joinInviteOn | JOIN invitation by text (on or off) | Texts and emails | its own page |
| joinInviteText | JOIN invite text | Texts | its own page |
| keepSignedInDriver | Delivery drivers may keep a device signed in | Sign-in | its own page |
| keepSignedInOffice | Secretary may keep a device signed in | Sign-in | its own page |
| keepSignedInOwner | Owner may keep a device signed in | Sign-in | its own page |
| keepSignedInRoles | Keep a device signed in: own choice per role made in Staff > Roles | Sign-in | its own page |
| keptDeviceIdleDays | Sign-in: sign out a kept device after this many days unused (blank = never) | Sign-in | All Settings |
| key5OrderInfo | Key 5 Order Info | Phone: menus | All Settings |
| key7CsIntro | Main menu key 7: words before the customer service hours when they are read (draft until Abraham approves; empty = none) | Phone: booking | All Settings |
| key7DeliveryFromPieces | Key 7 Delivery Charges: Current Admin Prices From Recorded Pieces | Phone: ringing | All Settings |
| key7HoursSource | Main menu key 7 says (recording = the customer service hours recording, cs_read = customer service hours read from the Hours page, office = office hours, both = customer service then office hours) | Phone: booking | All Settings |
| key7NoBoatLine | Key 7: Delivery Line Without the Extra Boat Charge | Phone: menus | All Settings |
| key7OceanLineP14 | Key 7: Delivery Line With Ocean Balls Alone (P14) | Phone: menus | All Settings |
| key7OfficeIntro | Main menu key 7: words before the office hours when they are read (draft until Abraham approves; empty = none) | Phone: booking | All Settings |
| keysLockMinutes | API Keys page: minutes it stays locked | Sign-in | All Settings |
| keysTries | API Keys page: wrong passwords or codes before it locks | Sign-in | All Settings |
| keysUnlockMinutes | API Keys page: minutes it stays open with no activity | Sign-in | All Settings |
| laserAddonPriceRules | Laser tag add-on prices with and without a maze (by item) | Offers and discounts | its own page |
| laserAddonsMazeOnly | Laser tag add-on packs only with a maze | Offers and discounts | its own page |
| laserOfferMode | Laser Sets With No Gun Count in the Name: Add-On Offer | Phone: offers | All Settings |
| laserOfferPerItem | Laser Add-On Offer per Item (Item Number and key9, another or none) | Phone: offers | All Settings |
| laserPackCount | Laser Every Nth Pack: How Packs Are Counted | Offers | All Settings |
| laserPackEvery | Laser tag: every Nth gun pack is discounted (N) | Offers and discounts | All Settings |
| laserPackHolidayOff | Laser Every Nth Pack Off in Chanukah and Chol Hamoed | Offers | All Settings |
| laserPackMultiDay | Laser Pack Price on a Booking of Several Days | Offers | All Settings |
| laserPackOldSwitch | Laser Third Pack Switch and the Every Nth Pack Numbers | Offers | All Settings |
| laserPackPercent | Laser tag: percent off that pack | Offers and discounts | All Settings |
| laserPackSizeOn | Laser Tag: Key 9 Offer by Pack Size | Phone: offers | All Settings |
| laserPackSizes | Laser Pack Size per Item (Item Number and Pack Size) | Phone: offers | All Settings |
| laserThirdSetHalfOn | Laser Third Set Half On | Offers and discounts | its own page |
| latePaymentClaimMinutes | Late payment: hold while its items are checked (minutes) | Payments | All Settings |
| lateReturnsOn | Dashboard: Late Returns (Still Delivered After the Pickup Day) | Bookings | All Settings |
| leadFlagList | Orders: Attention Flag Names and Colors, One a Line | Orders | All Settings |
| leadFlagsOn | Orders: Attention Flags | Orders | All Settings |
| legalPrivacyDate | Legal pages: the Privacy Policy page's effective date (empty = today's) | Website: legal pages | All Settings |
| legalPrivacyText | Legal pages: the Privacy Policy page's text (empty = today's) | Website: legal pages | All Settings |
| legalSmsTermsDate | Legal pages: the text message terms page's effective date (empty = today's) | Website: legal pages | All Settings |
| legalSmsTermsText | Legal pages: the text message terms page's text (empty = today's) | Website: legal pages | All Settings |
| legalTermsDate | Legal pages: the Terms and Conditions page's effective date (empty = today's) | Website: legal pages | All Settings |
| legalTermsText | Legal pages: the Terms and Conditions page's text (empty = today's) | Website: legal pages | All Settings |
| lineTaxSnapshotOn | Each Order Line Keeps Its Tax Category, Rate and Taxable Amount | Payments | All Settings |
| linkPayVoidPhoneCharges | After a Link Payment: Void Unconfirmed Phone Charges in Sola | Payments | All Settings |
| liveRefundsOn | Live refunds (real money back to cards) | Payments | its own page |
| liveRefundsWho | Live Refunds: Who May Refund | Payments | All Settings |
| loadTestTargets | Load Test: Targets (Blank = the Proposed Defaults) | System | All Settings |
| localStreets | Kiryas Joel $10 streets | Delivery | its own page |
| lockLinePricesWhenConfirmed | Confirmed or Paid Orders Keep Their Prices When Prices Change Later | Payments | All Settings |
| lookupHallIds | Address Lookup: Which Directory Entries Are Halls (Entry Numbers) | Phone: address | All Settings |
| lookupHallKey | Address Lookup: Key 4 for a Hall | Phone: address | All Settings |
| lookupSayName | Address Lookup: Say the Name Found | Phone: address | All Settings |
| loyaltyOn | Loyalty Points | Payments | All Settings |
| loyaltyPointsPerDollar | Loyalty: Points per Dollar Paid | Payments | All Settings |
| loyaltyPointValueCents | Loyalty: Value of One Point (Cents) | Payments | All Settings |
| mailchimpExportOn | Promotions: Download for Mailchimp | Texts and promotions | All Settings |
| mainKey8Action | Main Menu Key 8 | Phone: menus | All Settings |
| makeRecordingOn | Make Recording button (paid Google voice; switched only on the Recording text list with the safety check) | Phone: voice | its own page |
| mazeOnlyNoPacks | Maze Alone: No Extra Laser Packs | Bookings | All Settings |
| menuHideDelivery | Side Menu Entries Hidden for Delivery Staff (names, comma separated; empty = none) | System | All Settings |
| menuHideSecretary | Side Menu Entries Hidden for the Secretary (names, comma separated; empty = none) | System | All Settings |
| menuOrder | Side Menu Order (one group per line, e.g. Staff or Orders & Bookings: Calendar, Orders; empty = as decided) | System | All Settings |
| menuOrders | Menu order | Phone: menus | its own page |
| menuPauseMs | Pause length per menu, in milliseconds (empty = half a second, as today; a pause after one line is on Phone screens, the half pause for every menu on Phone timing) | Phone: menus | All Settings |
| mergeConsentRecords | Merging customers: records with consent or Terms (keep = stay where written, show = also a read-only copy on the kept record, refuse = not merged) | Customers | All Settings |
| messageDates | Messages and triggers: dates in texts and emails (English, or English and Hebrew, per message) | Texts and emails | All Settings |
| messagePauseOn | Orders: Pause Automatic Messages Button | Texts and emails | All Settings |
| messageTemplates | Messages and triggers: template list (driver texts and your own templates) | Texts and emails | All Settings |
| messageTriggers | Messages and triggers: your own triggers | Texts and emails | All Settings |
| mfaRequiredOn | Two-step sign-in with an authenticator app (Owner and ticked roles) | System | All Settings |
| mileagePayOn | Team: Mileage Pay Sheet | Staff | All Settings |
| minOrderByArea | Minimum Order by ZIP or Town, One a Line (ZIP 10950: $300) | Payments | All Settings |
| minOrderDollars | Minimum order: the rentals amount, in dollars (empty = not used) | Payments | All Settings |
| minOrderMeasure | Minimum Order Is Measured on the rentals or total | Payments | All Settings |
| minOrderOn | New Booking: a minimum order (the amount below) | Payments | All Settings |
| missedCallAlerts | Missed-call alerts | Texts and emails | its own page |
| missingClipMode | A missing number, letter or street clip (computer_word = that word in the computer voice, as today, skip_word = leave the word out, whole_line = the whole line in the computer voice) | Phone: voice | All Settings |
| monthlyBillingOn | Monthly Billing Statement | Payments | All Settings |
| moreDriverStagesOn | Deliveries: more driver steps (accepted, loaded, arrived, back at the warehouse, checked) | Delivery | All Settings |
| musicPayConnect | Music Pay Connect | Phone: music | its own page |
| musicPlaceRules | Music Place Rules | Phone: music | its own page |
| musicStaffWait | Music Staff Wait | Phone: music | its own page |
| mutzeAloneDaysUse | Mutze Shabbos alone: how the days charged are used (draft) | Offers and discounts | its own page |
| mutzeDeliveryLabel | Mutze Shabbos Delivery Label on Receipts, Paid Page and Texts | Delivery | All Settings |
| mutzeDeliveryLabelDraft | Mutze Shabbos Delivery Label: Draft Words ({time} = the Time) | Delivery | All Settings |
| mutzeNightCutoff | Mutze Shabbos after midnight: belongs to Saturday until | Offers and discounts | its own page |
| mutzeOverHundredScope | Mutze Shabbos Price Over 100 Percent: Items It Covers | Offers | All Settings |
| mutzePriceChanukah | Mutze Shabbos price: Chanukah | Offers and discounts | its own page |
| mutzePriceCholHamoed | Mutze Shabbos price: Chol Hamoed | Offers and discounts | its own page |
| mutzePriceRegular | Mutze Shabbos price: regular weeks | Offers and discounts | its own page |
| nameSpeakingRate | Speaking rate for names | Phone: voice | All Settings |
| nameVoice | Google Voice for Names and Live Lines | Phone: voice | All Settings |
| nestedAccessoriesOn | Accessories Can Have Their Own Accessories | Bookings | All Settings |
| nestedPackageContents | Packages That Contain Other Packages (Package Item Number: Item Numbers and How Many) | Bookings | All Settings |
| nestedPackagesOn | Packages Can Contain Other Packages | Bookings | All Settings |
| newDeviceAlertOn | Alert when a new device signs in | Sign-in | its own page |
| newDeviceEmailToStaff | Sign-in: also email staff when their account signs in on a new device | System | All Settings |
| newExtReach | How Callers Reach New Extensions | Phone: ringing | All Settings |
| notReadyFeeDollars | Not Ready at Pickup: Suggested Fee | Payments | All Settings |
| oceanAlonePriceOn | Ocean Balls: Price When Booked Alone | Bookings | All Settings |
| oceanAlonePrices | Ocean Balls: Price When Booked Alone (Balls and Dollars, One per Line) | Bookings | All Settings |
| oceanPriceChangeLine | Ocean Balls: Say the New Price When the Balloon Is Removed | Phone: menus | All Settings |
| oceanSecondDay | Ocean Balls on the Second Day | Offers | All Settings |
| oceanTakenLineOn | Ocean Balls Taken a Moment Ago: Say the Closest Packs Line | Phone: offers | All Settings |
| oceanTakenThen | Ocean Balls Taken a Moment Ago: Then | Phone: offers | All Settings |
| offerFourthSundayOn | Offer Fourth Sunday On | Offers and discounts | its own page |
| offersIntro | Offers page: line at the top | Offers and discounts | its own page |
| offersStacking | How offers combine | Offers and discounts | All Settings |
| offerThuSunOn | Offer Thu Sun On | Offers and discounts | its own page |
| offerWordsDraft | Draft words for the offer note and name (waits for Abraham) | Offers and discounts | its own page |
| offerWordsOnNumberChange | Offer Words When an Offer Number Changes | Offers | All Settings |
| officeDiscountMax | Secretary: biggest discount allowed (dollars; empty = no limit) | Payments | All Settings |
| officeDiscountMaxPercent | Secretary May Give a Discount up to (Percent, 0 Is Owner Only) | Offers | All Settings |
| officeDiscountsOn | Secretary can add discounts | Payments | All Settings |
| officeDraftPrompts | Hotline prompts: Secretary may draft prompt wording (not publish) | Phone: voice | All Settings |
| officeSendsInvoices | Secretary May Send Books Invoices | Payments | All Settings |
| offlineAwaitingReview | Offline Payments Wait for Owner Review | Payments | All Settings |
| offlineBankTransferOn | Bank Transfer as a Way to Record a Payment | Payments | All Settings |
| offlineReceiptOn | Receipt Email for Hand Payments | Payments | All Settings |
| offlineReceiptSubject | Hand payment receipt subject (approved) | Payments | its own page |
| offlineReceiptSubjectDraft | Hand payment receipt subject (draft) | Payments | its own page |
| offlineReceiptWords | Hand payment receipt words (approved) | Payments | its own page |
| offlineReceiptWordsDraft | Hand payment receipt words (draft) | Payments | its own page |
| offlineReferenceRequired | Reference Number for Offline Payments | Payments | All Settings |
| oldSolaSalesMode | Sola Sales From Before Nov 29 Not on Their Order | Payments | All Settings |
| onTheWayAutoTemplate | Out for Delivery: Automatic Text Template | Phone: call log | All Settings |
| operatorAcceptPrompt | Operator Accept Prompt | Phone: ringing | its own page |
| operatorAcceptText | Old staff accept words (not in use) | Phone: ringing | not changeable |
| operatorMode | Operator Mode | Phone: ringing | its own page |
| operatorTargets | Operator Targets | Phone: ringing | its own page |
| optionalQuoteLinesOn | Optional Lines on Saved Quotes (Not in the Total) | Bookings | All Settings |
| optionLayers | Extra options for the deep check settings (rules by channel, item, customer, order, dates, times, Shabbos and Yom Tov; who may change each). Edited on the Options page. | Owner: extra options | All Settings |
| optionRules | Option rules: where and when another value applies (each setting's Options screen) | Bookings | its own page |
| orderArchiveOn | Owner Can Archive Finished Orders (Hidden from Lists, Everything Kept) | Orders | All Settings |
| orderBufferDaysOn | Buffer Days on One Order (Days Held Before Delivery and After Pickup) | Bookings | All Settings |
| orderChecklistOn | Orders: Color-Coded Checklist on Each Order | Orders | All Settings |
| orderCoordinatorOn | Orders: Project Name and Coordinator Across Many Orders | Orders | All Settings |
| orderDuplicateOn | Duplicate Order | Orders | All Settings |
| orderEditConflictCheckOn | Edit Order: refuse a save when someone else changed the order meanwhile | Bookings | All Settings |
| orderEmailHistoryOn | Orders: Email History on the Order Page | Texts and emails | All Settings |
| orderFieldHistoryOn | Keep a Change History for Every Order Field | Bookings | All Settings |
| orderLostOn | Orders: Mark an Order as Lost (with a Reason) | Orders | All Settings |
| orderLostReopenOn | Staff Can Mark an Order Lost or Declined, and Reopen It, with a Reason | Orders | All Settings |
| orderNumberPrefix | Order number prefix | Bookings | its own page |
| orderPrefixShow | Order number prefix: where it shows | Bookings | All Settings |
| orderPrefixWords | How customers see the order number (approved) | Bookings | its own page |
| orderPrefixWordsDraft | How customers see the order number (draft) | Bookings | its own page |
| ordersBulkOn | Orders List: Bulk Actions | Orders | All Settings |
| ordersColumnsPickOn | Orders List: Choose Columns | Orders | All Settings |
| ordersCsvColumnsOff | Orders CSV: columns switched off | Orders | its own page |
| ordersDueColumnOn | Orders List: Amount Due Column | Orders | All Settings |
| ordersNoDeleteOn | Orders can never be deleted (the database refuses; cancel instead) | Bookings | All Settings |
| ordersSavedViewsOn | Orders List: Saved Views | Orders | All Settings |
| orderStatusRulesOn | Refuse Order Status Changes That Skip a Step | Bookings | All Settings |
| ordersTermsFilterOn | Orders List: Terms Filter | Orders | All Settings |
| orderStopGapDays | Text rules: "Reply STOP to opt out." again after (days without an order text) | Texts and emails | All Settings |
| orderTbdOn | Orders: Time to Be Decided | Orders | All Settings |
| orderTemplatesOn | Order Templates | Orders | All Settings |
| orderThreadOn | Orders: Team Notes Thread on Each Order | Orders | All Settings |
| orderTipsOn | Tip Line on the Order | Payments | All Settings |
| orderWatchNumbers | Watch List: Alert Me on Any Order From These Numbers (one per line) | Texts and emails | All Settings |
| orgBillingDetailsOn | Customers: Purchase Order Details and Consolidated Billing | Customers | All Settings |
| outageImportOn | Paper Order Import After an Outage | Bookings | All Settings |
| overbookingMode | Booking Beyond Stock to Sub-Rent | Bookings | All Settings |
| overbookItems | Items That May Be Booked Beyond Stock (Item Number: Extra Units, One per Line) | Bookings | All Settings |
| overrideReasonRequiredOn | Every discount needs a reason | Payments | All Settings |
| ownerAlertRoutes | Messages and triggers: Owner alerts (on or off, email or text, who gets them, the info@ texts number) | Texts and emails | All Settings |
| ownerCodeEmail | Sign-in: email for the Owner's sign-in codes (blank = today's address) | Sign-in | All Settings |
| ownerPastDayBooking | New Booking: the Owner Can Book a Past Day (Logged) | Bookings | All Settings |
| ownerPhoneFallback | Owner's Phone for Payment Tests (When Not Set in Vercel) | Payments | All Settings |
| ownerUsername | Owner sign-in username | Sign-in | its own page |
| ownTriggersSendOn | Messages and triggers: your own triggers send | Texts and emails | All Settings |
| packageChoices | Package Choices, One a Line (Party Pack: Castle Bounce House \| Princess Bounce House) | Bookings | All Settings |
| packageContents | What Each Package Contains (Package Item Number: Item Numbers and How Many) | Bookings | All Settings |
| packageContentsOrder | Order of Each Package's Items on the Packing List, One a Line (Party Pack: Maze, Slide) | Delivery | All Settings |
| packageExtras | Package Add-Ons and Services, One a Line (Party Pack: offer Ball Pit; remind Setup) | Bookings | All Settings |
| packageExtrasOn | New Booking Reminds Staff of a Package's Add-Ons and Service | Bookings | All Settings |
| packageLinkOn | Packages: New Booking Link for Each Package | Catalog | All Settings |
| packagesOn | Packages Count the Items in Them (a Package Needs Every Item in It Free) | Bookings | All Settings |
| packageUnpackOn | Change a Package on One Order Only | Bookings | All Settings |
| packingListOn | Deliveries: the day's packing list (going out and coming back) | Delivery | All Settings |
| packingListPartsOn | Packing List Shows Accessories and Package Contents | Delivery | All Settings |
| paddleBoatLaterFrom | Paddle boats: the lower price starts from boat number | Offers and discounts | All Settings |
| paddleBoatLaterPriceCents | Paddle boats: price of each boat from the lower-price boat on (cents) | Offers and discounts | All Settings |
| paddleBoatPriceCents | Paddle boats: price of each of the first boats on an order (cents; empty = the item's catalog price) | Offers and discounts | All Settings |
| paddleBoatPriceMode | Paddle Boats: Price of the First Boats | Offers | All Settings |
| paddlePriceMismatchWarn | Paddle Boats: Warn When the Catalog Price Is Not the Price Charged | Offers | All Settings |
| paddleTierTable | Paddle Boat Price Table (Blank Is the Two Prices) | Offers | All Settings |
| pageLoadTargetSeconds | Website speed: target seconds for a page to load on a phone (blank = no target) | System | All Settings |
| paidCalendarLabel | Paid page: the Add to Calendar link's words | Payments | All Settings |
| paidCalendarOn | Paid page and receipt email: Add to Calendar file | Payments | All Settings |
| paidConfirmedLine | After paying: the confirmed line over the order | Texts and emails | All Settings |
| paidNeedsApprovalOn | Paid features need an approval date before they are turned on | Sign-in | All Settings |
| paidPendingPage | After Paying: Show a Waiting Page Until Sola's Approval Is Recorded | Payments | All Settings |
| paidPendingWordsDraft | After Paying: Waiting Page Draft Words ({order} = the Order) | Payments | All Settings |
| paidPromoSkipOptedIn | After payment, Line 8: skip it for callers who already get promotions | Phone: after payment | All Settings |
| paidReceiptPdfLabel | Paid page: the receipt PDF link's words | Payments | All Settings |
| paidReceiptPdfOn | Paid page and receipt email: receipt PDF | Payments | All Settings |
| parkEventsOn | Park Events Mark | Calendar | All Settings |
| parkPlaces | Park Events: Park Names | Calendar | All Settings |
| pastCustomerMinOrders | Past Customers: Past Orders Needed | Offers and discounts | All Settings |
| pastCustomerPercent | Past Customers: Suggested Percent Off | Offers and discounts | All Settings |
| pastCustomerPromoOn | Offers: Suggested Discount for Past Customers | Offers and discounts | All Settings |
| pastOrderImportOn | Paper Order Import Also Records Past Orders from Before the System | Bookings | All Settings |
| pauseCalendarSync | Pause: Google Calendar sync | System | All Settings |
| pauseEmails | Pause: all emails (Resend); sign-in codes still go | System | All Settings |
| pausesOn | Pauses: pause automatic messages for one order or one customer | System | All Settings |
| pauseTexts | Pause: all texts (Twilio); sign-in codes still go | System | All Settings |
| pauseWeather | Pause: weather and wind alerts | System | All Settings |
| payAddButtonOn | Payment link: show the "add more time" button | Payments | All Settings |
| payAddMaxUses | Payment link: how many times the button can be used | Payments | All Settings |
| payAddMinutes | Payment link: minutes the "add more time" button adds | Payments | All Settings |
| payAddWarnMinutes | Payment link: show the button when this many minutes are left | Payments | All Settings |
| payAnswerBudgetMs | Card Try Answer: Time Budget (ms) | Payments | All Settings |
| payBreakdownPickupLine | Payment link email and receipt: the pickup date after each day (kept = today, removed, custom = your words below) | Texts and emails | All Settings |
| payBreakdownPickupWords | Payment list: your words for the pickup date (used with custom; must have {date}) | Texts and emails | All Settings |
| payCheckBudgetMs | Card Try Check: Time Budget (ms) | Payments | All Settings |
| payCheckFailedWindowMinutes | Sola Could Not Be Checked: Window (minutes) | Payments | All Settings |
| payClosedNotice | Payment link: notice on Shabbos and Yom Tov | Texts and emails | All Settings |
| payClosedReopenNotice | Payment link: notice when Shabbos and Yom Tov are back to back | Texts and emails | All Settings |
| payDeclineMinutes | Payment link: minutes added after a declined card | Payments | All Settings |
| payDialTimeLimitSeconds | Sola Phone Line: Longest Call (seconds) | Payments | All Settings |
| payDialTimeoutSeconds | Sola Phone Line: Ring Time (seconds) | Payments | All Settings |
| payEmailFailed | Payment Link Email Failed: What the Caller Gets | Phone: after payment | All Settings |
| payEndLegWaitMs | End the Payment Call Leg: Wait (ms) | Payments | All Settings |
| payLegJoinMode | Card Payment Line: How the Sola Call Learns the Hold Line Ended | Payments | All Settings |
| payLinkAmountCheck | Paid Less on Sola's Card Page: Say the Amount Was Changed (Owner Email) | Payments | All Settings |
| payLinkBillingBox | Payment Link: the Billing Address Box | Payments | All Settings |
| payLinkCloseBeforeCutoffMinutes | Payment Link Closes Before the Cut-Off (Minutes) | Payments | All Settings |
| payLinkCutoffMode | Payment Link Closes Before the Shabbos Cut-Off | Payments | All Settings |
| payLinkNoNumberSubjectDraft | Payment Link Email Subject Without the Order Number: Draft Words | Payments | All Settings |
| payLinkNoNumberTextDraft | Payment Link Text Without the Order Number: Draft Words | Payments | All Settings |
| payLinkNumberAfterPayment | Order Number Only After Payment (Phone Payment Link Text and Email) | Payments | All Settings |
| payLinkOwnMethodsOn | Show your own payment methods on the payment link | Payments | its own page |
| payLinkOwnMethodsTitle | Payment link: heading above your own payment methods (draft) | Payments | its own page |
| payLinkPrefillSkip | Payment Link Card Page: Fields Left Blank (Blank = Fill In Everything) | Payments | All Settings |
| payLinkPreviewBots | Payment link: link-preview robots to ignore (one per line) | Payments | All Settings |
| payLinkQrOn | Payment Link QR Code on the Order Page | Payments | All Settings |
| payLinkRealOpenOnly | Payment link: count it as opened only when the customer really opens it | Payments | All Settings |
| payLinkReopenRule | Payment link after Shabbos or Yom Tov opens again (q21 = right after the closed days end, next_working_day = at business hours on the first open day) | Payments | All Settings |
| payLinkSplitHoldMinutes | More Than One Card: Minutes Held for the Next Card | Payments | All Settings |
| payLinkSplitMaxCards | More Than One Card: Most Cards per Order | Payments | All Settings |
| payLinkSplitMinDollars | More Than One Card: Smallest Amount per Card (Dollars) | Payments | All Settings |
| payLinkSplitOn | Payment Link: Pay with More Than One Card | Payments | All Settings |
| payLinkSplitWords | More than one card box words (approved) | Payments | its own page |
| payLinkSplitWordsDraft | More than one card box words (draft) | Payments | its own page |
| payLinkStarMainMenu | Payment Link Menu: Star Goes to the Main Menu | Payments | All Settings |
| payLinkTextFailEmail | Payment Link Text Failed: Send to the Email on File | Payments | All Settings |
| paymentExceptionsDays | Payment Exceptions List: Days to Look Back | Payments | All Settings |
| paymentExceptionsOn | Payment Exceptions List | Payments | All Settings |
| paymentExceptionsStuckMinutes | Payment Exceptions List: Minutes Before a Refund Counts as Stuck | Payments | All Settings |
| paymentMethodList | Payment methods (list) | Payments | its own page |
| paymentPlanLinkPart | Payment Plan: Payment Link Takes the Next Part | Payments | All Settings |
| paymentPlanOn | Payment Plans in Parts (Owner Only) | Payments | All Settings |
| paymentPolicies | Payment policies list | Payments | its own page |
| paymentPoliciesOn | Payment Policies per Customer | Payments | All Settings |
| paymentPolicyPerOrderOn | Payment Policy for One Order | Payments | All Settings |
| paymentReceivedTextOnShabbos | Payment Received Text on Shabbos or Yom Tov | Payments | All Settings |
| paymentReminderBeforeDeposit | Payment Reminder Emails: Amount Before the Deposit Is Paid | Payments | All Settings |
| paymentReminderDays | Payment Reminder Emails: Days Before the Due Day | Payments | All Settings |
| paymentReminderMax | Payment Reminder Emails: Most Sends per Order | Payments | All Settings |
| paymentRemindersOn | Payment Reminder Emails | Payments | All Settings |
| paymentReminderSubject | Payment reminder email subject (approved) | Payments | its own page |
| paymentReminderSubjectDraft | Payment reminder email subject (draft) | Payments | its own page |
| paymentReminderTextsOn | Payment Reminder Texts | Payments | All Settings |
| paymentReminderTextWords | Payment reminder text (approved) | Payments | its own page |
| paymentReminderTextWordsDraft | Payment reminder text (draft) | Payments | its own page |
| paymentReminderWords | Payment reminder email words (approved) | Payments | its own page |
| paymentReminderWordsDraft | Payment reminder email words (draft) | Payments | its own page |
| paymentTestNumbers | Card payment test numbers | Payments | its own page |
| payMethodChangeOn | Change Payment Method After Payment | Payments | All Settings |
| payMethodChangeOwnerOnly | Change Payment Method: Owner Only | Payments | All Settings |
| payNowNoCardGo | Payment Link Email Failed, No Card Payment by Phone: What the Caller Gets | Phone: after payment | All Settings |
| payPreviousTrySlackSeconds | Card Try: Gap Before the Previous Try (seconds) | Payments | All Settings |
| payQrOn | Orders: Pay Link QR Code on the Order Page | Orders | All Settings |
| payRefusedShabbesOrder | Friday Order Refused for Shabbos: Pay After Shabbos or Cancel | Payments | All Settings |
| payReopenHolidayOverrides | Payment Link After Shabbos and Yom Tov: Per Holiday (Name = Minutes or Next Morning) | Payments | All Settings |
| payReopenWindowMinutes | Payment link: minutes it stays open after Shabbos or Yom Tov | Payments | All Settings |
| payReviewPageMode | Payment link: straight to the secure card page while there is no Terms box (direct), or always our review page with the Setup box (review) | Payments | All Settings |
| payShabbesNotice | Payment link: notice on Shabbos | Texts and emails | All Settings |
| paySolaNoticeAlertMinutes | Refused Sola Notice: Email at Most Every (minutes) | Payments | All Settings |
| payStartEachTime | Payment link: the start-paying minutes each time (off = once per link) | Payments | All Settings |
| payStartMinutes | Payment link: minutes when the customer starts paying | Payments | All Settings |
| payTipBase | Tip at Checkout: Percent Of | Payments | All Settings |
| payTipChoices | Tip at Checkout: Choices (Up to 5, Comma Separated) | Payments | All Settings |
| payTipCustomOn | Tip at Checkout: Customer's Own Amount | Payments | All Settings |
| payTipGoesTo | Tip at Checkout: Who Gets It | Payments | All Settings |
| payTipHeading | Tip at checkout heading (approved) | Payments | its own page |
| payTipHeadingDraft | Tip at checkout heading (draft) | Payments | its own page |
| payTipMaxDollars | Tip at Checkout: Largest Tip (Dollars) | Payments | All Settings |
| payTipMode | Tip at Checkout: Percent or Dollars | Payments | All Settings |
| payTipOn | Payment Link: Tip at Checkout | Payments | All Settings |
| payTryLookbackHours | Card Tries: Look Back (hours) | Payments | All Settings |
| payVoidTimeoutMs | Sola Void: Wait for Answer (ms) | Payments | All Settings |
| payWatchStopMinutes | Card Try Watch: Stop After (minutes) | Payments | All Settings |
| payWindowEndRule | Payment Link After Shabbos: Extra Minutes Past the End Time | Payments | All Settings |
| payYomTovIntoShabbosNotice | Payment Link: Notice When Yom Tov Ends on Shabbos (yomtov or shabbos) | Payments | All Settings |
| pciReminderMonth | Yearly Card Security Self-Check: Reminder Month | Payments | All Settings |
| pciSaqNote | Card Security Self-Check: Note (Date and Who) | Payments | All Settings |
| phoneAddAnotherCats | Categories That Offer Add Another After Each Item (Category Numbers) | Phone: booking | All Settings |
| phoneAddressLookupOn | Checkout: address lookup by phone number | Phone: checkout | its own page |
| phoneAttractionLines | Key 2 and key 6: recordings per attraction | Phone: menus | its own page |
| phoneAttractionTypes | Attractions on keys 2 and 6 | Phone: bookings | its own page |
| phoneBalloonList | Jumping balloons on the phone (order and on/off) | Phone: bookings | its own page |
| phoneBlockedAction | What blocked callers get | Phone: ringing | its own page |
| phoneBlockedLine | Line for blocked callers | Phone: ringing | its own page |
| phoneBookAheadDays | Phone booking window: days ahead instead of months | Bookings | its own page |
| phoneBookAheadMonths | Phone booking window: months ahead | Bookings | its own page |
| phoneBookEarliestDays | Phone booking window: earliest day (days from today) | Bookings | its own page |
| phoneBookWindowByCategory | Phone booking window for each category | Bookings | its own page |
| phoneBox18NoKeyBooks | Box 18: No Key Books the Date | Phone: bookings | All Settings |
| phoneCacheSeconds | Phone Recordings: Seconds to Keep the Loaded List (0 = Off) | Phone: timing | All Settings |
| phoneCardOptionNoKey | Card payment offer (box 140), no key: the card or the payment link | Phone: timing | All Settings |
| phoneCardProvider | Card payment service on the phone | Payments | its own page |
| phoneCardStopMinutes | Phone card payments: minutes before the Shabbos cut-off with no new card payment | Payments | All Settings |
| phoneCartLeftTemplate | Text After a Hang-Up with Items in the Cart: Template | Phone: checkout | All Settings |
| phoneCatsMore | More categories on key 9 | Phone: bookings | its own page |
| phoneCatsMoreKey | More Categories Key on the Categories Menu | Phone: booking | All Settings |
| phoneCheckoutBreakdownOn | Checkout: what the total includes (box 56) | Phone: checkout | its own page |
| phoneCheckoutDirectionsOn | Checkout: delivery instructions question (box 34) | Phone: checkout | its own page |
| phoneCheckoutSmsFirst | Order texts question before the delivery instructions | Phone: checkout | its own page |
| phoneClosingMinutes | Shabbos closing line: minutes before shkiah the phone closes orders and payments | Phone: timing | All Settings |
| phoneCouponKey | Coupon by Phone Keypad: Cart Key | Phone: booking | All Settings |
| phoneCouponOn | Coupon by Phone Keypad | Phone: booking | All Settings |
| phoneCutoffMinutes | Phone Cutoff Minutes | Hours and calendar | its own page |
| phoneDepositOn | Phone Card Payment Takes the Deposit | Payments | All Settings |
| phoneDiscountSay | Phone Says the Customer Discount (Box 156): When | Offers | All Settings |
| phoneEmailEndings | Email endings on the keypad | Phone: catalog | its own page |
| phoneErrorAction | After a system error | Phone: errors | its own page |
| phoneErrorLine | Line on a system error | Phone: errors | its own page |
| phoneExtraBalloonsOn | Extra balloons on the phone | Phone: booking | All Settings |
| phoneHangupBackupMinutes | Caller hung up during a phone card payment: last backup Sola check (minutes) | Payments | All Settings |
| phoneHangupCheck1Minutes | Caller hung up during a phone card payment: first Sola check (minutes after the hang-up) | Payments | All Settings |
| phoneHangupCheck2Minutes | Caller hung up during a phone card payment: second Sola check, then the hold is released if not paid (minutes) | Payments | All Settings |
| phoneKey9Mode | Main Menu Key 9: Feedback and Comments | Phone: menus | All Settings |
| phoneKeypadOnly | Spoken questions answered on the keypad only (name, email; empty = spoken as today) | Phone: timing | All Settings |
| phoneLinkHoldMinutes | Payment Link Hold: Phone (Minutes) | Payments | All Settings |
| phoneMenuNames | Phone menu names in the call log | Phone | its own page |
| phoneMenuNoKeyEnd | Main menu, no key: what happens at the end | Phone: timing | All Settings |
| phoneMenuNoKeyEndLine | Main menu, no key: the line played first at the end (a slot name, or none) | Phone: timing | All Settings |
| phoneMutzeRegularWeeks | Phone offers Mutze Shabbos on regular weeks | Offers and discounts | not changeable |
| phoneNoKeyEnd | Every other screen, no key: what happens at the end | Phone: timing | All Settings |
| phoneNoKeyEndLine | Every other screen, no key: the line played first at the end (a slot name, or none) | Phone: timing | All Settings |
| phoneNoKeyLine | Every other screen, no key: the line before the screen plays again (a slot name, or none) | Phone: timing | All Settings |
| phoneNoKeyVoicemailBox | No key or wrong keys: the voicemail box used when the ending is voicemail | Phone: timing | All Settings |
| phoneOfferLaserMaxSets | Phone Offer Laser Max Sets | Phone: offers | its own page |
| phoneOfferLaserSetOn | Phone Offer Laser Set On | Phone: offers | its own page |
| phoneOfferNearestAfter | Phone Offer Nearest After | Phone: offers | its own page |
| phoneOfferNearestBefore | Phone Offer Nearest Before | Phone: offers | its own page |
| phoneOfferOceanItems | Phone Offer Ocean Items | Phone: offers | its own page |
| phoneOfferOceanOn | Phone Offer Ocean On | Phone: offers | its own page |
| phoneOfferOceanRepeat | Phone Offer Ocean Repeat | Phone: offers | its own page |
| phoneOfferSecondDayOn | Phone Offer Second Day On | Phone: offers | its own page |
| phoneOfferSecondOneOn | Phone Offer Second One On | Phone: offers | its own page |
| phoneOfferTakenDaysOnlySingle | Item Taken: Nearest Days Only for Items With No Other Size | Phone: offers | All Settings |
| phoneOfferTakenOrder | Phone Offer Taken Order | Phone: offers | its own page |
| phoneOfferTakenPerCategory | Item Taken: Order per Category | Phone: offers | All Settings |
| phonePayBlockHours | Phone Pay Block Hours | Payments | its own page |
| phonePayCallsPerDay | Phone Pay Calls Per Day | Payments | its own page |
| phonePayChoiceNoKey | Pay by card or payment link choice, no key: the link or the card | Phone: timing | All Settings |
| phonePayDeclineHangupSeconds | Phone Pay Decline Hangup Seconds | Payments | its own page |
| phonePayDeclinesBlockOn | Card by Phone: Enforce the Declines Limit (Block the Number, Offer the Payment Link) | Payments | All Settings |
| phonePayDeclinesPerDay | Card by Phone: Declines per Number in the Block Window (Used Only When Enforced) | Payments | All Settings |
| phonePayEmailsOff | Phone Pay Emails Off | Payments | its own page |
| phonePayHoldLine | Phone Pay Hold Line | Payments | its own page |
| phonePayHoldLineOn | Phone Pay Hold Line On | Payments | its own page |
| phonePayHoldMaxWait | Phone Pay Hold Max Wait | Payments | its own page |
| phonePayLinkMode | Phone Orders: Payment Link or Staff Call Back First | Phone: checkout | All Settings |
| phonePayMatchByOrder | Phone Card Payment: Match by Order Number | Payments | All Settings |
| phonePayPinOneTimeUrl | Sola PIN Key Tones From a One-Time Link | Payments | All Settings |
| phonePayRetryWaitSeconds | Phone Pay Retry Wait Seconds | Payments | its own page |
| phonePaySameAmountRoute | Phone Card Payment: Same Amount Tries | Payments | All Settings |
| phonePaySilenceSeconds | Phone Pay Silence Seconds | Payments | its own page |
| phonePaySolaNoResultMinutes | Phone Pay Sola No Result Minutes | Payments | its own page |
| phonePayTriesPerCall | Phone Pay Tries Per Call | Payments | its own page |
| phonePromoJoinMode | After Payment, Line 8: How Key 1 Signs Up | Phone: after payment | All Settings |
| phoneQtyAsk | Categories that ask the quantity | Phone: bookings | its own page |
| phoneSayChanukahDay | Dates on Chanukah: Say the Day of Chanukah | Phone: voice | All Settings |
| phoneSaysDiscount | Say the discount on the phone (box 156) | Offers and discounts | its own page |
| phoneSaysWhichDiscount | Phone Says Which Discount Was Used (Draft Lines) | Offers | All Settings |
| phoneScreensEditorOn | Use the Phone screens editor (its new controls on the phone line) | Phone: booking | All Settings |
| phoneScreensEditorScope | Phone screens editor switch covers (new = only the new controls, all = every Phone screens change, split = two switches) | Phone: booking | All Settings |
| phoneScreensOldChangesOn | Phone screens: changes made before December 2 play (used only when the editor switch covers is split) | Phone: booking | All Settings |
| phoneScreenTiming | No key: a screen's own values (one screen a line) | Phone: timing | All Settings |
| phoneSetupCats | Setup Offer on the Phone: Only for These Categories (Category Numbers) | Phone: checkout | All Settings |
| phoneSetupOfferOn | Setup Offer on the Phone (Box 34, Key 2) | Phone: checkout | All Settings |
| phoneSiteQuestions | Site Questions Before the Total (Surface and Power) | Phone: checkout | All Settings |
| phoneSmsConsentNoKey | Order texts question, no key: no texts, or ask once more (never yes) | Phone: timing | All Settings |
| phoneStarHouseMode | Star on the House Number Screen | Phone: address | All Settings |
| phoneStarNowHouseUnit | Star at once on house number and unit | Phone: address | its own page |
| phoneStarUnitMode | Star on the Unit Screen | Phone: address | All Settings |
| phoneStepDeadlineSeconds | Phone step time limit: seconds before a slow step answers on its own (0 = off) | Phone: errors | All Settings |
| phoneStreetLetters | Letters compared in the keypad street search | Phone: address | its own page |
| phoneStreetMatchesMax | Street search: most matches read | Phone: address steps | its own page |
| phoneTermsTries | Rental terms: tries (no key or a wrong key) before the call ends | Phone: timing | All Settings |
| phoneThuSunOn | Thursday to Sunday on the Phone | Phone: offers | All Settings |
| phoneUnitRequiredOn | Unit required when the directory lists units | Phone: checkout | its own page |
| phoneUnknownStepAction | After an unknown step | Phone: errors | its own page |
| phoneUnknownStepLine | Line on an unknown step | Phone: errors | its own page |
| phoneVmAccessCode | Staff voicemail by phone: the access code pressed during the general voicemail greeting | Phone: timing | All Settings |
| phoneWaitOutLines | Lines that wait out a call ended early with ringing (ring keys, comma between; 4 = customer service) | Phone: timing | All Settings |
| phoneWelcomeBackCalls | Welcome back: earlier calls counted | Phone: bookings | its own page |
| phoneWelcomeBackDays | Welcome back: days back (0 = no limit) | Phone: bookings | its own page |
| phoneWelcomeBackOn | Welcome back (unfinished cart) on | Phone: bookings | its own page |
| phoneWindowFromAdmin | Phone booking window: the phone uses the months or days set in Admin | Phone: booking | All Settings |
| phoneWithheldList | Withheld caller IDs | Phone: ringing | its own page |
| phoneWrongKeyEnd | Wrong key: what happens after the limit | Phone: timing | All Settings |
| phoneWrongKeyEndLine | Wrong key: the line played after the limit, before the ending (a slot name, or none) | Phone: timing | All Settings |
| phoneWrongKeyLimit | Wrong key: how many in a row before the ending (0 = no limit) | Phone: timing | All Settings |
| phoneWrongKeyLine | Wrong key: the line (a slot name, or none) | Phone: timing | All Settings |
| phoneZipMenu | Zip menu towns on the phone | Phone: address | its own page |
| photoTypesOn | Deliveries: Ask What Each Photo Shows (Setup, Condition, Damage, Other) | Delivery | All Settings |
| pickupSheetAgreeWords | Customer Pickup Sheet: Agreement Line (Approved) | Customer words | its own page |
| pickupSheetAgreeWordsDraft | Customer Pickup Sheet: Agreement Line (Draft) | Customer words | its own page |
| pickupSheetDateWords | Customer Pickup Sheet: Date Line (Approved) | Customer words | its own page |
| pickupSheetDateWordsDraft | Customer Pickup Sheet: Date Line (Draft) | Customer words | its own page |
| pickupSheetIntroWords | Customer Pickup Sheet: Opening Words (Approved) | Customer words | its own page |
| pickupSheetIntroWordsDraft | Customer Pickup Sheet: Opening Words (Draft) | Customer words | its own page |
| pickupSheetOn | Orders: Customer Pickup Sheet | Orders | All Settings |
| pickupSheetPrintedNameWords | Customer Pickup Sheet: Printed Name Line (Approved) | Customer words | its own page |
| pickupSheetPrintedNameWordsDraft | Customer Pickup Sheet: Printed Name Line (Draft) | Customer words | its own page |
| pickupSheetSignatureWords | Customer Pickup Sheet: Signature Line (Approved) | Customer words | its own page |
| pickupSheetSignatureWordsDraft | Customer Pickup Sheet: Signature Line (Draft) | Customer words | its own page |
| pickupSheetTitleWords | Customer Pickup Sheet: Title (Approved) | Customer words | its own page |
| pickupSheetTitleWordsDraft | Customer Pickup Sheet: Title (Draft) | Customer words | its own page |
| poNumberOn | PO Number on Orders | Payments | All Settings |
| posAlternativesOn | New Booking: show the nearest other sizes and days when an item has none free | Bookings | All Settings |
| posAvailableSize | New booking: size of the "available" number | Bookings | All Settings |
| posItemPhotosOn | New booking: show item photos | Bookings | All Settings |
| posPayChoicesOff | New booking: payment choices switched off | Orders | its own page |
| posPickerStyle | New Booking: Item List Style | Bookings | All Settings |
| posQuotesOn | New Booking: Save as Quote, with a version for each save | Bookings | All Settings |
| posReadBackOn | New Booking: read the order back to the customer and tick Confirmed before booking | Bookings | All Settings |
| postEventChargesOn | Charges After the Event (Owner Review) | Payments | All Settings |
| previewNoMoney | Preview Site Never Moves Money | Payments | All Settings |
| previewNoRealSends | Preview site: never send real texts or emails | System | All Settings |
| priceFormulaOn | Price by Hand Box Works Out a Short Sum (3 * 85 - 10%) | Payments | All Settings |
| priceHistoryOn | Scheduled price changes (Catalog, Price History) | Payments | All Settings |
| priceRuleVersionsOn | Each Order Line Keeps the Price Rule and Version That Priced It | Bookings | All Settings |
| pricesFromCatalogInLines | Delivery Prices Follow Admin in Recorded Lines | Phone: voice | All Settings |
| priceTaxDisplay | Staff Price Checks Show Prices with Tax added or included | Payments | All Settings |
| priceTraceOn | Show Why This Price on the Order Page | Bookings | All Settings |
| pricingOrderSpec71 | Work Out Totals in the Documents' Order (Discounts After Delivery and Fees, One Sales Tax) | Payments | All Settings |
| privacyEraseOn | Customers: Erase Personal Details button (Owner, typed confirmation) | Customers | All Settings |
| privacyRequestDueDays | Privacy requests: days to answer a request | System | All Settings |
| privacyRequestLogOn | Privacy requests: keep a log of requests (Owner only) | System | All Settings |
| problemAlertPhotoKinds | Deliveries: Which Photos Go With a Problem (All or Damage Only) | Delivery | All Settings |
| problemAlertPhotos | Deliveries: Photos With the Problem Email to the Owner (Off, Links or Attach) | Delivery | All Settings |
| problemPhotoRequired | Deliveries: Photo Required Before Reporting a Problem | Delivery | All Settings |
| problemTypesOn | Deliveries: Kinds of Problems (Not Ready for Pickup, Damage, No Access, Injury, Other) | Delivery | All Settings |
| promoCodesOn | Check Coupon Codes (No Customer Box Yet) | Offers | All Settings |
| promoEndHour | Promo texts: stop at this hour (21 = 9 PM; never later) | Texts and emails | All Settings |
| promoSecondNumber | Promotions: a second Twilio number (used only when its Owner switch is on; costs money) | Texts and emails | All Settings |
| promosPerYear | Promo texts per customer per year (most) | Offers and discounts | All Settings |
| promoStartHour | Promo texts: earliest hour (8 = 8 AM; never earlier) | Texts and emails | All Settings |
| pronunciations | Pronunciation: how the live voice says a word | Phone | its own page |
| pullKits | Pull Sheet: What Goes With Each Item | Deliveries | All Settings |
| pullOnlyOn | Things to Bring (Not Charged) | Orders | All Settings |
| pullSheetImageSize | Pull Sheet: Picture Size | Deliveries | All Settings |
| pullSheetOn | Pull Sheet | Deliveries | All Settings |
| pullSplitMultiples | Pull Sheet: List Multiples One by One | Deliveries | All Settings |
| pullStages | Pull Sheet Stages | Deliveries | All Settings |
| quoteAcceptBodyWords | Quote: Accept Online: Words Above the Name Box (Approved) | Customer words | its own page |
| quoteAcceptBodyWordsDraft | Quote: Accept Online: Words Above the Name Box (Draft) | Customer words | its own page |
| quoteAcceptButtonWords | Quote: Accept Online: Button (Approved) | Customer words | its own page |
| quoteAcceptButtonWordsDraft | Quote: Accept Online: Button (Draft) | Customer words | its own page |
| quoteAcceptDoneWords | Quote: Accept Online: After Accepting (Approved) | Customer words | its own page |
| quoteAcceptDoneWordsDraft | Quote: Accept Online: After Accepting (Draft) | Customer words | its own page |
| quoteAcceptHeadingWords | Quote: Accept Online: Heading (Approved) | Customer words | its own page |
| quoteAcceptHeadingWordsDraft | Quote: Accept Online: Heading (Draft) | Customer words | its own page |
| quoteAcceptOnlineOn | Quotes: Customer Can Accept Online | Bookings | All Settings |
| quoteAutoRemindChannel | Quote reminder: by text, email or both | Website: switches | All Settings |
| quoteAutoRemindOn | Quote reminder sent automatically (ideas #9) | Website: switches | All Settings |
| quoteAutoRemindWords | Quote reminder: your words ({name}, {number}, {date}, {phone}) | Website: words | All Settings |
| quoteExpiryDays | Quote Tools: Days a Quote Stays Open | Bookings | All Settings |
| quoteExpiryFrom | Quote Tools: Count the Days From | Bookings | All Settings |
| quoteExpiryLineDraft | Quote Tools: End Date Line (Draft) | Bookings | All Settings |
| quoteExpiryListOn | Quotes: All Upcoming End Dates in One List | Bookings | All Settings |
| quoteHoldMode | Quote Holds: Who May Put a Quote's Items on Hold | Bookings | All Settings |
| quoteHoldsInquiryOn | Quotes: Quote Holds a Website Inquiry | Bookings | All Settings |
| quoteReminderDays | Quote Tools: Remind Days Before the End | Bookings | All Settings |
| quoteSendOn | Calculator Quote: Send Quotes to Customers by Email | Bookings | All Settings |
| quoteSubjectDraft | Quote email subject (draft words) | Customer words | All Settings |
| quoteToolsOn | Quote Tools | Bookings | All Settings |
| quoteWordsApproved | Quote email: subject and words approved (only then can it be sent) | Customer words | All Settings |
| quoteWordsDraft | Quote email words above the items (draft words) | Customer words | All Settings |
| rainAlert | Rain alert the day before (W5) | Website: switches | All Settings |
| rainAlertChannel | Rain alert: by text, email or both | Website: switches | All Settings |
| rainAlertCustomer | Rain alert: tell the customer (needs your own words below) | Website: switches | All Settings |
| rainAlertPercent | Rain alert: chance of rain that counts (percent, 10 to 100) | Website: switches | All Settings |
| rainAlertWords | Rain alert: your words to the customer ({date}, {chance}, {phone}) | Website: words | All Settings |
| rateRules | More Item Price Rules, One a Line (Castle Bounce House: hour = $40) | Payments | All Settings |
| rateRulesOn | More Item Price Rules (Hourly, Weekly, Fixed, Area, Customer Type, Package) | Payments | All Settings |
| readOnlyUsersOn | Look-Only Sign-Ins (Read-Only Staff) | System | All Settings |
| reauthMinutes | Sign-In: Ask Again After This Many Minutes | System | All Settings |
| reauthOn | Sign-In: Ask for the Password Again Before Refunds, Role Changes and Downloads | System | All Settings |
| recalcTotalsOn | Recalculate Totals Button on Unpaid Orders (Owner Only) | Payments | All Settings |
| receiptKnownEmail | Receipt by Email: Customer With an Email on File | Phone: after payment | All Settings |
| receiptLastLine | Receipt email: the last line (due = Total due, paid = Total paid when paid in full, both) | Texts and emails | All Settings |
| receiptRefLineOn | Receipt Shows the Transaction Number and Balance | Payments | All Settings |
| receiptRefWords | Receipt transaction number and balance line (approved) | Payments | its own page |
| receiptRefWordsDraft | Receipt transaction number and balance line (draft) | Payments | its own page |
| recordFilesOn | Orders and Customers: Files (Including Files That Came with Texts) | Orders | All Settings |
| recordingAlertEmailOn | Email the Owner When a Recording Needs Changing | Phone: voice | All Settings |
| recordingFlags | Recordings that need a new recording (automatic) | Phone: voice | not changeable |
| recordingLinks | Settings spoken inside recordings | Phone: voice | its own page |
| recordingValues | The value each recording was made with (automatic) | Phone: voice | not changeable |
| recurringOrdersOn | Repeat an Order Every Week or Month (Each Repeat Held, Not Charged) | Orders | All Settings |
| referralRewardDollars | Referral Rewards: Reward in Dollars | Customers | All Settings |
| referralRewardsOn | Customers: Referral Rewards | Customers | All Settings |
| refundOwnerAboveDollars | Refunds Above This Amount: Owner Only | Payments | All Settings |
| refundReasonRequired | Refund Needs a Reason | Payments | All Settings |
| rentalBufferDays | Cleaning Days After Pickup (Item Number, or c: and a Category Number, Then the Days) | Bookings | All Settings |
| rentalBuffersOn | Cleaning Days After Pickup Hold the Unit | Bookings | All Settings |
| rentalDeliveryWindow | Rental days: delivery window | Bookings | its own page |
| rentalLifecycleOn | Show Each Order's Step on the Rental Lifecycle | Orders | All Settings |
| rentalPickupBy | Rental days: pickup time | Bookings | its own page |
| rentalPickupRules | Rental days: pickup rule for each weekday | Bookings | its own page |
| rentalSameDayReuse | Rental days: same-day reuse | Bookings | its own page |
| rentalTypeTimes | Rental days: each item type's own times | Bookings | its own page |
| reopenAfter | Reopen After | Hours and calendar | its own page |
| reopenExtraMinutes | Reopen Extra Minutes | Hours and calendar | its own page |
| reopenNameAfterYomTov | Closed greeting: the evening a weekday Yom Tov ends is called | Phone: errors | All Settings |
| requestRefOn | Problems: add the request reference so it can be found in Vercel's logs | System | All Settings |
| restTextHold | Shabbos and Yom Tov: hold promotions only (promos_only = today) or every text except codes (all) | Texts and emails | All Settings |
| resumeTakenEach | Welcome Back: Item Taken Screen for Each Taken Item | Phone: menus | All Settings |
| resumeTakenMeanwhile | Welcome Back: Old Items Taken Meanwhile | Phone: menus | All Settings |
| retentionReviewYears | System Status: count texts, calls and voicemails older than (years; 0 = off) | System | All Settings |
| retiredSlots | Lines Retired by the Owner | Phone: voice | All Settings |
| returnChecklistOn | Deliveries: Return Checklist at Pickup (Returned, Damaged, Missing) | Delivery | All Settings |
| reviewAskOn | Messages and Triggers: ask for a review after pickup | Texts and emails | All Settings |
| reviewChannel | Review request: by text, email or both | Texts and emails | All Settings |
| reviewDaysAfter | Review request: days after pickup | Texts and emails | All Settings |
| reviewEveryMonths | Review request: at most once per customer in this many months | Texts and emails | All Settings |
| reviewLink | Review request: the Google review link (put {link} in the words) | Texts and emails | All Settings |
| reviewWordsApproved | Review request: words approved (only then is it sent) | Customer words | All Settings |
| reviewWordsDraft | Review request: the words (draft) | Customer words | All Settings |
| ringAccept2 | Ring Accept2 | Phone: ringing | its own page |
| ringAccept4 | Ring Accept4 | Phone: ringing | its own page |
| ringAccept5 | Ring Accept5 | Phone: ringing | its own page |
| ringAccept6 | Ring Accept6 | Phone: ringing | its own page |
| ringAccept8 | Ring Accept8 | Phone: ringing | its own page |
| ringAfterFrom0 | Ring After From0 | Phone: ringing | its own page |
| ringAfterFrom2 | Ring After From2 | Phone: ringing | its own page |
| ringAfterFrom4 | Ring After From4 | Phone: ringing | its own page |
| ringAfterFrom5 | Ring After From5 | Phone: ringing | its own page |
| ringAfterFrom6 | Ring After From6 | Phone: ringing | its own page |
| ringAfterFrom8 | Ring After From8 | Phone: ringing | its own page |
| ringAfterHours0 | Ring After Hours0 | Phone: ringing | its own page |
| ringAfterHours2 | Ring After Hours2 | Phone: ringing | its own page |
| ringAfterHours4 | Ring After Hours4 | Phone: ringing | its own page |
| ringAfterHours5 | Ring After Hours5 | Phone: ringing | its own page |
| ringAfterHours6 | Ring After Hours6 | Phone: ringing | its own page |
| ringAfterHours8 | Ring After Hours8 | Phone: ringing | its own page |
| ringAfterTo0 | Ring After To0 | Phone: ringing | its own page |
| ringAfterTo2 | Ring After To2 | Phone: ringing | its own page |
| ringAfterTo4 | Ring After To4 | Phone: ringing | its own page |
| ringAfterTo5 | Ring After To5 | Phone: ringing | its own page |
| ringAfterTo6 | Ring After To6 | Phone: ringing | its own page |
| ringAfterTo8 | Ring After To8 | Phone: ringing | its own page |
| ringAnnounce0 | Ring Announce0 | Phone: ringing | its own page |
| ringAnnounce2 | Ring Announce2 | Phone: ringing | its own page |
| ringAnnounce4 | Ring Announce4 | Phone: ringing | its own page |
| ringAnnounce5 | Ring Announce5 | Phone: ringing | its own page |
| ringAnnounce6 | Ring Announce6 | Phone: ringing | its own page |
| ringAnnounce8 | Ring Announce8 | Phone: ringing | its own page |
| ringAttempts0 | Ring Attempts0 | Phone: ringing | its own page |
| ringAttempts2 | Ring Attempts2 | Phone: ringing | its own page |
| ringAttempts4 | Ring Attempts4 | Phone: ringing | its own page |
| ringAttempts5 | Ring Attempts5 | Phone: ringing | its own page |
| ringAttempts6 | Ring Attempts6 | Phone: ringing | its own page |
| ringAttempts8 | Ring Attempts8 | Phone: ringing | its own page |
| ringErevBefore0 | Ring Erev Before0 | Phone: ringing | its own page |
| ringErevBefore2 | Ring Erev Before2 | Phone: ringing | its own page |
| ringErevBefore4 | Ring Erev Before4 | Phone: ringing | its own page |
| ringErevBefore5 | Ring Erev Before5 | Phone: ringing | its own page |
| ringErevBefore6 | Ring Erev Before6 | Phone: ringing | its own page |
| ringErevBefore8 | Ring Erev Before8 | Phone: ringing | its own page |
| ringErevTo0 | Ring Erev To0 | Phone: ringing | its own page |
| ringErevTo2 | Ring Erev To2 | Phone: ringing | its own page |
| ringErevTo4 | Ring Erev To4 | Phone: ringing | its own page |
| ringErevTo5 | Ring Erev To5 | Phone: ringing | its own page |
| ringErevTo6 | Ring Erev To6 | Phone: ringing | its own page |
| ringErevTo8 | Ring Erev To8 | Phone: ringing | its own page |
| ringErevToSummer0 | Ring Erev To Summer0 | Phone: ringing | its own page |
| ringErevToSummer2 | Ring Erev To Summer2 | Phone: ringing | its own page |
| ringErevToSummer4 | Ring Erev To Summer4 | Phone: ringing | its own page |
| ringErevToSummer5 | Ring Erev To Summer5 | Phone: ringing | its own page |
| ringErevToSummer6 | Ring Erev To Summer6 | Phone: ringing | its own page |
| ringErevToSummer8 | Ring Erev To Summer8 | Phone: ringing | its own page |
| ringExtraLines | Added extensions | Phone: ringing | its own page |
| ringExtraRoutes | Added extensions: which phones they ring | Phone: ringing | its own page |
| ringFallback2 | Ring Fallback2 | Phone: ringing | its own page |
| ringFallback4 | Ring Fallback4 | Phone: ringing | its own page |
| ringFallback5 | Ring Fallback5 | Phone: ringing | its own page |
| ringFallback6 | Ring Fallback6 | Phone: ringing | its own page |
| ringFallback8 | Ring Fallback8 | Phone: ringing | its own page |
| ringLine2Visible | Key 2 Instructions Not Ready: Ring the Instructions Line | Phone: ringing | All Settings |
| ringMode2 | Ring Mode2 | Phone: ringing | its own page |
| ringMode4 | Ring Mode4 | Phone: ringing | its own page |
| ringMode5 | Ring Mode5 | Phone: ringing | its own page |
| ringMode6 | Ring Mode6 | Phone: ringing | its own page |
| ringMode8 | Ring Mode8 | Phone: ringing | its own page |
| ringName0 | Ring Name0 | Phone: ringing | its own page |
| ringName2 | Ring Name2 | Phone: ringing | its own page |
| ringName4 | Ring Name4 | Phone: ringing | its own page |
| ringName5 | Ring Name5 | Phone: ringing | its own page |
| ringName6 | Ring Name6 | Phone: ringing | its own page |
| ringName8 | Ring Name8 | Phone: ringing | its own page |
| ringName9 | Ring Name9 | Phone: ringing | its own page |
| ringNumber0 | Ring Number0 | Phone: ringing | its own page |
| ringNumber2 | Ring Number2 | Phone: ringing | its own page |
| ringNumber4 | Ring Number4 | Phone: ringing | its own page |
| ringNumber5 | Ring Number5 | Phone: ringing | its own page |
| ringNumber6 | Ring Number6 | Phone: ringing | its own page |
| ringNumber8 | Ring Number8 | Phone: ringing | its own page |
| ringOn0 | Ring On0 | Phone: ringing | its own page |
| ringOn2 | Ring On2 | Phone: ringing | its own page |
| ringOn4 | Ring On4 | Phone: ringing | its own page |
| ringOn5 | Ring On5 | Phone: ringing | its own page |
| ringOn6 | Ring On6 | Phone: ringing | its own page |
| ringOn8 | Ring On8 | Phone: ringing | its own page |
| ringShowHotline0 | Ring Show Hotline0 | Phone: ringing | its own page |
| ringShowHotline2 | Ring Show Hotline2 | Phone: ringing | its own page |
| ringShowHotline4 | Ring Show Hotline4 | Phone: ringing | its own page |
| ringShowHotline5 | Ring Show Hotline5 | Phone: ringing | its own page |
| ringShowHotline6 | Ring Show Hotline6 | Phone: ringing | its own page |
| ringShowHotline8 | Ring Show Hotline8 | Phone: ringing | its own page |
| ringTargets2 | Ring Targets2 | Phone: ringing | its own page |
| ringTargets4 | Ring Targets4 | Phone: ringing | its own page |
| ringTargets5 | Ring Targets5 | Phone: ringing | its own page |
| ringTargets6 | Ring Targets6 | Phone: ringing | its own page |
| ringTargets8 | Ring Targets8 | Phone: ringing | its own page |
| routeAvgMph | Route Planner: Average Speed (Miles an Hour) | Deliveries | All Settings |
| routeCostPerMile | Route Planner: Cost per Mile | Deliveries | All Settings |
| routePlannerOn | Route Planner | Deliveries | All Settings |
| routeRoadFactor | Route Planner: Road Miles per Straight Mile | Deliveries | All Settings |
| routeSkipVehicles | Route Planner: Vehicles Left out of One Click | Deliveries | All Settings |
| routeStartTime | Deliveries: Route Start Time (HH:MM, 24-hour; empty = not shown) | Delivery | All Settings |
| routeStopMinutes | Route Planner: Minutes on Site | Deliveries | All Settings |
| runningLateButton | Deliveries: Running Late Button (Empty = Off) | Delivery | All Settings |
| runningLateChannel | Deliveries: Running Late Sent By (Text, Email or Both) | Delivery | All Settings |
| runningLateMaxPerStop | Deliveries: Running Late Sends per Stop per Day | Delivery | All Settings |
| runningLateMinutes | Deliveries: Running Late Minute Choices | Delivery | All Settings |
| runningLateWho | Deliveries: Who Can Send Running Late (All or Office) | Delivery | All Settings |
| safetyRulesChannel | Safety rules link: by text, email or both | Website: switches | All Settings |
| safetyRulesDraw | Safety rules page: drawn signature | Website: switches | All Settings |
| safetyRulesOnline | Safety rules signed online before delivery (W2; needs Documents on) | Website: switches | All Settings |
| safetyRulesPageWords | Safety rules page: your words (one 'name: words' per line) | Website: words | All Settings |
| safetyRulesRemindOn | Safety rules: remind once the day before if not signed | Website: switches | All Settings |
| safetyRulesRemindWords | Safety rules reminder: your words ({date}, {link}) | Website: words | All Settings |
| safetyRulesTemplate | Safety rules: the document template number to use (Documents page) | Website: switches | All Settings |
| safetyRulesWords | Safety rules link: your words ({date}, {link}) | Website: words | All Settings |
| salesItemsOn | Sales Items Take From Supplies Stock | Bookings | All Settings |
| salesItemSupplies | Sales Items and Their Supply (One per Line) | Bookings | All Settings |
| salesRepsOn | Orders: Sales Rep on Each Order | Orders | All Settings |
| salesTaxByCounty | Sales tax by the delivery county (on or off) | Bookkeeping | its own page |
| salesTaxCountyRates | Sales tax rate of each county | Bookkeeping | its own page |
| salesTaxNewFrom | New Sales Tax Rate: From Date | Payments | All Settings |
| salesTaxNewPercent | New Sales Tax Rate (Percent, Blank Is Off) | Payments | All Settings |
| salesTaxPercent | Sales tax (percent) | Fees and tax | its own page |
| sameDayCloseAreas | Same Day Close Areas | Hours and calendar | its own page |
| sameDayCutoff | Same Day Cutoff | Hours and calendar | its own page |
| sameDayCutoffErev | Same Day Cutoff Erev | Hours and calendar | its own page |
| sameDayHoursClose | Same Day Hours Close | Hours and calendar | its own page |
| sameDayHoursFar | Same Day Hours Far | Hours and calendar | its own page |
| savedCardWaitsForSola | Saved Card Charge: Wait for Sola's Records (Card Approved) | Payments | All Settings |
| savedVenuesOn | Orders: link an order to one of its customer's saved venues | Customers | All Settings |
| scanOn | Scanning and Labels | Deliveries | All Settings |
| scheduledTextsOn | Messages: Send Later | Phone: call log | All Settings |
| schedulerCron | Scheduler (free Cloudflare): how often it calls the site (applied at the next live build) | System | All Settings |
| screenLabelRenames | Screen Label Renames | Look | All Settings |
| screenLabelsOn | Rename Screen Labels | Look | All Settings |
| screenSafetyMode | Phone screens: unsafe changes at Make Live (block = refuse every problem, block_critical = refuse only loops, no way out and keys to a missing screen, warn = warn only) | Phone: menus | All Settings |
| searchKindsOff | Search: kinds of results switched off | Orders | its own page |
| seasonalJoinConfirmOn | Seasonal offers: sign-up confirmation text | Texts and promotions | All Settings |
| seasonalJoinConfirmScope | Sign-up confirmation switch covers: JOIN/START texts and the phone line (asBuilt), or every channel with the website (all) | Texts and promotions | All Settings |
| secondDayLineDate | Date on the Second Day Line | Payments | All Settings |
| secondPhoneTextsOn | Texts: a Customer's Extra Phones | Phone: call log | All Settings |
| securityDepositMethod | Security Deposit: How Much | Payments | All Settings |
| securityDepositOn | Security Deposits | Payments | All Settings |
| securityDepositValue | Security Deposit: Amount or Percent | Payments | All Settings |
| sensitiveSwitchGuard | Safety check before turning on recording, Google voice, card payments, Stripe or live refunds | Sign-in | not changeable |
| seoHomeDescription | Home page: description in Google | Website: search listing | All Settings |
| seoHomeTitle | Home page: title in Google and the browser tab | Website: search listing | All Settings |
| seoPrivacyDescription | Privacy Policy page: description in Google | Website: search listing | All Settings |
| seoPrivacyTitle | Privacy Policy page: title in Google and the browser tab | Website: search listing | All Settings |
| seoSmsTermsDescription | Text message terms page: description in Google | Website: search listing | All Settings |
| seoSmsTermsTitle | Text message terms page: title in Google and the browser tab | Website: search listing | All Settings |
| seoTermsDescription | Terms and Conditions page: description in Google | Website: search listing | All Settings |
| seoTermsTitle | Terms and Conditions page: title in Google and the browser tab | Website: search listing | All Settings |
| seoTextAlertsDescription | Text updates sign-up page: description in Google | Website: search listing | All Settings |
| seoTextAlertsTitle | Text updates sign-up page: title in Google and the browser tab | Website: search listing | All Settings |
| serviceToItemOn | Make Catalog Item From a Custom Line | Orders | All Settings |
| settingChangeRoles | Who may change a setting besides the Owner (each setting's Options screen) | Bookings | its own page |
| settingScopes | Older where, when and who list (new rules go in Option Rules; clear this once moved) | System | All Settings |
| setupAdminOn | Setup Offered in Admin New Booking | Payments | All Settings |
| setupCountRule | Setup Price: Items Counted | Payments | All Settings |
| setupDaysRule | Setup Price on a Booking of Several Days | Payments | All Settings |
| setupPhoneOn | Setup Offered on the Phone | Payments | All Settings |
| setupPriceByCategory | Setup Price per Item by Category (Category = Cents) | Payments | All Settings |
| setupPriceMode | Setup: tiered (first item + each additional) or flat (one price whatever the item count) | Payments | All Settings |
| setupTempPrice | Setup: price for everyone for now, in dollars (empty = the Services price) | Payments | All Settings |
| setupTempUntil | Setup: that price until (Eastern, e.g. 2026-12-10 or 2026-12-10T18:00; empty = until changed back) | Payments | All Settings |
| setupWebsiteOn | Setup Offered on the Website Pay Page | Payments | All Settings |
| shabbesSaveMinutes | Shabbes Save Minutes | Hours and calendar | its own page |
| shabbosTimesByCategory | Closed Day Kept From the Day Before: Times by Category | Offers | All Settings |
| sharedNumbers | Business numbers: shared numbers | Phone | its own page |
| shiftReminderLines | Shift Reminder Texts: Workers and Start Times | Phone: call log | All Settings |
| shiftReminderMinutes | Shift Reminder Texts: Minutes Before (0 = Off; Costs Money per Text) | Phone: call log | All Settings |
| shiftReminderWords | Shift Reminder Texts: Words | Phone: call log | All Settings |
| shortLinkHosts | Short Links: Other Approved Websites | Texts and promotions | All Settings |
| shortLinksOn | Promotions: Our Own Short Links | Texts and promotions | All Settings |
| shortNoticeAlertHours | Short-Notice Booking Text: Hours Ahead (0 = Off) | Phone: call log | All Settings |
| signatureAtDelivery | Deliveries: customer signature on the driver's phone (off, optional, required before Delivered) | Delivery | All Settings |
| signatureWordsApproved | Deliveries: signature words approved (only then is the signature box shown) | Customer words | All Settings |
| signatureWordsDraft | Deliveries: the words the customer signs under (draft) | Customer words | All Settings |
| signDocsOn | Documents to Sign | Orders | All Settings |
| signedCopyPdfOn | Order page: Signed Terms with a PDF copy of each acceptance | Payments | All Settings |
| signInCodeEmailSubject | Sign-in: subject of the emailed code (blank = today's; keep {code}) | Sign-in | All Settings |
| signInCodeEmailWords | Sign-in: words of the emailed code (blank = today's; keep {code} and {minutes}) | Sign-in | All Settings |
| signInCodeMinutes | Sign-in: minutes a code works | Sign-in | its own page |
| signInCodeSends | Sign-in: codes one person can ask for in 10 minutes | Sign-in | its own page |
| signInCodeTextWords | Sign-in: words of the texted code (blank = today's; keep {code} and {minutes}) | Sign-in | All Settings |
| signInCodeTries | Sign-in: wrong tries for one code | Sign-in | its own page |
| signInCodeTriesPerDay | Sign-in: wrong codes in 24 hours before the lock | Sign-in | All Settings |
| signInLockMinutes | Sign-in: minutes locked after too many wrong passwords | Sign-in | its own page |
| signInMinChars | Sign-in: shortest password (characters) | Sign-in | its own page |
| signInPassTries | Sign-in: wrong passwords before the lock | Sign-in | All Settings |
| signInSessionHours | Sign-in: hours a normal sign-in lasts | Sign-in | its own page |
| signInWays | Sign-in: the ways each role may sign in | Sign-in | its own page |
| signupCodeMode | Text sign-up code box: today (open sign-up on the live site), draft (code check with the draft words), own (code check with your own words), off (homepage sign-up box hidden) | Website: text updates page | All Settings |
| signupCodeOwnWords | Text sign-up code box: your own words, one "name: words" per line (used with own; empty = today) | Website: text updates page | All Settings |
| signupCodesPerIpHour | Text sign-up codes: most codes from one internet address in an hour | Website: switches | All Settings |
| signupCodesPerPhoneHour | Text sign-up codes: most codes to one phone number in an hour | Website: switches | All Settings |
| signupCodeWrongTries | Text sign-up codes: wrong tries before a code ends | Website: switches | All Settings |
| signupConfirmEveryJoin | Website sign-up confirmation text: on every re-join (off = the first time ever only) | Website: text updates page | All Settings |
| signupYesAskText | Text sign-up, YES way: the text asking to reply YES (empty = the YES way cannot run) | Website: text updates page | All Settings |
| signupYesPageLine | Text sign-up, YES way: the line on the page after that text (empty = the YES way cannot run) | Website: text updates page | All Settings |
| siteA11yExtrasOn | Keyboard and screen-reader helps (skip link, sample number read as an example) | Website: switches | All Settings |
| siteA11yStatement | Accessibility statement: your words (empty = the draft, shown on the preview site only) | Website: pages | All Settings |
| siteA11yStatementOn | Accessibility statement page (/accessibility) | Website: pages | All Settings |
| siteAdsId | Google Ads code (AW-...), empty = none | Website: switches | All Settings |
| siteAfterHoursLine | After-hours line under the hours (your words; empty = none) | Website: pages | All Settings |
| siteAnalyticsOn | Google Analytics, Google Ads or Meta pixel, after a cookie notice (free; live site only; Off = none, today) | Website: switches | All Settings |
| siteAnalyticsPrivacyLine | Privacy Policy: your line about analytics, ad codes and heat maps (shown only while analytics is on; empty = draft on previews, none on the live site) | Website: words | All Settings |
| siteAnnouncements | Seasonal announcements: one per line, start date \| end date \| words | Website: pages | All Settings |
| siteAnnouncementsOn | Seasonal announcements on the home page (each shows only between its dates) | Website: pages | All Settings |
| siteAnnouncementStyle | Announcements: a banner at the top (today) or a popup window once per visit | Website: pages | All Settings |
| siteApiPartnerPerHour | Partner access: questions per partner key per hour | Website: pages | All Settings |
| siteApiPartners | Partner access: one partner per line as partner name \| key (key 24 to 100 letters, digits, - or _) | Website: pages | All Settings |
| siteApiPartnersOn | Partner access: partners with a key may ask whether an item is free on a date (/api/v1/availability; Off = not available, today) | Website: pages | All Settings |
| siteAreaAlsoTitle | Service Area: small label in the second card | Website: home page | All Settings |
| siteAreaCardStyle | Service Area: card style (today = hero style C, A = soft white, B = yellow top accent) | Website: switches | All Settings |
| siteAreaKicker | Service Area: small label above the title | Website: home page | All Settings |
| siteAreaLayout | Service Area: town tiles layout (grid = today, list) | Website: look | All Settings |
| siteAreaLineMode | Service Area: the line under the towns (kept = today, removed, own) | Website: switches | All Settings |
| siteAreaLineOwn | Service Area: your own line under the towns (used with own) | Website: switches | All Settings |
| siteAreaMain | Service Area: main area (big name in the first card) | Website: home page | All Settings |
| siteAreaMainLabel | Service Area: small label in the first card | Website: home page | All Settings |
| siteAreaMainSub | Service Area: line under the main area | Website: home page | All Settings |
| siteAreaRegion | Service Area: the county line under the towns | Website: home page | All Settings |
| siteAreaTitle | Service Area: title | Website: home page | All Settings |
| siteAreaTowns | Service Area: nearby towns (one per line) | Website: home page | All Settings |
| siteAreaUnsupported | Service area: places not served, never shown or promised on the website (one per line; empty = none) | Website: words | All Settings |
| siteAreaZipLabel | Service area: your words before the ZIP codes (empty = the draft, preview site only) | Website: words | All Settings |
| siteAreaZips | Service area: ZIP codes served, shown under the towns (empty = none, today) | Website: words | All Settings |
| siteAuditOn | Website Check: accessibility, search and speed (ideas #16 and #17) | Website: switches | All Settings |
| siteAuditSlowMs | Website Check: a page is slow over (milliseconds) | Website: switches | All Settings |
| siteAvailabilityInfoOn | Item pages: a Check a Date box that says likely free or likely booked, only as a guide (Off = availability never shown, today) | Website: pages | All Settings |
| siteAvailabilityWords | Check a Date box: your words (label, button, free, booked, note, badDate), one per line as name: words (empty = the draft, preview site only) | Website: pages | All Settings |
| siteBlogOn | Blog: a Party Ideas and News page (/blog) listing your pages marked as posts (Off = no page, today) | Website: pages | All Settings |
| siteBlogPosts | Blog posts: one per line, the page's address from Your pages \| its date (for example summer-party-ideas \| 2026-12-03) | Website: pages | All Settings |
| siteBlogWords | Blog page: your words (heading, intro, more), one per line as name: words (empty = the draft, preview site only) | Website: pages | All Settings |
| siteBookPathTarget | Booking addresses (/book, /booking, /reserve, /order): where they go | Website: switches | All Settings |
| siteBundleBuilderOn | Party packages page: build your own package | Website: switches | All Settings |
| siteBundleRules | Build your own package: discount rules (items \| percent or dollars) | Website: switches | All Settings |
| siteBusinessAddress | Business details: the address the website shows (empty = none) | Website: business details | All Settings |
| siteBusinessEmail | Business details: the email address the website shows | Website: business details | All Settings |
| siteBusinessPhone | Business details: the phone number the website shows | Website: business details | All Settings |
| siteCallBandButton | Yellow call band: the Call button | Website: home page | All Settings |
| siteCallCardLabel | Hero card: small label above the phone number | Website: home page | All Settings |
| siteCatalogAgain | Catalog card: message when that email already got it today | Website: catalog card | All Settings |
| siteCatalogApiOn | Catalog for the future apps (/api/v1/catalog, read only, public details only) | Website: pages | All Settings |
| siteCatalogBadEmail | Catalog card: message for an email address that is not valid | Website: catalog card | All Settings |
| siteCatalogBadPhone | Catalog card: message for a phone number that is not valid | Website: catalog card | All Settings |
| siteCatalogCardOn | Home page: catalog card (Email me / Text me the catalog) | Website: switches | All Settings |
| siteCatalogEmailButton | Catalog card: email button | Website: catalog card | All Settings |
| siteCatalogEmailHint | Catalog card: light grey hint in the email box | Website: catalog card | All Settings |
| siteCatalogFailed | Catalog card: message when it could not be sent | Website: catalog card | All Settings |
| siteCatalogLineMode | Catalog line: email us (today) or the catalog card's form only | Website: look | All Settings |
| siteCatalogPhoneHint | Catalog card: light grey hint in the phone box | Website: catalog card | All Settings |
| siteCatalogPreset | Catalog card: look (today, compact, bright) | Website: look | All Settings |
| siteCatalogReplyAskedLine | Catalog card, reply way: the line on the page after that text is sent (empty = not approved yet) | Website: switches | All Settings |
| siteCatalogReplyAskText | Catalog card, reply way: the text asking to reply CATALOG (empty = not approved yet) | Website: switches | All Settings |
| siteCatalogSendsPerAddressPerDay | Catalog card: most sends from one internet address in 24 hours | Website: switches | All Settings |
| siteCatalogSent | Catalog card: message after the catalog is emailed | Website: catalog card | All Settings |
| siteCatalogTextAgain | Catalog card: message when that number already got it today | Website: catalog card | All Settings |
| siteCatalogTextButton | Catalog card: text button | Website: catalog card | All Settings |
| siteCatalogTextMode | Catalog card: how Text Me the Catalog checks the number (today, code, email only, reply) | Website: switches | All Settings |
| siteCatalogTextSent | Catalog card: message after the catalog is texted | Website: catalog card | All Settings |
| siteCatalogToolsOn | Category pages: search, sort, list or grid view, badges and featured items (Off = the plain list, today) | Website: pages | All Settings |
| siteCatalogToolsWords | Category page tools: your words (search, searchButton, sort, sortOrder, sortName, sortPrice, view, grid, list, none, featured), one per line as name: words (empty = the draft, preview site only) | Website: pages | All Settings |
| siteCategoryPagesOn | Category pages: a page for each active catalog category (/categories/name) | Website: pages | All Settings |
| siteCategorySeo | Category pages: category name \| search title \| search description, one per line | Website: pages | All Settings |
| siteClarityId | Microsoft Clarity project code (free heat maps), empty = none | Website: switches | All Settings |
| siteClosures | Closures: one per line, start date \| end date \| words (shown in the hours list between those dates) | Website: pages | All Settings |
| siteClosuresOn | Hours section: holiday and temporary closure lines with dates, and an after-hours line (today: none, the phone handles holidays) | Website: pages | All Settings |
| siteCollections | Collections: one per line as Collection name \| address-word \| item, item, item | Website: pages | All Settings |
| siteCollectionsOn | Collections: pages for hand-picked groups of rentals (Off = no collection pages, today) | Website: pages | All Settings |
| siteColors | Business details: the brand colors (name and code, one per line) | Website: business details | All Settings |
| siteCompareMax | Compare: up to how many items | Website: switches | All Settings |
| siteCompareOn | Compare rentals side by side (ideas #3) | Website: switches | All Settings |
| siteCompareWords | Compare: your words (heading, pick, button, price, size, link) | Website: words | All Settings |
| siteContactAddressLabel | Contact Us: label above the address | Website: home page | All Settings |
| siteContactAreaLabel | Contact Us: label above the service area | Website: home page | All Settings |
| siteContactBusinessLabel | Contact Us: label above the business name | Website: home page | All Settings |
| siteContactButtonOn | A Text Us and Call Us button in the corner of every page (opens the phone's own text or call screen) | Website: pages | All Settings |
| siteContactEmailLabel | Contact Us: label above the email address | Website: home page | All Settings |
| siteContactHoursLabel | Contact Us: label above the hours | Website: home page | All Settings |
| siteContactKicker | Contact Us: small label above the title | Website: home page | All Settings |
| siteContactPhoneLabel | Contact Us: label above the phone number | Website: home page | All Settings |
| siteContactTitle | Contact Us: title | Website: home page | All Settings |
| siteCookieChoicesLabel | Cookie notice: your label for the link under the footer that shows the notice again (empty = no link) | Website: words | All Settings |
| siteCookieWords | Cookie notice: your words (text, accept, decline), one per line as name: words (empty = nothing shows or loads) | Website: switches | All Settings |
| siteCouponFieldOn | Coupon code field on the price request form (ideas #10) | Website: switches | All Settings |
| siteCouponWords | Coupon code field: website words (field) | Website: words | All Settings |
| siteCustomerServiceLabel | Our Hours: label above customer service's hours | Website: home page | All Settings |
| siteErrorHeadingOwn | Page not found: your own heading (empty = Abraham's words) | Website: look | All Settings |
| siteErrorTextOwn | Page not found: your own line before the phone number (empty = Abraham's words) | Website: look | All Settings |
| siteFaq | Questions and answers: Q: question, then A: answer on the next line, a blank line between them | Website: pages | All Settings |
| siteFaqDatesOn | FAQ: use each question's Dates line (show it only between its dates) | Website: pages | All Settings |
| siteFaqOn | Questions and answers page (/faq), with search when there are more than 10 | Website: pages | All Settings |
| siteFaqSearchFrom | Questions and answers page: show the search box from this many questions | Website: pages | All Settings |
| siteFaqWords | Questions and answers page: your words (heading, intro, search, none, call), one per line as name: words (empty = the draft, preview site only) | Website: pages | All Settings |
| siteFinalCtaText | Home page: yellow call band sentence | Website: home page | All Settings |
| siteFinalCtaTitle | Home page: yellow call band heading | Website: home page | All Settings |
| siteFooterBlurb | Footer: short description under the name | Website: footer | All Settings |
| siteFooterContact | Footer: third column heading | Website: footer | All Settings |
| siteFooterExplore | Footer: first column heading | Website: footer | All Settings |
| siteFooterHoursAreaOn | Footer: office hours and service area (CF-3) | Website: pages | All Settings |
| siteFooterRentals | Footer: second column heading | Website: footer | All Settings |
| siteFormDownLine | Sign-up and catalog forms: the line when something fails (today, draft, own, errorpage) | Website: switches | All Settings |
| siteFormDownLineOwn | Sign-up and catalog forms: your own line when something fails ({phone} = our number) | Website: switches | All Settings |
| siteFunnelOn | Website Inquiries: show the website funnel (visits, inquiries, orders, sources; last 30 days) | Website: inquiry forms | All Settings |
| siteGa4Id | Google Analytics 4 code (G-...), empty = none | Website: switches | All Settings |
| siteGiftCardAmounts | Website gift cards: the amounts (whole dollars, commas) | Website: switches | All Settings |
| siteGiftCardCodeWords | Website gift cards: your words with the code ({code}, {amount}, {message}, {from}, {expires}, {phone}) | Website: words | All Settings |
| siteGiftCardCustomOn | Website gift cards: let the buyer type another amount | Website: switches | All Settings |
| siteGiftCardExpiryYears | Website gift cards: end date (none, or 9 years or more) | Website: switches | All Settings |
| siteGiftCardMax | Website gift cards: highest typed amount (dollars) | Website: switches | All Settings |
| siteGiftCardMin | Website gift cards: lowest typed amount (dollars) | Website: switches | All Settings |
| siteGiftCardRecipientOn | Website gift cards: ask who it is for and a short message | Website: switches | All Settings |
| siteGiftCardSendBy | Website gift cards: send the code by | Website: switches | All Settings |
| siteGiftCardsOn | Gift cards bought on the website (W3; needs Gift Cards on) | Website: switches | All Settings |
| siteGiftCardWords | Website gift cards page: your words (one 'name: words' per line) | Website: words | All Settings |
| siteGoogleFriday | Google business hours: Friday (out = today, earliest chatzos of the year, weekly = this week's chatzos) | Website: Google business details | All Settings |
| siteGoogleMapOn | Home page: Google map and profile link (ideas #18) | Website: switches | All Settings |
| siteGooglePlace | Google map: the place to show (as Google lists it) | Website: switches | All Settings |
| siteGoogleProfileUrl | Google map: your Google Business profile link | Website: switches | All Settings |
| siteGoogleWords | Google map: your words (heading, profile) | Website: words | All Settings |
| siteHeroCallButton | Home page: the Call button at the top | Website: home page | All Settings |
| siteHeroDelivery | Home page: delivery line in the Call to book card | Website: home page | All Settings |
| siteHeroExploreButton | Home page: the button to Our Rentals at the top | Website: home page | All Settings |
| siteHeroSticker | Hero: yellow sticker above the slogan | Website: home page | All Settings |
| siteHiddenItems | Items kept off the website (one item name per line; still in the catalog and on the phone; empty = every active item shows, today) | Website: pages | All Settings |
| siteHolyBannerDays | Shabbos and Yom Tov banner: days before to start showing | Website: switches | All Settings |
| siteHolyBannerOn | Home page: automatic Shabbos and Yom Tov banner (ideas #19) | Website: switches | All Settings |
| siteHolyBannerWords | Shabbos and Yom Tov banner: your words ({name}, {closes}, {opens}) | Website: words | All Settings |
| siteHomeSections | Home page: the sections, in order (add off to hide one) | Website: switches | All Settings |
| siteHoursHidden | Our Hours: lines to hide (names before the colon, one per line; empty = none) | Website: look | All Settings |
| siteHoursKicker | Our Hours: small label above the title | Website: home page | All Settings |
| siteHoursNote | Our Hours: the box beside the hours | Website: home page | All Settings |
| siteHoursTitle | Our Hours: title | Website: home page | All Settings |
| siteHoverPreviewOn | Category pages: show an item's description when the mouse is over it or it is selected (Off = names, photos and prices only, today) | Website: pages | All Settings |
| siteHowItWorksDelivery | How It Works: delivery sentence under the steps | Website: home page | All Settings |
| siteHowKicker | How It Works: small label above the title | Website: home page | All Settings |
| siteHowTitle | How It Works: title | Website: home page | All Settings |
| siteIconColor | Website icons: color (today) or black and white (the rental system document's version) | Website: look | All Settings |
| siteIconStyle | Website icons: line weight (regular = today, bold, thin) | Website: look | All Settings |
| siteInquiryDuplicateDays | Inquiry forms: a form from the same phone or email within this many days is linked to the first (no second alert) | Website: inquiry forms | All Settings |
| siteInquiryExtraOn | Contact form: also ask on-site contact, how many, delivery, surface, power, access, guests and a request-not-booking box (party planner; Off = the short form, today) | Website: inquiry forms | All Settings |
| siteInquiryExtraWords | Contact form extra questions: your words, one per line as name: words (empty = the draft, preview site only) | Website: inquiry forms | All Settings |
| siteInquiryFormOn | Contact inquiry form (/contact): a lead only, never a booking | Website: inquiry forms | All Settings |
| siteInquiryOrgFormOn | Schools, corporate and organizations inquiry form (/contact/organizations) | Website: inquiry forms | All Settings |
| siteInquiryPerIpHour | Inquiry forms: most forms from one internet address in an hour | Website: inquiry forms | All Settings |
| siteInquiryPerPhoneHour | Inquiry forms: most forms from one phone number in an hour | Website: inquiry forms | All Settings |
| siteInquiryPhotosOn | Contact form: customers may add up to 3 photos, seen only by staff (kept in the free photo storage; Off = no files, today) | Website: pages | All Settings |
| siteInquiryPhotoWords | Contact form photos: your words (label, help, tooBig, notPhoto), one per line as name: words (empty = the draft, preview site only) | Website: pages | All Settings |
| siteInquiryWords | Inquiry forms: your words, one per line as name: words (empty = the draft, shown on the preview site only) | Website: inquiry forms | All Settings |
| siteIntro | Home page: line under the slogan | Website: home page | All Settings |
| siteInvoiceDescription | Invoice page: the description for Google (empty = none) | Website: search listing | All Settings |
| siteInvoicePdfLabel | Customer invoice page: your words for the PDF button | Website: words | All Settings |
| siteInvoicePdfOn | Customer invoice page: Download as PDF button (ideas #20) | Website: switches | All Settings |
| siteInvoiceTitleStyle | Invoice page: the title (dot = today, bar, number) | Website: search listing | All Settings |
| siteItemBadges | Category pages: badges and featured items, one per line: item name \| badge words \| featured (both optional) | Website: pages | All Settings |
| siteItemCalendarMonths | Item pages calendar: how many months | Website: switches | All Settings |
| siteItemCalendarOn | Item pages: calendar of free dates (ideas #1) | Website: switches | All Settings |
| siteItemCalendarWords | Item pages calendar: your words (heading, free, booked, note) | Website: words | All Settings |
| siteItemDetailLabels | Item details: your field names, one per line as field: name (empty = the draft names, preview site only) | Website: pages | All Settings |
| siteItemDetails | Item details: one block per item (the item's name, then field: words lines), blocks separated by --- | Website: pages | All Settings |
| siteItemDetailsOn | Item pages: public details (capacity, ages, space, power, surface, wet or dry, safety, included, add-ons, getting ready, conditions) | Website: pages | All Settings |
| siteItemFilterAllLabel | Filters: the show-all pill, your words (empty = the draft, preview site only) | Website: pages | All Settings |
| siteItemFilters | Item tags for the filters: one "Item name \| Tag, Tag" per line | Website: pages | All Settings |
| siteItemFiltersOn | Category pages: filter pills from your item tags (Off = no filters, today) | Website: pages | All Settings |
| siteItemGallery | Item pages: photos and videos (Item \| link, link, ...) | Website: switches | All Settings |
| siteItemGalleryOn | Item pages: more photos and videos (ideas #5) | Website: switches | All Settings |
| siteItemPageDescription | Item pages: the description for Google ({item} = the item) | Website: pages | All Settings |
| siteItemPageSizeOn | Item pages: show the item's size | Website: pages | All Settings |
| siteItemPagesOn | Item pages: a page for each catalog item (/rentals/name) | Website: pages | All Settings |
| siteItemPageTitle | Item pages: the title ({item} = the item) | Website: pages | All Settings |
| siteItemQuantityOn | Item pages: show how many of the rental you own (never how many are free; Off = hidden, today) | Website: pages | All Settings |
| siteItemQuantityWords | Item count label: your words (empty = the draft, preview site only) | Website: pages | All Settings |
| siteItemSchemaOn | Item pages: product details for Google (ideas #17) | Website: switches | All Settings |
| siteItemSpace | Will it fit: each item's space (Item \| length \| width, feet) | Website: switches | All Settings |
| siteItemVideos | Item videos: one per line as item name \| YouTube or Vimeo link | Website: pages | All Settings |
| siteItemVideosOn | Item pages: show the video listed for an item (YouTube or Vimeo; Off = photos only, today) | Website: pages | All Settings |
| siteLeadPagesOn | Website Inquiries: note how many website pages the visitor saw before asking (Off = today) | Website: inquiry forms | All Settings |
| siteLeadPagesPrivacyLine | Privacy Policy: your line about the pages-seen count (shown only while that count is on; empty = draft on previews, none on the live site) | Website: words | All Settings |
| siteLeadScoreOn | Website Inquiries: show a lead score (Hot, Warm, Cool) on each inquiry | Website: inquiry forms | All Settings |
| siteLogoSizePct | Website logo: size in percent (100 = today) | Website: look | All Settings |
| siteLogoSkyFooter | Logo on light blue: in the website footer (instead of the written name) | Website: switches | All Settings |
| siteLogoSkyHeader | Logo on light blue: in the website header | Website: switches | All Settings |
| siteLogoSkyTab | Logo on light blue: as the browser tab icon | Website: switches | All Settings |
| siteLogoSource | Website logo: by link (today), by upload, or both (upload first) | Website: business details | All Settings |
| siteLogoUploaded | Website logo: the uploaded picture (set by Upload Logo at Admin > Website; empty = none) | Website: business details | All Settings |
| siteLogoUrl | Business details: the logo (a secure link to a picture; empty = today's logo) | Website: business details | All Settings |
| siteLoyaltyLineOn | Loyalty discount: show a line on the website | Website: switches | All Settings |
| siteLoyaltyMinOrders | Loyalty discount: past rentals needed | Website: switches | All Settings |
| siteLoyaltyOn | Loyalty discount for returning customers (ideas #12) | Website: switches | All Settings |
| siteLoyaltyPercent | Loyalty discount: percent off | Website: switches | All Settings |
| siteLoyaltyWords | Loyalty discount: website words (line, {percent}) | Website: words | All Settings |
| siteMediaDetails | Media library details (filled in by Upload Photo) | Website: look | All Settings |
| siteMediaLibraryOn | Media library at Admin > Website (title, type, size, width and height, upload date, where used) | Website: look | All Settings |
| siteMegaMenuLabel | Categories menu entry: your words (empty = the draft, preview site only) | Website: pages | All Settings |
| siteMegaMenuOn | Menu: a list of your category pages (Off = today's menu) | Website: pages | All Settings |
| siteMetaPixelId | Meta (Facebook) pixel code (numbers), empty = none | Website: switches | All Settings |
| siteMotzeiLineOn | Our Hours: show the Mutze Shabbos customer service line | Website: look | All Settings |
| siteNavLayout | Website menu: spread evenly (today) or to the left | Website: look | All Settings |
| siteNavLinks | Menu links: name \| address, one per line (top of every page and the footer) | Website: menu links | All Settings |
| siteOnlineBooking | Online booking (phase 1: off, or a preview only the Owner can try) | Website: switches | All Settings |
| siteOrderLookupOn | Check my order by number and phone (ideas #15; needs Abraham's approval) | Website: switches | All Settings |
| siteOrderLookupWords | Check my order: your words (one 'name: words' per line) | Website: words | All Settings |
| siteOrgCalloutOn | Home page: a short line for schools, camps and organizations with a button to their form (shows only while that form shows) | Website: inquiry forms | All Settings |
| sitePackagesPageOn | Party packages page (ideas #2) | Website: switches | All Settings |
| sitePackageWords | Party packages page: your words (one 'name: words' per line) | Website: words | All Settings |
| sitePageItemPricesOn | Your pages: show prices in the Items block | Website: pages | All Settings |
| sitePageMoves | Page moves: old page name \| new page name, one per line (a permanent move) | Website: pages | All Settings |
| sitePages | Your own pages (name \| Title \| on or off \| menu or no menu, then the text; --- between pages) | Website: pages | All Settings |
| sitePageSchedule | Page dates: page name \| start date \| end date (or - for no end), one per line | Website: pages | All Settings |
| sitePageScheduleOn | Your pages: publish and unpublish dates | Website: pages | All Settings |
| sitePageSeo | Page search settings: page name \| index or noindex \| sharing picture address (or -), one per line | Website: pages | All Settings |
| sitePageSeoOn | Your pages: search settings per page and moves from old addresses | Website: pages | All Settings |
| sitePaidBeingConfirmed | After paying: line while the payment is confirmed ({order}) | Website: pay page | All Settings |
| sitePaidFailedLine | After paying: line when the card did not go through ({phone}) | Website: pay page | All Settings |
| sitePaidFailedTitle | After paying: heading when the card did not go through | Website: pay page | All Settings |
| sitePaidThanks | After paying: heading while the payment is confirmed | Website: pay page | All Settings |
| sitePayButton | Pay page: the button to the secure card page | Website: pay page | All Settings |
| sitePayButtonPending | Pay page: the button while it opens the card page | Website: pay page | All Settings |
| sitePayDescription | Pay page: the description for Google (empty = none) | Website: search listing | All Settings |
| sitePayNotWaiting | Pay page: when the order is not waiting for payment | Website: pay page | All Settings |
| sitePayReviewTitle | Pay page: line under the heading ({number} = order number) | Website: pay page | All Settings |
| sitePaySecureLine | Pay page: line under the button | Website: pay page | All Settings |
| sitePhase1Lock | Phase 1 lock: the website stays information and inquiry only (online booking and its pickup option forced off) | Website: switches | All Settings |
| sitePhotos | Website photos: the uploaded photos (set by Upload Photo at Admin > Website) | Website: look | All Settings |
| sitePhotosOn | Website photos: show the uploaded photos on the home page (off = no photos, as decided) | Website: look | All Settings |
| sitePickupAddress | Website checkout: pickup address | Payments | All Settings |
| sitePickupOffItems | Website checkout: items with no pickup (item numbers, comma separated) | Payments | All Settings |
| sitePickupOn | Website checkout: customer pickup, no delivery charge (Owner only) | Payments | All Settings |
| sitePickupTimes | Website checkout: pickup times (customer words) | Payments | All Settings |
| sitePortfolio | Past events photos: one per line as photo link \| caption | Website: pages | All Settings |
| sitePortfolioOn | Past events page: your photos of past events with captions (/past-events; Off = no page, today) | Website: pages | All Settings |
| sitePortfolioWords | Past events page: your words (heading, intro), one per line as name: words (empty = the draft, preview site only) | Website: pages | All Settings |
| sitePriceCallWords | Prices: your words for Call for pricing (empty = the draft, shown on the preview site only) | Website: pages | All Settings |
| sitePriceDisplay | Prices on item pages and the Items block: as the prices switch (today), none, Call for pricing, From and the price, or the exact price | Website: pages | All Settings |
| sitePriceFromWord | Prices: your word before a starting price, such as From (empty = the draft, shown on the preview site only) | Website: pages | All Settings |
| siteQuoteFormOn | Request a price form for bigger events (ideas #7) | Website: switches | All Settings |
| siteQuoteWords | Request a price form: your words (one 'name: words' per line) | Website: words | All Settings |
| siteReferralNewDollars | Referral codes: new customer's discount (dollars) | Website: switches | All Settings |
| siteReferralOn | Referral codes on the price request form (ideas #11) | Website: switches | All Settings |
| siteReferralWords | Referral codes: website words (field, line) | Website: words | All Settings |
| siteRentalsKicker | Our Rentals: small label above the title | Website: home page | All Settings |
| siteRentalsTitle | Our Rentals: title | Website: home page | All Settings |
| siteReviews | Reviews: one per line (Name \| stars \| review \| date \| source \| on or off) | Website: reviews | All Settings |
| siteReviewsOn | Reviews: show the What Customers Say section | Website: reviews | All Settings |
| siteReviewsTitle | Reviews: the section's title | Website: reviews | All Settings |
| siteSamplePhoneOn | Sign-up boxes: light grey sample number (on = today) | Website: look | All Settings |
| siteSchemaDescription | Google business details: the description | Website: Google business details | All Settings |
| siteSchemaMapPinOn | Google business details: include the map pin | Website: Google business details | All Settings |
| siteSchemaPriceRange | Google business details: the price range (empty = left out) | Website: Google business details | All Settings |
| siteSchemaProfileLinks | Google business details: profile links, one per line (empty = none) | Website: Google business details | All Settings |
| siteSchemaTown | Google business details: the town | Website: Google business details | All Settings |
| siteSeasonCloseWords | Hours: the words for a day that ends at the season's closing time (empty = your words: the season's closing time) | Website: words | All Settings |
| siteSectionBreaks | Home page: section breaks with the logo (spots 1 to 9, comma separated; empty = none) | Website: switches | All Settings |
| siteServiceAreaDeliveryNote | Service Area: delivery note in the Kiryas Joel box | Website: home page | All Settings |
| siteShowMiddletown | Service Area: show Middletown on the website (off = never shown, the standing rule) | Website: look | All Settings |
| siteSignupDoneLine | Text updates page: second line after signing up | Website: text updates page | All Settings |
| siteSignupDoneTitle | Text updates page: first line after signing up | Website: text updates page | All Settings |
| siteSignupJoinedLine | Text sign-up: line after the right code (promotions joined) | Website: text updates page | All Settings |
| siteSlogan | Home page: big heading (slogan) | Website: home page | All Settings |
| siteSloganCapsOn | Slogan: show it in capitals (the documents' version; Off = Title Case, today) | Website: look | All Settings |
| siteSoldOutItems | Booked up items: one item name per line | Website: pages | All Settings |
| siteSoldOutLabel | Booked up badge: your words (empty = the draft, preview site only) | Website: pages | All Settings |
| siteSoldOutOn | Category pages: a badge on items you mark as booked up (Off = no badge, today) | Website: pages | All Settings |
| siteSpaceClearanceFt | Will it fit: free space on every side (feet, 0 to 20) | Website: switches | All Settings |
| siteSpaceFitOn | Will it fit: yard size check (ideas #4) | Website: switches | All Settings |
| siteSpaceWords | Will it fit: your words (heading, intro, length, width, button, fits, none, note) | Website: words | All Settings |
| siteStayIntro | Stay Informed (home page): line under the title | Website: home page | All Settings |
| siteStayKicker | Stay Informed (home page): small label above the title | Website: home page | All Settings |
| siteStayTitle | Stay Informed (home page): title | Website: home page | All Settings |
| siteStep1Text | How It Works: step 1 sentence | Website: home page | All Settings |
| siteStep1Word | How It Works: step 1 word | Website: home page | All Settings |
| siteStep2Text | How It Works: step 2 sentence | Website: home page | All Settings |
| siteStep2Word | How It Works: step 2 word | Website: home page | All Settings |
| siteStep3Text | How It Works: step 3 sentence | Website: home page | All Settings |
| siteStep3Word | How It Works: step 3 word | Website: home page | All Settings |
| siteSubCategories | Sub-categories: one line per parent as Parent category: Sub-category, Sub-category | Website: pages | All Settings |
| siteSubCategoriesOn | Category pages: sub-categories under a parent category (Off = every category stands alone, today) | Website: pages | All Settings |
| siteTextsPerDayMax | Most texts the website may make us send in a day (0 = no limit) | Website: switches | All Settings |
| siteTextUpdatesHeading | Text updates page: heading | Website: text updates page | All Settings |
| siteTextUpdatesIntro | Text updates page: line under the heading | Website: text updates page | All Settings |
| siteTitleStyle | Page titles: how the page name and Hup Up Attractions are joined (CF-2) | Website: pages | All Settings |
| siteTownPageDescription | Town pages: the description for Google ({town} = the town) | Website: pages | All Settings |
| siteTownPagesOn | Town pages: a page for each served town (/areas/name) | Website: pages | All Settings |
| siteTownPageTitle | Town pages: the title ({town} = the town) | Website: pages | All Settings |
| siteTranslateOn | Website translation with Weglot (a paid service: free up to 2,000 words, then from $17 a month; Off = English only, today) | Website: pages | All Settings |
| siteUnsubscribeDescription | Unsubscribe page: the description for Google (empty = none) | Website: search listing | All Settings |
| siteUtmOn | Website Inquiries: keep the campaign codes (utm_source, utm_medium, utm_campaign) of the page a form was sent from | Website: inquiry forms | All Settings |
| siteVisitDetailOn | Website visits: also count each page's views and which links are tapped (Off = the four daily totals only, today) | Website: switches | All Settings |
| siteVisitorCityOn | Home page: a line for the visitor's town (we deliver there, or where we deliver; Off = nothing shown, today) | Website: pages | All Settings |
| siteVisitorCityWords | Visitor's town line: your words (inArea with {town}, outArea), one per line as name: words (empty = the draft, preview site only) | Website: pages | All Settings |
| siteVisitsOn | Count website visits (daily totals, no cookies) | Website: switches | All Settings |
| siteVisitsPerIpHour | Visit counter: most counts from one internet address in an hour | Website: switches | All Settings |
| siteWaitlistNotify | Waitlist: who is told when a day frees up | Website: switches | All Settings |
| siteWaitlistOn | Waitlist for booked dates (ideas #13) | Website: switches | All Settings |
| siteWaitlistTextWords | Waitlist: your words when a day frees up ({name}, {item}, {date}, {phone}) | Website: words | All Settings |
| siteWaitlistWords | Waitlist: website words (heading, intro, item, date, name, phone, email, consent, button, link, done, free, error) | Website: words | All Settings |
| siteWeglotCode | Weglot project code (wg_ and 32 letters or digits; from your own Weglot account) | Website: pages | All Settings |
| siteWhyList | Home page: Why Choose list (one item per line) | Website: home page | All Settings |
| siteWhyTitle | Why Choose: title | Website: home page | All Settings |
| siteWidgetWords | Popup and corner button: your words (close, text, call), one per line as name: words (empty = the draft, preview site only) | Website: pages | All Settings |
| siteZoneFeesOn | Delivery area page: show the fee by town | Website: switches | All Settings |
| siteZoneMapOn | Delivery area page with the map (ideas #14) | Website: switches | All Settings |
| siteZoneTownFees | Delivery area page: towns and fees (Town \| fee) | Website: switches | All Settings |
| siteZoneWords | Delivery area page: your words (heading, intro, town, fee, map) | Website: words | All Settings |
| slotVoices | Voice per slot for a line with no recording (default = as today, puck, achird = needs the paid Google voice already on); also on the Recording text list | Phone: voice | All Settings |
| slowQueryMs | Slow database queries: from how many milliseconds on average | System | All Settings |
| slowQueryWatchOn | System Status: slow database queries | System | All Settings |
| slowStepAlertSeconds | Keep Phone Steps Slower Than (Seconds, 0 = Off) | System | All Settings |
| smsCatalogRepeatDays | Text auto-replies: do not send the catalog again for (days) | Texts and emails | All Settings |
| smsConsentAsk | Order Texts Question (Box 49): Who Is Asked | Phone: checkout | All Settings |
| smsConsentWrongKeys | Order Texts Question: Wrong Keys Allowed (0 = No Limit) | Phone: menus | All Settings |
| smsConsentWrongThen | Order Texts Question: After Too Many Wrong Keys | Phone: menus | All Settings |
| smsForwardEnabled | Copy incoming texts to the Owner | Texts and emails | its own page |
| smsForwardPhone | Phone for copies of incoming texts | Texts and emails | its own page |
| smsHelpReplyEnabled | HELP reply switch (not in use) | Texts and emails | not changeable |
| smsHelpText | HELP reply words (not in use) | Texts and emails | not changeable |
| smsRepeatDays | Text auto-replies: do not send the same reply again for (days) | Texts and emails | All Settings |
| smsTermsLock | Legal pages: lock the texting terms page (editable, locked, or Owner with typed confirm) | Website: legal pages | All Settings |
| smsTestNumbers | Texting test numbers | Texts and emails | its own page |
| smsTestOnly | Customer texts to test numbers only | Texts and emails | its own page |
| softphoneOn | Phone Bar in Admin (Costs Money per Minute) | Phone: call log | All Settings |
| solaAutoMatchOn | Sola Auto-Match: Match a Card Approved Order to Its Sola Sale Right Away | Payments | All Settings |
| solaDownAutoLinkOnly | Sola Down: Payment Link Only | Payments | All Settings |
| solaFeeCents | Sola Fee Cents | Bookkeeping | its own page |
| solaFeePercent | Sola Fee Percent | Bookkeeping | its own page |
| solaHealthCheck | Sola Health Check | Payments | All Settings |
| solaHealthDown | Sola Health Down | Payments | not changeable |
| solaHealthEveryMinutes | Sola Health Check: Every How Many Minutes | Payments | All Settings |
| solaHealthFromHour | Sola Health Check: First Hour (Eastern) | Payments | All Settings |
| solaHealthToHour | Sola Health Check: End Hour (Eastern) | Payments | All Settings |
| solaListenKeyDays | Sola listening helper: change the key every (days) | Payments | its own page |
| solaListenKeyGraceHours | Sola listening helper: hours the old key still works | Payments | its own page |
| solaListenMaxMinutes | Sola listening helper: longest time it listens (minutes) | Payments | its own page |
| solaListenOn | Sola listening helper | Payments | its own page |
| solaListenPauseMs | Sola listening helper: pause after Sola stops talking (ms) | Payments | its own page |
| solaListenSteps | Sola listening helper: payment steps it listens on | Payments | its own page |
| solaPhonePayBackup | Sola Phone Pay Backup | Payments | its own page |
| solaPhonePayCustomCapCents | Sola Phone Pay Custom Cap Cents | Payments | its own page |
| solaPhonePayCustomDigits | Sola Phone Pay Custom Digits | Payments | its own page |
| solaPhonePayDigits | Sola Phone Pay Digits | Payments | its own page |
| solaPhonePayNumber | Sola Phone Pay Number | Payments | its own page |
| solaPhonePayOn | Sola Phone Pay On | Payments | its own page |
| solaPhonePayOwnerNumberOnly | Sola PhonePay: the Owner's Number Only | Payments | All Settings |
| solaPhonePayOwnerOnly | Sola Phone Pay Owner Only | Payments | its own page |
| solaSweepLookbackDays | Hourly Sola Check: Days It Looks Back | Payments | All Settings |
| solaWaitBeforeDeclineOn | Wait for Sola Before Saying Not Approved | Payments | All Settings |
| solaWaitBeforeDeclineSeconds | Wait for Sola: Most Seconds | Payments | All Settings |
| solaWordsApproved | Sola word listener: approved words | Payments | its own page |
| solaWordsCheckMinutes | Sola word listener: safety check minutes | Payments | its own page |
| solaWordsDeclined | Sola word listener: declined words | Payments | its own page |
| solaWordsOn | Sola word listener | Payments | its own page |
| solaWordsRefPauseMs | Sola word listener: pause after the reference number (ms) | Payments | its own page |
| solaWordsRefWaitSeconds | Sola word listener: seconds to wait for the reference number | Payments | its own page |
| someoneHomeLineOn | Someone Home Line After a Paid Delivery Call | Phone: after payment | All Settings |
| speechRecognition | Speech Recognition | Phone: call log | All Settings |
| splitPaymentOn | Split Payment | Payments | All Settings |
| spokenDateYear | Spoken Dates: Say the Year | Phone: dates | All Settings |
| staffDndPhones | Do Not Disturb: Staff Phones Not Rung | Phone: ringing | All Settings |
| staffDndWho | Do Not Disturb: Who May Turn It On | Phone: ringing | All Settings |
| staffEventReportOn | Team: Event Reports | Staff | All Settings |
| staffHoldMaxDays | Put on hold: longest hold staff can set (days) | Bookings | All Settings |
| staffHoldMusicLines | Hold Music: Which Lines Use It | Phone: ringing | All Settings |
| staffHoldMusicOn | Hold music while staff are rung | Phone: ringing | All Settings |
| staffLastActiveOn | Staff page: show when each person last used Admin | System | All Settings |
| staffMutzeDeliveryAfterMin | Mutze Shabbos delivery: minutes after Rabbeinu Tam | Bookings | All Settings |
| staffMutzeEveryWeek | Allow Mutze Shabbos bookings by staff every week | Bookings | All Settings |
| staffPageSimpleFor | Staff page: who gets the simpler page when per_person (names, staff ids or owner, comma separated) | Bookings | All Settings |
| staffPageVersion | Staff page: full (today), simple (the simpler page with Lift Sign-In Lock and Can Refund) or per_person | Bookings | All Settings |
| staffPositions | Team Positions | Staff | All Settings |
| staffPositionsOn | Team: Positions | Staff | All Settings |
| staffPromoMode | Staff promo sign-up box: Preview mark | Texts and promotions | All Settings |
| staffSafetyOn | Team: Safety Records | Staff | All Settings |
| staffSchedules | Staff: schedules, one line per person as Name: Sun, Mon, Tue \| off 2026-12-10 | Bookings | All Settings |
| staffSchedulesOn | Staff: schedules (Calendar shows who works; a note when a stop goes to someone off) | Bookings | All Settings |
| staffSendNowOn | Held Texts and info@ Emails: Owner Can Send Now (Logged) | Texts and emails | All Settings |
| staffShiftsOn | Team: Pick or Trade Stops | Staff | All Settings |
| staffSurveyOn | Team: Post-Event Survey | Staff | All Settings |
| staffTimeOffOn | Team: Time-Off Requests | Staff | All Settings |
| staffTrainingList | Team Training List | Staff | All Settings |
| staffTrainingOn | Team: Training | Staff | All Settings |
| staffWaitP29 | Staff Wait Rules: Music at Once, One Staff Phone at a Time | Phone: ringing | All Settings |
| staffWhisperCaller | Staff Hear Who Is Calling | Phone: ringing | All Settings |
| startJoinMode | START and JOIN texts: sign up right away (instant = today) or ask YES first (yes_confirm) | Texts and emails | All Settings |
| startReplyMode | Twilio's own START and JOIN reply: leave (console), approved confirmation, shorter draft, or off (app only) | Texts and promotions | All Settings |
| statementEmailMessageWords | Statement email message (approved) | Settings | its own page |
| statementEmailMessageWordsDraft | Statement email message (draft) | Settings | its own page |
| statementEmailSubjectWords | Statement email subject (approved) | Settings | its own page |
| statementEmailSubjectWordsDraft | Statement email subject (draft) | Settings | its own page |
| statusLists | Statuses, stages and unit conditions: order, on or off, added entries | Bookings | its own page |
| stockAddress | Warehouse address (delivery routes) | Delivery | its own page |
| stockBlocksOn | Blocked dates take units out of stock (Equipment Units, Blocked Dates) | Bookings | All Settings |
| stockBufferOn | Keep spare units back (Equipment Units, Spare Units Kept Back) | Bookings | All Settings |
| stockBuffers | Spare units kept back per item | Bookings | its own page |
| stockConflictListOn | Dashboard: Stock Conflicts with the Orders That Cause Them, and Close Turnarounds | Bookings | All Settings |
| stockViewOn | Equipment Units: Stock by Day grid (read only) | Bookings | All Settings |
| stopFooterEvery | STOP and HELP line: on the first text to a number (first_text = today) or on every catalog, order and payment link text (every_text) | Texts and emails | All Settings |
| stopInSentence | STOP Inside a Sentence | Texts and promotions | All Settings |
| stopOrderOn | Deliveries: set the stop order by hand (Up and Down) | Delivery | All Settings |
| stoppedLinkByEmail | Number That Replied STOP: Send the Link to the Email on File | Phone: checkout | All Settings |
| stopUndoOn | Take Back a Delivered or Picked Up Marked by Mistake, with a Reason | Delivery | All Settings |
| storageOldPhotoDays | Storage list: catalog photos replaced more than this many days ago | System | All Settings |
| storagePlaces | Deliveries: storage places, one per line as Name: address (two or more = Start From on Deliveries) | Delivery | All Settings |
| storageRawCopyDays | Storage list: raw info@ copies older than this many days | System | All Settings |
| storeCreditOn | Store credit (Owner gives it on a weather day; shown on the customer until marked used) | Bookings | All Settings |
| streetMoreLettersLine | Street Keypad Search: Line When More Than Nine Streets Match | Phone: address | All Settings |
| streetSearchP20 | Street Keypad Search: Approved Lines (P20) | Phone: address | All Settings |
| stripeBackupAlertMinutes | Sola Failed Email: Minutes Between Emails | Payments | All Settings |
| stripePayCardWaitSeconds | Stripe Backup: Wait for Card Keys (seconds) | Payments | All Settings |
| stripePayMaxTries | Stripe Backup: Card Tries per Hand-off | Payments | All Settings |
| stripePayRetryWaitSeconds | Stripe Backup: Wait for Try Again Key (seconds) | Payments | All Settings |
| sunsetDefaultOn | Default Time at Sunset | Orders | All Settings |
| sunsetLeadMinutes | Minutes Before Sunset | Orders | All Settings |
| supportAccessOn | Time-limited staff access (Staff, Time-Limited Access) | System | All Settings |
| supportPhone | Support phone (not in use) | Texts and emails | not changeable |
| surfaceAccessoriesOn | Setup Surface Adds Free Stakes, Sandbags and Other Accessories (Staff Pick the Surface) | Bookings | All Settings |
| surfaceAccessoryRules | Accessories for Each Setup Surface (One Rule per Line) | Bookings | All Settings |
| surfaceQuestionWords | Setup Surface Question for Customers (Approved) | Bookings | its own page |
| surfaceQuestionWordsDraft | Setup Surface Question for Customers (Draft) | Bookings | its own page |
| surveyExperienceWords | Satisfaction Survey by Phone: Event Question (Approved) | Customer words | its own page |
| surveyExperienceWordsDraft | Satisfaction Survey by Phone: Event Question (Draft) | Customer words | its own page |
| surveyItemWords | Satisfaction Survey by Phone: Item Question (Approved) | Customer words | its own page |
| surveyItemWordsDraft | Satisfaction Survey by Phone: Item Question (Draft) | Customer words | its own page |
| surveyServiceWords | Satisfaction Survey by Phone: Service Question (Approved) | Customer words | its own page |
| surveyServiceWordsDraft | Satisfaction Survey by Phone: Service Question (Draft) | Customer words | its own page |
| switchStyle | Switch Style in Admin | System | All Settings |
| takenOldSlots | Item taken, key 2: the older nearest-day lines (as_today = they play, retire = never played and the newer lines play, fallback = the newer line when it has a recording) | Phone: voice | All Settings |
| taxBasis | Sales Tax Rate by the destination or origin | Payments | All Settings |
| taxCategoriesOn | Tax Categories on Catalog Items | Payments | All Settings |
| taxCategoryList | Tax Categories (Name: Taxed or Not Taxed per Line) | Payments | All Settings |
| taxConfirmed | Sales tax rate: last confirmation (who, when, checked with) | Fees and tax | its own page |
| taxConfirmOn | Sales tax rate: show who confirmed it, warn until confirmed | Payments | All Settings |
| taxExemptReasons | Tax Exempt Reasons, One a Line | Payments | All Settings |
| taxExemptReasonsOn | Tax Exempt Reasons (Resale, Exempt Organization) | Payments | All Settings |
| taxExemptRulesOn | Tax exempt: needs the Mark Orders Tax-Exempt tick and a certificate number | Payments | All Settings |
| taxOverrideOn | Sales Tax by Hand on an Order (Reason Required) | Payments | All Settings |
| taxPerLineOn | Why This Price Shows the Sales Tax on Each Line | Payments | All Settings |
| taxRatesByZone | Sales tax per delivery zone (list) | Offers and discounts | its own page |
| taxRounding | Sales Tax on a Booking of Several Days: Rounded perDay or perBooking | Payments | All Settings |
| taxRoundPerBooking | Round sales tax once per booking (all days together) | Bookkeeping | its own page |
| termsLineEmailOrText | Terms Line Says "by Email or Text Message" (on once the final Terms are in) | Phone: checkout | All Settings |
| termsLinkFailGo | Terms Link Could Not Be Sent: Where the Caller Goes | Phone: checkout | All Settings |
| termsLinkFlowV2 | Terms Step Press 1: Text the Link, or Email It to a Number That Replied STOP | Phone: checkout | All Settings |
| termsLiveBookingOn | Legal pages: Terms question on New booking (separate switches only) | Website: legal pages | All Settings |
| termsLiveOn | Legal pages: Terms and Conditions on the live website | Website: legal pages | All Settings |
| termsLivePayOn | Legal pages: Terms box on the payment page (separate switches only) | Website: legal pages | All Settings |
| termsLivePhoneOn | Legal pages: Terms step on the phone line (separate switches only) | Website: legal pages | All Settings |
| termsSwitchScope | Legal pages: what the Terms switch controls (website only, all four places, or separate switches) | Website: legal pages | All Settings |
| textBudgetDollars | Text budget per month in dollars, for the 50/75/90% emails (blank = none) | System | All Settings |
| textingNumber | Texting Number Said in the Opted-Out Line | Phone: voice | All Settings |
| textingRegistryCheckOn | Texting Registration: Check Status | Phone: call log | All Settings |
| textSecondNumberOn | Order and Payment Texts Also Go to a Customer's Other Phones | Texts and emails | All Settings |
| threeDigitDate | Typed Dates: Three Digits | Phone: dates | All Settings |
| thuSunRepriceOn | Show Reprice of Unpaid Thursday to Sunday Bookings | Offers | All Settings |
| thuSunTimes | Thursday to Sunday: times the rental | Offers and discounts | its own page |
| thuSunWeekendWords | Thursday to Sunday: Weekend Special Words | Phone: menus | All Settings |
| timeClockOn | Team: Time Clock | Staff | All Settings |
| timerAddressDigits | Typing a house number, unit or zip code: seconds to wait | Phone: timing | All Settings |
| timerAddressLookup | Delivery address: seconds to wait for the price lookup | Phone: timing | All Settings |
| timerBalloonDigit | Jumping balloon list: seconds to wait for the second digit of an item number | Phone: timing | All Settings |
| timerByeGapMs | Gap before "Bye for now!": milliseconds | Phone: timing | All Settings |
| timerCallbackRing | Staff calling a customer back: seconds to ring | Phone: timing | All Settings |
| timerCardNotConfirmedKey | Card payment not confirmed: seconds to wait for key 1 (payment link by text) | Phone: timing | All Settings |
| timerCardRetryWait | Card not approved, try again: seconds to wait (0 = the checkout questions' wait) | Phone: timing | All Settings |
| timerCartHoldCheck | Cart hold ran out: seconds to wait for a key after the check | Phone: timing | All Settings |
| timerCartHoldMinutes | Phone cart hold: minutes the items stay held (renewed by every key) | Phone: timing | All Settings |
| timerCartHoldP30Minutes | Phone cart hold with the warnings on: minutes held after the last key | Phone: timing | All Settings |
| timerCartKeepAfterHangup | Phone cart: minutes it stays held after the caller hangs up (0 = released at once) | Phone: timing | All Settings |
| timerCatalogKey | Catalog by email: seconds to wait for a key on the typing choice | Phone: timing | All Settings |
| timerCatalogRecordMax | Catalog by email: longest spoken part of the address, in seconds | Phone: timing | All Settings |
| timerCatalogRecordSilence | Catalog by email: seconds of quiet that end a spoken part | Phone: timing | All Settings |
| timerCatalogSpeech | Catalog by email: seconds to wait for the caller to start talking | Phone: timing | All Settings |
| timerCheckoutAnswer | Checkout questions: seconds to wait for a key | Phone: timing | All Settings |
| timerClosedKey | Shabbes and Yom Tov closed message: seconds a key still counts after it | Phone: timing | All Settings |
| timerClosingPause | Shabbos closing line: seconds to wait for a key before "A good Shabbes!" | Phone: timing | All Settings |
| timerCsClosedKey | Customer service closed: seconds a key still counts after the message | Phone: timing | All Settings |
| timerDateDigits | Typing a date: seconds to wait | Phone: timing | All Settings |
| timerDirectionsMax | Delivery instructions: longest message, in seconds | Phone: timing | All Settings |
| timerDirectionsSilence | Delivery instructions: seconds of silence that end the message | Phone: timing | All Settings |
| timerEmailSpelling | Spelling an email address on the keypad: seconds to wait | Phone: timing | All Settings |
| timerFieldTries | Saying a name, street or email: tries with nothing heard before the help line (a count, not seconds) | Phone: timing | All Settings |
| timerHalfPauseMs | Half pause: milliseconds (between greeting and menu lines) | Phone: timing | All Settings |
| timerHallLetterPause | Hall search by letters (multi-tap): seconds of pause that move to the next letter | Phone: timing | All Settings |
| timerHeardKey | Spoken answers: seconds a key still counts before the recording starts | Phone: timing | All Settings |
| timerHouseDigitsMax | Typing a house number: the most digits (a count, not seconds) | Phone: timing | All Settings |
| timerMenuMinSeconds | Main menu: minimum seconds before the call ends with no key | Phone: timing | All Settings |
| timerMenuPlays | Main menu: plays with no key before the call ends | Phone: timing | All Settings |
| timerMenuWait | Main menu: seconds to wait for a key after the last line | Phone: timing | All Settings |
| timerNoKey | Every other screen: seconds to wait for a key | Phone: timing | All Settings |
| timerNoKeyEnd | Every other screen: seconds with no key before the call ends | Phone: timing | All Settings |
| timerNoMusicPause | Waiting with no music chosen: seconds of quiet between checks | Phone: timing | All Settings |
| timerOutsideAreaTries | Address outside our area: tries before customer service (a count, not seconds) | Phone: timing | All Settings |
| timerPaidLine5 | After payment, line 5: seconds a key still counts after the line ends | Phone: timing | All Settings |
| timerPaidWait | After payment: seconds to wait after line 3, the line 5 sub-menu and Line 8 | Phone: timing | All Settings |
| timerPayChoiceWait | Pay now by card or get a payment link: seconds to wait (0 = the checkout questions' wait) | Phone: timing | All Settings |
| timerPayConsentWait | Payment link by text, order texts question: seconds to wait (0 = the checkout questions' wait) | Phone: timing | All Settings |
| timerPhoneDigits | Typing a phone number: seconds to wait | Phone: timing | All Settings |
| timerPhonePayOption | Card payment: seconds a key still counts on the link choice | Phone: timing | All Settings |
| timerPhonePayRetry | Card payment declined: seconds a key still counts after the line | Phone: timing | All Settings |
| timerPromoSteps | Promotional texts sign-up steps: seconds to wait | Phone: timing | All Settings |
| timerSecondOffer | Second item offer: seconds to wait for a key | Phone: timing | All Settings |
| timerSecondOfferAgain | Second item offer, asked again: seconds to wait for a key | Phone: timing | All Settings |
| timerShortPauseMs | Short pause: milliseconds (before a closing line) | Phone: timing | All Settings |
| timerSmsConsentWait | Order texts question: seconds to wait (0 = the checkout questions' wait) | Phone: timing | All Settings |
| timerSpeechWait | Spoken answers: seconds to wait for the caller to start talking | Phone: timing | All Settings |
| timerSpelling | Spelling a name or street on the keypad: seconds to wait | Phone: timing | All Settings |
| timerSpokenMax | Spoken answers: longest answer, in seconds | Phone: timing | All Settings |
| timerSpokenSilence | Spoken answers: seconds of quiet that end the answer | Phone: timing | All Settings |
| timerSpokenSilenceName | Spoken answers, the name: seconds of quiet that end it (0 = the shared number above) | Phone: timing | All Settings |
| timerSpokenSilenceStreet | Spoken answers, the street: seconds of quiet that end it (0 = the shared number above) | Phone: timing | All Settings |
| timerStaffAccept | Staff answering a forwarded call: seconds to press 1 | Phone: timing | All Settings |
| timerStaffAcceptAgain | Staff answering a forwarded call: seconds to press 1 the second time | Phone: timing | All Settings |
| timerStaffAcceptPlays | Staff answering a forwarded call: times the announcement plays (a count, not seconds) | Phone: timing | All Settings |
| timerStaffDigits | Staff voicemail password steps (the older staff menu): seconds to wait while typing | Phone: timing | All Settings |
| timerStaffMenus | Staff voicemail password steps (the older staff menu): seconds to wait on its menus | Phone: timing | All Settings |
| timerStaffP29Gap | Staff wait rules: seconds between one staff phone and the next | Phone: timing | All Settings |
| timerStaffP29Ring | Staff wait rules: seconds each staff phone is tried | Phone: timing | All Settings |
| timerStaffPassMinutes | Staff pressed 2 (pass): minutes it counts | Phone: timing | All Settings |
| timerStaffRingBeforeMusic | Waiting for staff with music on: seconds of ringing before the music | Phone: timing | All Settings |
| timerSttHoldClips | Spoken answers: hold clips while the answer is typed up (a count, not seconds) | Phone: timing | All Settings |
| timerTermsWait | Rental terms (press pound to agree): seconds to wait (0 = the checkout questions' wait) | Phone: timing | All Settings |
| timerTwoDigit | Two-digit choices: seconds to wait for the second digit | Phone: timing | All Settings |
| timerTypedNumberTries | Typing a phone number: tries that are not valid before going one step back (a count, not seconds) | Phone: timing | All Settings |
| timerUnitDigitsMax | Typing a unit number: the most digits (a count, not seconds) | Phone: timing | All Settings |
| timerVmAccessGap | Staff voicemail access code: seconds allowed between its keys | Phone: timing | All Settings |
| timerVmGreetingMax | Full voicemail by phone: longest greeting or message recorded, in seconds | Phone: timing | All Settings |
| timerVmGreetingRestarts | Voicemail greeting: times a key (not pound) starts it over (a count, not seconds) | Phone: timing | All Settings |
| timerVmLockMinutes | Staff voicemail by phone: minutes it stays locked | Phone: timing | All Settings |
| timerVmNoKey | Full voicemail by phone (star 7 4): seconds to wait on its menus | Phone: timing | All Settings |
| timerVmNoteKey | Full voicemail by phone: seconds to wait after the note choice | Phone: timing | All Settings |
| timerVmPauseKey | Full voicemail by phone: seconds a paused message waits | Phone: timing | All Settings |
| timerVmPinTries | Staff voicemail by phone: wrong passwords before it locks (a count, 1 to 5) | Phone: timing | All Settings |
| timerVmPlaybackKey | Full voicemail by phone: seconds a key still counts after each message | Phone: timing | All Settings |
| timerVoicemailOptions | Voicemail: seconds to wait after the send, listen, record-again choice | Phone: timing | All Settings |
| timerVoicemailSilence | Voicemail: seconds of silence that end the message | Phone: timing | All Settings |
| tipLineName | Tip line name (approved) | Payments | its own page |
| tipLineNameDraft | Tip line name (draft) | Payments | its own page |
| trackingLinksOn | Promotions: Tracking Links and Square Barcodes | Texts and promotions | All Settings |
| transferLineSilentLines | Lines That Ring with No Connecting Line | Phone: ringing | All Settings |
| translationLanguage | Translations: the language (for example Yiddish) | Customer words | All Settings |
| translationsApproved | Translations: approved (only then can they be used) | Customer words | All Settings |
| translationsOn | Translations of the customer words: page on | Customer words | All Settings |
| ttsAlertOn | Email me when the Google voice tally passes the alert percent | Phone: voice | All Settings |
| ttsAlertPercent | Google voice alert at this percent of 999,000 | Phone: voice | All Settings |
| ttsCharsUsed | Google voice characters used (the tally; the limit is 999,000) | Phone: voice | All Settings |
| ttsDraftWording | Play Draft Wording by TTS | Phone: voice | All Settings |
| ttsFallbackVoice | Voice for Names When Google Is Down | Phone: voice | All Settings |
| ttsHealthCheck | Google Voice Check | System | All Settings |
| ttsHealthLast | Last Google Voice Check | System | not changeable |
| twilioFallbackCheck | Twilio Fallback Check on System Status | System | All Settings |
| twoDayAddons | Two Full Day Bookings: Price of Add-Ons | Offers | All Settings |
| unconfirmedTryAgainEnding | Payment not confirmed: also end with try again later and Bye for now | Payments | its own page |
| uniformTenMinutePaymentHold | Every Payment Hold Lasts Exactly 10 Minutes | Payments | All Settings |
| unitConflictsOn | Equipment Units: Conflicts List (Bookings Short of a Unit) | Delivery | All Settings |
| unmatchedPhoneChargeReport | Unmatched Phone Charges: Email the Owner Sola PhonePay Charges Not on Any Order | Payments | All Settings |
| unpaidExitGoodbye | Payment Ends Without Paying: The Goodbye | Phone: after payment | All Settings |
| unprovenAskText | Unproven website sign-ups: the text asking to reply YES (empty = not approved, nothing sent) | Texts and promotions | All Settings |
| unprovenSignupMode | Unproven website sign-ups: leave (today), ask them to reply YES (Owner sends), or keep them out of promotions | Texts and promotions | All Settings |
| untaxedItems | Catalog Items With No Sales Tax (Number or Exact Name per Line) | Payments | All Settings |
| uploadScreenOn | Uploads: refuse programs, scripts, PDFs that run code and macro files | System | All Settings |
| upsellAfterBookingOn | Promotions: Add-on Offer After Booking (Draft) | Texts and promotions | All Settings |
| upsellAtCheckoutOn | Promotions: Add-on Offer Before Checkout (Draft) | Texts and promotions | All Settings |
| upsellCheckoutLineWords | Add-On Line Before Checkout (Approved) | Customer words | its own page |
| upsellCheckoutLineWordsDraft | Add-On Line Before Checkout (Draft) | Customer words | its own page |
| upsellRules | Promotions: Add-on Offer Rules | Texts and promotions | All Settings |
| uptimeAlertsOn | Email me when the website stops answering (and when it is back) | System | All Settings |
| usageDisplayOn | System Status: show the database size and the largest tables | System | All Settings |
| variationsOn | Versions of One Product (Sizes and Models) | Bookings | All Settings |
| vehicleFuel | Route Planner: Fuel per Vehicle | Deliveries | All Settings |
| vehiclesOn | Vehicles and helpers on deliveries and pickups | Delivery | All Settings |
| vehicleWeightLimits | Route Planner: Vehicle Weight Limits | Deliveries | All Settings |
| venueDetailsOn | Customers: Venue Access, Map Pin, Permit, Surface and Power | Customers | All Settings |
| vmAfterHoursLine | Voicemail After Hours: Which Greeting | Phone: voicemail | All Settings |
| vmBoxRules | Voicemail box choices (keys, greetings, silence, MP3) | Phone: voicemail | its own page |
| voicemailKeepDays | Days deleted voicemails are kept | System | its own page |
| voicemailMms | Voicemail sound file in the alert text | Texts and emails | its own page |
| voiceSwitchMode | Hotline voice for each part (puck_until_all = as today, achird_fixed_puck_live = recordings for fixed lines and Puck for changing parts, achird_everywhere = Achird everywhere, needs the paid Google voice already on) | Phone: voice | All Settings |
| voidNoInvoiceAfterDecline | After a Link Payment: Also Void a No-Invoice Sale in a Declined Phone Try's Time | Payments | All Settings |
| warehouseLatLng | Warehouse Spot for Distance Rules (41.34, -74.17) | Delivery | All Settings |
| weatherAlertDays | Weather alerts: how many days ahead to look for booked days | System | All Settings |
| weatherAlertsOn | Email me a serious weather alert that covers a booked day | System | All Settings |
| weatherToolsOn | Calendar: Weather Day tools (move a day's bookings, credit for later, refund link) | Bookings | All Settings |
| weatherWindMph | Weather alerts: wind or gusts (mph) on a booked day that email me (blank = no wind alert) | System | All Settings |
| weatherWordsApproved | Weather day message: words approved (only then can it be sent) | Customer words | All Settings |
| weatherWordsDraft | Weather day message to customers (draft words) | Customer words | All Settings |
| webConsentMarketingWeb | Website promotions box: the new words (no YES reply) | Website: text updates page | All Settings |
| webConsentMarketingWebOn | Website promotions box: use the new words | Website: text updates page | All Settings |
| websiteCloseEarlyMinutes | Website checkout and payment link: close this many minutes before shkiah (0 = today) | Payments | All Settings |
| websiteHoldMinutes | Website orders: own hold (minutes) | Payments | All Settings |
| websiteHoldMode | Website orders: how long items are held before payment (once a website checkout exists) | Payments | All Settings |
| websiteLinkHoldMinutes | Website Payment Link: Minutes the Items Stay Held (Blank = as Today) | Payments | All Settings |
| websiteRabbeinuTamMinutes | Website checkout and payment link: open again this many minutes after sunset on Mutze Shabbos and after Yom Tov (Rabbeinu Tam; 72 = today) | Payments | All Settings |
| wentWrongMode | Something Went Wrong: Words and Where the Call Goes | Phone: errors | All Settings |
| workerTipsOn | Team: Tips to Workers | Staff | All Settings |
| yomTovCutoffLine | Yom Tov Cut-Off Line | Phone: call log | All Settings |
| zeroDeliveryWords | Address Saved With No Delivery Charge: Words | Phone: checkout | All Settings |
| zoneAreaPlaces | Nearby town names | Delivery | its own page |
| zoneCountyPlaces | Rest of Orange County town names | Delivery | its own page |
| zoneKjPlaces | Kiryas Joel place names | Delivery | its own page |
| zoneLineMeters | A house this close to a zone line counts as on it (meters) | Delivery | All Settings |
| zoneLinePrice | House on a Zone Line: Which Price | Delivery | All Settings |
| zoneSameChargeEmail | Address re-check: email the Owner about another zone when the delivery charge is the same (send = today, skip) | Delivery | All Settings |
