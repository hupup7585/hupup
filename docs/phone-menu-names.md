# Phone menu names (for Abraham's check)

Abraham, Nov 28, 2026, 11:52 PM: "Every phone menu will have a name. And this name will be by call log and for everything."

One short name (at most 6 words) per phone menu or step. The call log already uses them (commit 76f191b). Once you OK the list, the same name will be used on the recording slots, Settings pages, reports and alerts, and the Owner can rename any of them in Settings (with Reset to original and Undo last change). Steps that end in "key pressed" or "answer" share the menu's name, and the call log adds the key, for example "Bookings menu: 1".

## Main menu and general

| Name | Phone step | What it is |
|---|---|---|
| Call started | `incoming` | Call started |
| Recording notice played | `record-start` | Recording notice played |
| Main menu | `menu` | Main menu |
| Main menu | `menu-choice` | Main menu: key pressed |
| No key pressed | `no-key` |  |
| No key pressed | `idle` | No key pressed (waiting) |
| Still there? key pressed | `idle-key` |  |
| Still there? key pressed | `disconnect-key` |  |
| Instructions menu | `instructions` | Instructions menu (key 2) |
| Learn about our rentals | `learn` | Learn about our rentals (key 6) |
| Heard about a rental | `attraction` | Heard about an attraction |
| Picked a rental to hear | `attraction-choice` | Picked an attraction |
| After the rental description | `attraction-options` | Attraction options |
| After the rental description | `attraction-after` | After the attraction: key pressed |
| Asked for details | `ask` | Asked for details |
| Switched to keypad typing | `type` | Switched to keypad typing |
| Typed on the keypad | `typed` | Typed on the keypad |
| Answered by voice | `heard` | Answered by voice |
| Answered by voice | `speech-partial` |  |
| Voice answer checked | `stt-check` |  |
| Voice answer recorded | `stt-recorded` |  |
| Answer confirmed | `confirm` | Confirmed an answer |
| Details read back | `readback` |  |
| Goodbye | `goodbye` | Goodbye |
| Time zone question | `tz` | Time zone question |
| Call recording saved | `call-recording` |  |

## Booking and cart

| Name | Phone step | What it is |
|---|---|---|
| Bookings menu | `book` | Booking menu (categories) |
| Bookings menu | `book-choice` | Booking menu: key pressed |
| Categories menu | `cats` |  |
| Categories menu | `cats-choice` |  |
| Category menu | `category` | Category menu |
| Category menu | `category-choice` | Category menu: key pressed |
| Item menu | `product` | Item menu |
| Item menu | `product-choice` | Item menu: key pressed |
| Bounce house menu | `balloon` |  |
| Bounce house list | `balloons` |  |
| Bounce house menu | `balloon-choice` |  |
| Picked a bounce house | `balloon-key` |  |
| Bounce house number, second digit | `balloon-key2` | Jumping balloons: second digit of the balloon number |
| Picked a bounce house | `balloon-pick` |  |
| Laser gun packs | `packs` |  |
| Laser gun packs | `packs-choice` |  |
| Ocean balls offer | `ocean` |  |
| Ocean balls offer | `ocean-choice` |  |
| How many | `qty` | Asked how many |
| Added to cart | `add` | Added to cart |
| After adding to cart | `added-menu` |  |
| Rest of the cart added | `added-rest` |  |
| Second item added | `added-second` |  |
| After adding to cart | `after-add` | After adding: key pressed |
| Shopping cart | `cart` | Shopping cart |
| Shopping cart | `cart-choice` | Shopping cart: key pressed |
| Cart hold: still there? | `cart-hold-key` |  |
| Cart hold ran out | `cart-hold-release` |  |
| Remove from cart | `remove` |  |
| Remove from cart | `remove-choice` |  |
| How many to remove | `remove-qty` |  |
| How many to remove | `remove-qty-choice` |  |
| Welcome back: earlier cart | `resume` |  |
| Welcome back: earlier cart | `resume-choice` |  |
| Welcome back: cart items | `resume-items` |  |
| Welcome back: picked items | `resume-pick` |  |
| Welcome back: items added | `resume-added` |  |
| Welcome back: items added | `resume-added-choice` |  |

## Date and availability

