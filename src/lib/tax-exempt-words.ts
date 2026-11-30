/* Tax exempt: staff wording (Admin only), shared by the browser screens and the server (src/lib/tax-exempt.ts). */

/** Staff explanations (Admin only). */
export const EXEMPT_EXPLAIN = "Check this for a school or organization with a New York tax exempt certificate. No sales tax will be charged.";
export const EXEMPT_DETAILS =
  "Type the customer's 6-digit exempt organization number (it starts with EX-), and attach the filled-in, signed certificate (Form ST-119.1) as a PDF or a photo. Until the file is attached, the order shows Certificate missing and cannot go out for delivery. A New York government agency (for example a public school district) cannot use Form ST-119.1: it pays with a government purchase order or another exemption document. Attach that document here instead.";
export const SEND_FORM_EXPLAIN =
  "Sends the customer the New York form ST-119.1, with Hup Up Attractions already filled in as the seller, by email (attached) and by text (a link), so they can fill it in, sign it and send it back. It is also sent by itself once when a tax exempt booking is saved without its certificate.";
export const CERTIFICATE_MISSING = "Certificate missing";
export const DELIVERY_BLOCKED = "This order is tax exempt and its certificate file is not attached yet. Attach the certificate on the order page (a number alone is not enough), then it can go out for delivery.";

