/** Deep check W-02: the link-preview robots ignored on payment links (Admin "payLinkPreviewBots" starts with these). */
export const PREVIEW_BOTS_DEFAULT = [
  "facebookexternalhit", "Facebot", "Twitterbot", "WhatsApp", "TelegramBot", "Slackbot", "Discordbot", "LinkedInBot",
  "SkypeUriPreview", "Applebot", "Google-PageRenderer", "Googlebot", "bingbot", "Pinterest", "redditbot", "Embedly",
  "vkShare", "Snapchat", "Viber", "Line/", "Signal", "preview", "crawler", "spider", "bot/",
].join("\n");