| Name | Phone step | What it is |
|---|---|---|
| Asked for the date | `date` | Asked for the rental date |
| Date entered | `date-heard` | Gave a date |
| Date read back | `date-ask` | Asked to confirm the date |
| Date confirmed | `date-confirm` | Confirmed the date |
| One day or two days | `box18-choice` | Chose: one day, or keep it until the next day |
| Closed day | `closed-key` |  |
| Closed day offer played | `closed-offer` |  |
| Closed day offer | `closed-offer-choice` |  |
| Nearest free date offered | `nearest-date` |  |
| Nearest free date offered | `nearest-choice` |  |
| Other dates offered | `altdates` |  |
| Another date | `another` |  |
| Item already booked | `booked` |  |
| Closest free date offered | `booked-closest` |  |
| Near dates offered | `booked-near` |  |
| Same day, other item | `booked-same` |  |
| Sold out menu | `soldout-choice` | Sold out menu: key pressed |
| Item taken menu | `taken-choice` |  |
| Other size offered | `taken-size` |  |
| Other size offered | `taken-size-choice` |  |
| Second item offer | `second-choice` |  |

## Staff, hours and voicemail

| Name | Phone step | What it is |
|---|---|---|
| Waiting for staff | `staff-hold` |  |
| Customer service closed | `cs-closed` |  |
| Customer service closed | `cs-closed-key` |  |
| Hours of operation | `hours` | Heard our hours (key 7) |
| Ringing staff | `ring` | Ringing staff |
| Asked for a person | `operator` | Asked for a person |
| Staff did not answer | `operator-done` | Staff didn't answer |
| Ringing a staff member | `staff-leg` |  |
| Staff member answered | `staff-leg-accept` |  |
| Staff ringing ended | `staff-leg-status` |  |
| Left the waiting line | `staff-queue-exit` |  |
| Waiting music | `music` |  |
| Voicemail offered | `voicemail-offer` | Offered voicemail |
| Voicemail | `voicemail` | Voicemail |
| Left a voicemail | `voicemail-done` | Left a voicemail |
| Staff heard who is calling | `whisper` |  |
| Staff accepted the call | `whisper-accept` |  |

## Address and details

| Name | Phone step | What it is |
|---|---|---|
| Name | `name` |  |
| Street | `street` |  |
| Apartment or unit | `unit` |  |
| Email address | `email` |  |
| Address | `address` |  |
| Delivery instructions | `directions` |  |
| Delivery instructions | `directions-choice` |  |
| Recording delivery instructions | `directions-record` |  |
| Delivery instructions recorded | `directions-recorded` |  |
| Delivery instructions recorded | `directions-rec-status` |  |
| Address | `addr` |  |
| Address checked | `addr-check` |  |
| Address found | `addr-found` |  |
| Address found | `addr-found-choice` |  |
| House number | `addr-house` |  |
| House number | `addr-house-heard` |  |
| Address lookup | `addr-lookup` |  |
| Address lookup | `addr-lookup-choice` |  |
| Address outside our area | `addr-outside` |  |
| Address outside our area | `addr-outside-choice` |  |
| Address phone number | `addr-phone` |  |
| Address phone number | `addr-phone-heard` |  |
| Delivery price | `addr-price` |  |
| Address read back | `addr-readback` |  |
| Address read back | `addr-readback-choice` |  |
| Street | `addr-street` |  |
| Street | `addr-street-choice` |  |
| Street typed | `addr-street-keys` |  |
| Street not found | `addr-street-none` |  |
| Street not found | `addr-street-none-choice` |  |
| Pick the street | `addr-street-pick` |  |
| Pick the street | `addr-street-pick-choice` |  |
| Street read back | `addr-street-rb` |  |
| Street read back | `addr-street-rb-choice` |  |
| Street typed | `addr-street-typed` |  |
| Apartment or unit | `addr-unit` |  |
| Apartment or unit question | `addr-unit-ask` |  |
| Apartment or unit question | `addr-unit-ask-choice` |  |
| Apartment or unit | `addr-unit-heard` |  |
| Zip code | `addr-zip` |  |
| Zip code | `addr-zip-choice` |  |
| Zip code | `addr-zip-enter` |  |
| Zip code | `addr-zip-heard` |  |

## Checkout

