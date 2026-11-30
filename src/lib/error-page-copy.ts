/**
 * Website error page (Abraham, Nov 27, 2026, item 7: approved word for word, live). Shown on any website or database
 * problem instead of a blank screen or a technical error: error.tsx, global-error.tsx and the not-found page. No
 * error codes or technical words are ever shown; problems are logged on the server only.
 */
// Abraham, Nov 29, 2026, 4:22 PM ET: the line under the heading, approved word for word (replaces "For immediate
// assistance, please call us at (845) 777-7585."); the heading and button in Title Case (his 4:21 PM website rule)
export const ERROR_PAGE_TEXT =
  "We Apologize, This Page Is Temporarily Unavailable. Please try again in a few minutes. For reservations or any questions, please call us at (845) 777-7585. Our friendly customer service representatives will assist you with all your needs.";
/** The two parts as shown: the heading, then the line ending in the tap-to-call number. */
export const ERROR_PAGE_HEADING = "We Apologize, This Page Is Temporarily Unavailable.";
export const ERROR_PAGE_LINE_BEFORE_PHONE = "Please try again in a few minutes. For reservations or any questions, please call us at";
/** After the number (Abraham, 4:22 PM ET). */
export const ERROR_PAGE_LINE_AFTER_PHONE = "Our friendly customer service representatives will assist you with all your needs.";
export const ERROR_PAGE_PHONE = "(845) 777-7585";
export const ERROR_PAGE_PHONE_TEL = "+18457777585";
export const ERROR_PAGE_BUTTON = "Back to Homepage";
