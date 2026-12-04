import { getSettings } from "@/lib/settings";
import { currentDraft, unwrap } from "@/lib/config-versions";
import { configDef } from "@/lib/config-registry";
import { SITE_WORD_KEYS, siteWordsFrom, type SiteWords } from "@/lib/site-words";
import { SEO_KEYS, SEO_PAGES, seoFor, type SeoPage } from "@/lib/site-seo";

/**
 * Website preview in Admin (Admin handoff, website Phase W5, Nov 27, 2026): the home page's words, each page's Google
 * listing and the website switches as they are live now, beside how they will be once the open drafts are published.
 * It only reads: nothing is saved, published or shown to the public.
 */
export const PREVIEW_KEYS = [...SITE_WORD_KEYS, ...SEO_KEYS, "siteCatalogCardOn", "siteCatalogSendsPerAddressPerDay", "siteHomeSections", "siteBookPathTarget", "siteCatalogTextMode", "siteSectionBreaks", "siteLogoSource", "siteLogoUploaded", "signupCodeMode", "signupCodeOwnWords", "sitePhotosOn", "sitePhotos", "signupYesAskText", "signupYesPageLine", "sitePhase1Lock", "siteCategoryPagesOn", "siteCategorySeo", "siteMediaLibraryOn", "siteMediaDetails", "sitePageSeoOn", "sitePageSeo", "sitePageMoves", "sitePageScheduleOn", "sitePageSchedule", "siteCatalogApiOn", "siteItemDetailsOn", "siteItemDetails", "siteItemDetailLabels", "siteAreaUnsupported", "siteAreaZips", "siteAreaZipLabel", "siteClosuresOn", "siteClosures", "siteAfterHoursLine", "siteTitleStyle", "siteFaqDatesOn", "siteFooterHoursAreaOn", "siteA11yStatementOn", "siteA11yStatement", "siteFaqOn", "siteFaqSearchFrom", "siteFaq", "siteFaqWords", "siteAnnouncementsOn", "siteAnnouncements", "sitePriceDisplay", "sitePriceCallWords", "sitePriceFromWord", "siteInquiryFormOn", "siteInquiryOrgFormOn", "siteOrgCalloutOn", "siteInquiryWords", "siteInquiryPerIpHour", "siteVisitsPerIpHour", "siteSloganCapsOn", "siteCatalogToolsOn", "siteUtmOn", "siteIconColor", "siteAnnouncementStyle", "siteAnalyticsOn", "siteBlogOn", "siteInquiryExtraOn", "siteAvailabilityInfoOn", "siteAvailabilityWords", "siteApiPartnersOn", "siteApiPartners", "siteApiPartnerPerHour", "siteInquiryPhotosOn", "siteInquiryPhotoWords", "siteItemVideosOn", "siteItemVideos", "siteSubCategoriesOn", "siteSubCategories", "siteCollectionsOn", "siteCollections", "siteHiddenItems", "siteHoverPreviewOn", "sitePortfolioOn", "sitePortfolio", "sitePortfolioWords", "siteVisitorCityOn", "siteVisitorCityWords", "siteItemQuantityOn", "siteItemQuantityWords", "siteItemFiltersOn", "siteItemFilters", "siteItemFilterAllLabel", "siteSoldOutOn", "siteSoldOutItems", "siteSoldOutLabel", "siteMegaMenuOn", "siteMegaMenuLabel", "inquiryTasksOn", "siteVisitDetailOn", "siteLeadPagesOn", "siteSeasonCloseWords", "siteLeadPagesPrivacyLine", "siteClarityId", "siteAnalyticsPrivacyLine", "siteCookieChoicesLabel", "deliveryOnTheWayText", "deliveryTrackWords", "deliveryTrackLocationOn", "rainAlert", "rainAlertPercent", "rainAlertCustomer", "rainAlertChannel", "rainAlertWords", "safetyRulesOnline", "safetyRulesTemplate", "safetyRulesChannel", "safetyRulesDraw", "safetyRulesWords", "safetyRulesRemindOn", "safetyRulesRemindWords", "safetyRulesPageWords", "siteGiftCardsOn", "siteGiftCardAmounts", "siteGiftCardCustomOn", "siteGiftCardMin", "siteGiftCardMax", "siteGiftCardSendBy", "siteGiftCardRecipientOn", "siteGiftCardExpiryYears", "siteGiftCardCodeWords", "siteGiftCardWords", "siteItemCalendarOn", "siteItemCalendarMonths", "siteItemCalendarWords", "siteCompareOn", "siteCompareMax", "siteCompareWords", "siteSpaceFitOn", "siteItemSpace", "siteSpaceClearanceFt", "siteSpaceWords", "siteItemGalleryOn", "siteItemGallery", "siteItemSchemaOn", "siteZoneMapOn", "siteZoneFeesOn", "siteZoneTownFees", "siteZoneWords", "siteGoogleMapOn", "siteGooglePlace", "siteGoogleProfileUrl", "siteGoogleWords", "siteHolyBannerOn", "siteHolyBannerDays", "siteHolyBannerWords", "siteInvoicePdfOn", "siteInvoicePdfLabel", "sitePackagesPageOn", "siteBundleBuilderOn", "siteBundleRules", "sitePackageWords", "siteQuoteFormOn", "siteQuoteWords", "siteOrderLookupOn", "siteOrderLookupWords", "quoteAutoRemindOn", "quoteAutoRemindChannel", "quoteAutoRemindWords", "siteReferralOn", "siteReferralNewDollars", "siteReferralWords", "siteLoyaltyOn", "siteLoyaltyMinOrders", "siteLoyaltyPercent", "siteLoyaltyLineOn", "siteLoyaltyWords", "siteWaitlistOn", "siteWaitlistNotify", "siteWaitlistWords", "siteWaitlistTextWords", "siteAuditOn", "siteAuditSlowMs", "siteCouponFieldOn", "siteCouponWords", "siteTranslateOn", "siteWeglotCode", "siteInquiryExtraWords", "siteBlogPosts", "siteBlogWords", "siteGa4Id", "siteAdsId", "siteMetaPixelId", "siteCookieWords", "siteContactButtonOn", "siteWidgetWords", "siteFunnelOn", "siteLeadScoreOn", "siteCatalogToolsWords", "siteItemBadges", "siteInquiryPerPhoneHour", "signupCodesPerPhoneHour", "signupCodesPerIpHour", "signupCodeWrongTries", "siteInquiryDuplicateDays", "siteIconStyle", "siteLogoSizePct", "siteShowMiddletown", "siteAreaLayout", "siteNavLayout", "siteHoursHidden", "siteMotzeiLineOn", "siteCatalogPreset", "siteErrorHeadingOwn", "siteErrorTextOwn", "greyLineHome", "greyLineTextAlerts", "siteSamplePhoneOn", "siteCatalogLineMode", "siteLogoSkyHeader", "siteLogoSkyFooter", "siteLogoSkyTab", "siteAreaCardStyle", "siteCatalogReplyAskText", "siteCatalogReplyAskedLine", "siteTextsPerDayMax", "siteA11yExtrasOn", "sitePageItemPricesOn", "siteFormDownLine", "siteFormDownLineOwn", "siteGoogleFriday", "siteAreaLineMode", "siteAreaLineOwn", "siteReviewsOn", "siteReviews", "siteReviewsTitle", "siteVisitsOn", "siteItemPagesOn", "siteTownPagesOn", "siteItemPageSizeOn", "siteItemPageTitle", "siteItemPageDescription", "siteTownPageTitle", "siteTownPageDescription", "webConsentMarketingWeb", "webConsentMarketingWebOn", "siteSchemaDescription", "siteSchemaTown", "siteSchemaPriceRange", "siteSchemaProfileLinks", "siteSchemaMapPinOn", "sitePages", "siteLogoUrl", "siteColors",
  // website plan item 69 (audit Dec 2, 2026): the legal pages' text, dates and the Terms switch, with their drafts
  "legalPrivacyText", "legalPrivacyDate", "legalTermsText", "legalTermsDate", "legalSmsTermsText", "legalSmsTermsDate", "termsLiveOn"] as const;