| Name | Phone step | What it is |
|---|---|---|
| Rental terms | `terms` | Rental terms |
| Rental terms | `terms-answer` | Rental terms: answer |
| Phone number | `phone` | Asked for a phone number |
| Phone number | `phone-choice` | Phone number: key pressed |
| Phone number typed | `phone-enter` | Entering a phone number |
| Phone number | `phone-heard` | Gave a phone number |
| Phone number confirmed | `phone-confirm` | Confirmed the phone number |
| Order texts question | `sms-consent` | Order texts question |
| Order texts question | `sms-consent-answer` | Order texts: answer |
| Promo texts question | `promo-consent` | Promo texts question (Step 1) |
| Promo texts question | `promo-consent-answer` | Promo texts: Step 1 answer |
| Promo texts: which number | `promo-which` | Promo texts: which number (Step 2) |
| Promo texts: which number | `promo-which-answer` | Promo texts: Step 2 answer |
| Promo texts: number typed | `promo-enter` | Promo texts: typing a number (Step 3) |
| Promo texts: number read back | `promo-heard` | Promo texts: number read back |
| Promo texts: number confirmed | `promo-confirm` | Promo texts: number confirmed |
| Checkout | `finalize` | Checkout |

## Payment

| Name | Phone step | What it is |
|---|---|---|
| Receipt by email | `receipt-email` |  |
| Receipt by email | `receipt-email-choice` |  |
| How to pay | `pay-choice` |  |
| How to pay | `pay-choice-answer` |  |
| Payment question | `pay-consent` |  |
| Payment question | `pay-consent-answer` |  |
| Payment confirmation | `pay-confirm-how` |  |
| Payment confirmation | `pay-confirm-how-choice` |  |
| Card typed on keypad | `pay-keypad` |  |
| Card payment line | `pay-leg` |  |
| Card payment line joined | `pay-leg-joined` |  |
| Card payment line ended | `pay-leg-status` |  |
| Waiting for the payment line | `pay-leg-wait` |  |
| Card payment finished | `pay-done` |  |
| Payment approved | `pay-approved` |  |
| Payment approved | `pay-approved-choice` |  |
| Payment approved text | `pay-approved-text` |  |
| Payment approved text | `pay-approved-text-choice` |  |
| Payment link | `paylink` |  |
| Payment link | `paylink-choice` |  |
| Card payment by phone | `phonepay-option` |  |
| Card payment started | `phonepay-go` |  |
| Card payment finished | `phonepay-done` |  |
| Card payment: try again? | `phonepay-retry` |  |
| Card payment: try again? | `phonepay-retry-answer` |  |

## Catalog by text or email

| Name | Phone step | What it is |
|---|---|---|
| Catalog menu | `catalog` |  |
| Catalog menu | `catalog-choice` |  |
| Catalog menu | `catalog-key` |  |
| Catalog by text | `catalog-text` |  |
| Catalog by email | `catalog-email` |  |
| Catalog email address | `catalog-part` |  |
| Catalog email address | `catalog-said` |  |
| Catalog email typing help | `catalog-type` |  |
| Catalog email typed | `catalog-typed` |  |
| Catalog email so far | `catalog-got` |  |
| Catalog email so far | `catalog-got-choice` |  |
| Catalog email ending | `catalog-ending` |  |
| Catalog email ending | `catalog-ending-choice` |  |
| Catalog email read back | `catalog-final` |  |
| Catalog email read back | `catalog-final-choice` |  |
| Save the catalog email? | `catalog-save` |  |
| Save the catalog email? | `catalog-save-choice` |  |
| Catalog email sent | `catalog-send` |  |
| Catalog sent | `catalog-done` |  |
| Catalog email checked | `catalog-stt-check` |  |
| Catalog email recorded | `catalog-stt-recorded` |  |
| Catalog text: which number | `tx-which` |  |
| Catalog text: which number | `tx-which-choice` |  |
| Catalog text: number typed | `tx-enter` |  |
| Catalog text: number read back | `tx-heard` |  |
| Catalog text: number read back | `tx-heard-again` |  |
| Catalog text: number confirmed | `tx-confirm` |  |

## Voicemail by phone (star 7 4)

| Name | Phone step | What it is |
|---|---|---|
| Voicemail options | `vm-option` |  |
| Voicemail options | `vm-options` |  |
| No voicemail box | `vm-none` |  |
| No voicemail box | `vm-none-choice` |  |
| Voicemail recorded | `vm-recorded` |  |
| Voicemail greeting | `vm-greeting-key` |  |
| Voicemail by phone: start | `vm-start` |  |
| Voicemail by phone: box number | `vm-num` |  |
| Voicemail by phone: box number | `vm-num-heard` |  |
| Voicemail by phone: password | `vm-pass` |  |
| Voicemail by phone: password | `vm-pass-heard` |  |
| Voicemail by phone: goodbye | `vm-bye` |  |
| Voicemail by phone: main menu | `vm-main` |  |
| Voicemail by phone: main menu | `vm-main-key` |  |
| Voicemail by phone: shared boxes | `vm-shared` |  |
| Voicemail by phone: shared boxes | `vm-shared-key` |  |
| Voicemail by phone: shared box | `vm-sbox` |  |
| Voicemail by phone: shared box | `vm-sbox-key` |  |
| Voicemail by phone: message list | `vm-list` |  |
| Voicemail by phone: message played | `vm-msg` |  |
| Voicemail by phone: message played | `vm-piece` |  |
| Voicemail by phone: while playing | `vm-pkey` |  |
| Voicemail by phone: paused | `vm-pause` |  |
| Voicemail by phone: paused | `vm-pause-key` |  |
| Voicemail by phone: after message | `vm-after` |  |
| Voicemail by phone: after message | `vm-act` |  |
| Voicemail by phone: erase message | `vm-erase` |  |
| Voicemail by phone: erase message | `vm-erase-key` |  |
| Voicemail by phone: forward message | `vm-fwd` |  |
| Voicemail by phone: forward message | `vm-fwd-key` |  |
| Voicemail by phone: forward to | `vm-fwd-list` |  |
| Voicemail by phone: forward to | `vm-fwd-pick` |  |
| Voicemail by phone: add a note | `vm-note` |  |
| Voicemail by phone: add a note | `vm-note-key` |  |
| Voicemail by phone: note recorded | `vm-note-done` |  |
| Voicemail by phone: forwarded | `vm-fwd-do` |  |
| Voicemail by phone: reply | `vm-reply` |  |
| Voicemail by phone: reply | `vm-reply-key` |  |
| Voicemail by phone: send | `vm-send` |  |
| Voicemail by phone: send | `vm-send-key` |  |
| Voicemail by phone: message recorded | `vm-rec-done` |  |
| Voicemail by phone: review recording | `vm-rec-review` |  |
| Voicemail by phone: review recording | `vm-rec-key` |  |
| Voicemail by phone: greeting | `vm-greet` |  |
| Voicemail by phone: greeting | `vm-greet-key` |  |
| Voicemail by phone: greeting recorded | `vm-grec-done` |  |
| Voicemail by phone: review greeting | `vm-grev` |  |
| Voicemail by phone: review greeting | `vm-grev-key` |  |
| Voicemail by phone: options | `vm-opts` |  |
| Voicemail by phone: options | `vm-opts-key` |  |
| Voicemail by phone: new password | `vm-np` |  |
| Voicemail by phone: new password again | `vm-np2` |  |
| Voicemail by phone: password saved | `vm-np-save` |  |
| Voicemail recording saved | `vm-recording` |  |
| Voicemail written out | `vm-transcription` |  |

## Staff voicemail access

| Name | Phone step | What it is |
|---|---|---|
| Staff voicemail: PIN | `vma-pin` | Staff voicemail access: PIN asked |
| Staff voicemail: PIN checked | `vma-pin-check` |  |
| Staff voicemail: choose box | `vma-box` | Staff voicemail access: choose a box |
| Staff voicemail: choose box | `vma-box-choice` |  |
| Staff voicemail menu | `vma-choice` |  |
| Staff voicemail options | `vma-options` |  |
| Staff voicemail: message played | `vma-play` | Staff voicemail access: message played |
| Staff voicemail: new PIN | `vma-newpin` |  |
| Staff voicemail: new PIN again | `vma-newpin-again` |  |
| Staff voicemail: new PIN saved | `vma-newpin-save` |  |
| Staff voicemail: call out | `vma-out` |  |
| Staff voicemail: dialing out | `vma-out-dial` |  |
| Staff voicemail: charge a card | `vma-charge` |  |
| Staff voicemail: charge amount | `vma-charge-amount` |  |
| Staff voicemail: confirm charge | `vma-charge-confirm` |  |
| Staff voicemail: charging | `vma-charge-go` |  |
| Staff voicemail: charge done | `vma-charge-done` |  |