export type PreviewRow = { key: string; label: string; group: string; live: string; draft: string | null; draftBy: string | null };
export type WebsitePreview = {
  rows: PreviewRow[];
  words: { live: SiteWords; draft: SiteWords };
  seo: { page: SeoPage; path: string; name: string; live: { title: string; description: string }; draft: { title: string; description: string } }[];
  switches: { live: { cardOn: boolean; perDay: string }; draft: { cardOn: boolean; perDay: string } };
  draftCount: number;
  /** The saved values as they are (for the list buttons on the Website page) */
  raw: Record<string, unknown>;
  /** Website plan item 68: the brand colors and the logo, live now and after the drafts are published */
  look: { live: { colors: Record<string, string>; logo: string }; draft: { colors: Record<string, string>; logo: string } };
};

const show = (v: unknown) => (typeof v === "boolean" ? (v ? "On" : "Off") : String(v ?? ""));

export async function websitePreview(): Promise<WebsitePreview> {
  const live = (await getSettings()) as unknown as Record<string, unknown>;
  const withDrafts: Record<string, unknown> = { ...live };
  const rows: PreviewRow[] = [];
  for (const key of PREVIEW_KEYS) {
    const def = configDef(key);
    const d = await currentDraft(key);
    const dv = d ? unwrap(d.value) : undefined;
    if (d) withDrafts[key] = dv;
    rows.push({ key, label: def?.label ?? key, group: def?.group ?? "", live: show(live[key]), draft: d ? show(dv) : null, draftBy: d?.reason ?? null });
  }
  const { siteColors } = await import("@/lib/site-colors");
  const look = {
    live: { colors: siteColors(live.siteColors), logo: String(live.siteLogoUrl ?? "") },
    draft: { colors: siteColors(withDrafts.siteColors), logo: String(withDrafts.siteLogoUrl ?? "") },
  };
  return {
    raw: live,
    look,
    rows,
    words: { live: siteWordsFrom(live), draft: siteWordsFrom(withDrafts) },
    seo: (Object.keys(SEO_PAGES) as SeoPage[]).map((page) => ({ page, path: SEO_PAGES[page].path, name: SEO_PAGES[page].name, live: seoFor(page, live), draft: seoFor(page, withDrafts) })),
    switches: {
      live: { cardOn: live.siteCatalogCardOn !== false, perDay: show(live.siteCatalogSendsPerAddressPerDay) },
      draft: { cardOn: withDrafts.siteCatalogCardOn !== false, perDay: show(withDrafts.siteCatalogSendsPerAddressPerDay) },
    },
    draftCount: rows.filter((r) => r.draft !== null).length,
  };
}
