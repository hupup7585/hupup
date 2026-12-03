import { trustedMsg } from "@/lib/url-message";
import { getSettings } from "@/lib/settings";
import { requireOwner } from "@/lib/auth";
import StockAddressForm from "../settings/StockAddressForm";
import { DeliveryPricingForm } from "../settings/PricingForms";
import { DELIVERY_TEMPLATES } from "@/lib/delivery-templates";
import { PROMO_CENTS, deliveryPromoActive, isLocalArea, savedAreas, zoneFee } from "@/lib/delivery-areas";
import { checkAddressAction, moveZoneAction, reloadMapAction, saveAddressCheckAction, saveAreasAction, saveFlatDeliveryAction, saveLocalStreetsAction, saveZoneMapAction, saveZonePricesAction, undoZoneAction } from "./area-actions";
import { LINE_METERS, NEARBY_COUNTIES, countiesOf, lineMetersOf, zonesForAdmin, ZONE_LIST_KEY } from "@/lib/delivery-zone-list";
import { configHistory } from "@/lib/config-versions";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import { flatPrices } from "@/lib/delivery-flat";
import Segmented from "@/components/Segmented";
import RentalDaysForm from "./RentalDaysForm";
import { PICKUP_RULES, RENTAL_RULES_CONNECTED, WEEKDAYS, parsePickupRules, parseTypeTimes, sameDayReuse } from "@/lib/rental-days";
import { parseItemTypes, typeDefs } from "@/lib/item-types";

const usd = (c: number | string) => `$${(Number(c) / 100).toFixed(2)}`;

/** Deliveries → Delivery settings: delivery area, fees, stock address and the approved delivery texts. Owner only. */
import { word } from "@/lib/customer-words";

export default async function DeliverySettingsPage({ searchParams }: { searchParams: Promise<{ m?: string; ms?: string }> }) {
  await requireOwner("/admin/delivery-settings");
  await (await import("@/lib/customer-words")).loadWords(); // the delivery texts in the Owner's words (Settings > Wording)
  const settings = await getSettings();
  const sp0 = await searchParams;
  const m = trustedMsg(sp0.m, sp0.ms);
  const areas = savedAreas(settings.deliveryAreas);
  // New plan item 57 (Dec 2, 2026): the zones as a list (on or off, order, prices), the map link, the line, the counties
  const zones = zonesForAdmin(areas, settings.deliveryZoneList);
  const zoneHist = (await Promise.all([ZONE_LIST_KEY, "deliveryMapUrl", "zoneLineMeters", "deliveryCounties"].map((k) => configHistory(k, 5))))
    .flat()
    .filter((h) => h.status === "live" || h.status === "replaced")
    .sort((a, b) => new Date(b.publishedAt ?? b.createdAt).getTime() - new Date(a.publishedAt ?? a.createdAt).getTime())
    .slice(0, 5);
  const counties = countiesOf(settings.deliveryCounties);
  return (
    <div className="w-full">
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">Delivery Settings</h1>
      <p className="mb-5 text-muted">Delivery area and fees, where the day&rsquo;s run starts, and the texts drivers can send.</p>
      {m && <p className="mb-4 rounded-lg bg-[#E7F1FB] p-3 text-sm font-semibold text-navy" data-areas-message>{m}</p>}
      <section className="card mb-6 p-5" id="rental-days">
        <h2 className="mb-1 text-lg font-extrabold">Rental Days</h2>
        <p className="mb-3 text-sm text-muted">Whole rental days: when deliveries come and when pickups are ready. Nothing changes until you change it here.</p>
        {(() => {
          const st = settings as unknown as Record<string, unknown>;
          return (
            <RentalDaysForm
              initial={{ window: String(st.rentalDeliveryWindow ?? ""), pickupBy: String(st.rentalPickupBy ?? ""), reuse: sameDayReuse(st), pickupRules: parsePickupRules(st.rentalPickupRules), typeTimes: parseTypeTimes(st.rentalTypeTimes) }}
              weekdays={WEEKDAYS}
              rules={PICKUP_RULES}
              types={typeDefs(parseItemTypes(st.itemTypes)).filter((t) => t.on).map((t) => ({ id: t.id, name: t.name }))}
              connected={RENTAL_RULES_CONNECTED}
            />
          );
        })()}
      </section>
      {(() => {
        const p = flatPrices(settings as never);
        const money = (k: string) => (Number((settings as Record<string, unknown>)[k] ?? 0) / 100).toFixed(2);
        const row = (label: string, kj: string, out: string) => (
          <div className="grid gap-3 sm:grid-cols-[10rem_1fr_1fr] sm:items-end">
            <span className="font-semibold">{label}</span>
            <label className="block"><span className="label">In Kiryas Joel ($)</span><input name={kj} defaultValue={money(kj)} inputMode="decimal" className="input" /></label>
            <label className="block"><span className="label">Outside Kiryas Joel ($)</span><input name={out} defaultValue={money(out)} inputMode="decimal" className="input" /></label>
          </div>
        );
        return (
          <section className="card mb-6 p-5" id="flat" data-flat-delivery>
            <h2 className="mb-1 text-lg font-extrabold">Delivery Prices (One Charge per Order)</h2>
            {/* WF-31: staff see that these prices are not used while the two-zone fee is on */}
            {((settings as Record<string, unknown>).deliveryTwoZoneOnly === true || (settings as Record<string, unknown>).deliveryTwoZoneOnly === "true") && (
              <p className="mb-2 rounded-lg border border-line bg-[#fff6e0] p-2 text-sm" data-two-zone-note>
                One Two-Zone Delivery Fee for Every Booking is on (All Settings, Delivery): every booking now pays the Kiryas Joel or Nearby Towns price from Delivery Prices by Map Area below, and the prices in this box are not used until it is turned off.
              </p>
            )}
            <p className="mb-3 text-sm text-muted">
              Each order pays ONE delivery charge, however many days and items it has, and the same price every day of the week (the 4th Sunday is not doubled).
              Inside the Kiryas Joel line on the map is &ldquo;in Kiryas Joel&rdquo;; every other colored area is &ldquo;outside&rdquo;. An order with laser tag pays the laser tag price;
              an order with bounce houses (and no laser tag) pays the bounce house price; ocean balls have no delivery charge. Paddle boats: the first boat pays the
              paddle boat price (or nothing extra when the order already has another item), and each extra boat adds the extra boat amount. Examples today: 3 paddle
              boats in Kiryas Joel = ${(p.paddle.kj / 100).toFixed(2)} + ${(p.extraBoat / 100).toFixed(2)} + ${(p.extraBoat / 100).toFixed(2)}; 2 paddle boats with laser tag in Kiryas Joel = ${(p.laser.kj / 100).toFixed(2)} + ${(p.extraBoat / 100).toFixed(2)}. The phone, New booking, the payment page, invoices and receipts all use these prices.
            </p>
            <form action={saveFlatDeliveryAction} className="grid gap-3 rounded-xl border border-line p-4">
              {row("Bounce houses", "deliveryBounceKjCents", "deliveryBounceOutCents")}
              {row("Laser tag", "deliveryLaserKjCents", "deliveryLaserOutCents")}
              {row("Paddle boats (first boat)", "deliveryPaddleKjCents", "deliveryPaddleOutCents")}
              <div className="grid gap-2 sm:grid-cols-[auto_10rem] sm:items-end">
                <div className="flex items-center gap-2 text-sm"><Segmented name="deliveryExtraBoatOn" defaultOn={p.extraBoat > 0 || settings.deliveryExtraBoatOn !== false} ariaLabel="Add an amount for each extra paddle boat (on by default)" /> Add an amount for each extra paddle boat (on by default)</div>
                <label className="block"><span className="label">Each Extra Boat ($)</span><input name="deliveryExtraBoatCents" defaultValue={money("deliveryExtraBoatCents")} inputMode="decimal" className="input" /></label>
              </div>
              <div className="grid gap-2 sm:grid-cols-[auto_10rem] sm:items-end">
                <div className="flex items-center gap-2 text-sm"><Segmented name="deliveryExtraItemOn" defaultOn={Boolean(settings.deliveryExtraItemOn)} ariaLabel="Add $5 for each extra item" /> Add $5 for each extra item: every item after the first adds this amount (off by default; ocean balls never count; an extra paddle boat uses the extra boat amount instead)</div>
                <label className="block"><span className="label">Each Extra Item ($)</span><input name="deliveryExtraItemCents" defaultValue={money("deliveryExtraItemCents")} inputMode="decimal" className="input" /></label>
              </div>
              <button className="btn-dark w-fit">Save Delivery Prices</button>
            </form>
          </section>
        );
      })()}
      <section className="card mb-6 p-5" id="areas" data-delivery-areas>
        <h2 className="mb-1 text-lg font-extrabold">Delivery Prices by Map Area</h2>
        <p className="mb-3 text-sm text-muted">
          The house decides, not the street: the zone on your Google map (&ldquo;Price list&rdquo;) that the house sits in. Inside the KJ line is &ldquo;in Kiryas Joel&rdquo;; any other colored area is &ldquo;outside Kiryas Joel&rdquo; for the delivery prices above; outside every colored area there is no delivery. Since Nov 27, 2026 the zone prices below are no longer the order&rsquo;s delivery charge (they stay for the free delivery promo and the town lists). Nobody can change the price on an order by hand. To change a shape, edit it on the Google map, then press Reload the map; your names and prices here are kept.
        </p>
        <form action={saveZonePricesAction} className="mb-4 grid gap-3 rounded-xl border border-line p-4" data-zone-prices>
          <h3 className="font-bold">Zone Prices</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block"><span className="label">Kiryas Joel ($)</span><input name="kj" defaultValue={(Number(settings.deliveryFeeKjCents) / 100).toFixed(2)} inputMode="decimal" className="input" /></label>
            <label className="block"><span className="label">Nearby Towns ($)</span><input name="area" defaultValue={(Number(settings.deliveryFeeAreaCents) / 100).toFixed(2)} inputMode="decimal" className="input" /></label>
            <label className="block"><span className="label">Anywhere Else in Orange County ($)</span><input name="outside" defaultValue={(Number(settings.deliveryFeeOutsideCents) / 100).toFixed(2)} inputMode="decimal" className="input" /></label>
          </div>
          <h3 className="mt-2 font-bold">Free Delivery Promo</h3>
          <div className="flex items-center gap-2 text-sm"><Segmented name="promoOn" defaultOn={Boolean(settings.deliveryPromoOn)} ariaLabel="On: Kiryas Joel delivery free" /> On: Kiryas Joel delivery free, nearby towns {usd(PROMO_CENTS.area)}. Anywhere else in Orange County stays {usd(zoneFee("outside", { ...settings, deliveryPromoOn: false }))}.</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="label">Starts (Blank = Right Away)</span><input type="date" name="promoStart" defaultValue={settings.deliveryPromoStart} className="input" /></label>
            <label className="block"><span className="label">Ends (Blank = Until You Turn It Off)</span><input type="date" name="promoEnd" defaultValue={settings.deliveryPromoEnd} className="input" /></label>
          </div>
          <p className="text-sm font-semibold" data-promo-status>{deliveryPromoActive(settings) ? "The promo is on today." : settings.deliveryPromoOn ? "The promo is switched on, but today is outside its dates." : "The promo is off: regular prices."}</p>
          <button className="btn-dark w-fit">Save Prices</button>
        </form>
        {areas.length === 0 ? (
          <p className="mb-3 text-sm">The map is not loaded yet, so the town lists below are used. Press Reload the map.</p>
        ) : (
          <form action={saveAreasAction} className="mb-3 grid gap-2" data-zone-list>
            {zones.map((a, i) => (
              <div key={a.id} className={`grid items-end gap-2 rounded-lg border border-line p-2 sm:grid-cols-[1fr_12rem_auto_auto] ${a.off ? "opacity-60" : ""}`} data-zone={a.id}>
                <input type="hidden" name="zone" value={a.id} />
                <label className="block"><span className="label">Area Name {a.mapName !== a.name && <span className="text-xs text-muted">(on the map: {a.mapName})</span>}</span><input name={`name:${a.id}`} defaultValue={a.name} className="input" /></label>
                <label className="block"><span className="label">Prices</span><select name={`group:${a.id}`} defaultValue={isLocalArea(a) ? "kj" : "out"} className="input"><option value="kj">Kiryas Joel Prices</option><option value="out">Outside Kiryas Joel Prices</option></select></label>
                <div className="grid gap-1"><span className="label">On or Off</span><Segmented name={`on:${a.id}`} defaultOn={!a.off} ariaLabel={`${a.name} on or off`} /></div>
                <div className="flex gap-1">
                  <button formAction={moveZoneAction} name="move" value={`${a.id}|-1`} className="btn-ghost px-2" disabled={i === 0} aria-label={`Move ${a.name} up`}>Up</button>
                  <button formAction={moveZoneAction} name="move" value={`${a.id}|1`} className="btn-ghost px-2" disabled={i === zones.length - 1} aria-label={`Move ${a.name} down`}>Down</button>
                </div>
              </div>
            ))}
            <span className="text-xs text-muted">Off = kept on this list, but not used: a house there is priced as outside every zone. When a house is in two zones, a zone with the Kiryas Joel prices wins, then the one higher on this list. To add a zone or change a shape, draw it on the Google map, then press Reload the Map.</span>
            <div className="flex items-center justify-between gap-2 rounded-lg bg-[#F5F7FA] p-2 text-sm"><span>Anywhere else in Orange County (outside every colored area)</span><b>{usd(zoneFee("outside", settings))}</b></div>
            <span className="text-xs text-muted">Prices today, from Zone prices above. A house on a zone line gets the lower price. The map&rsquo;s own price labels are not used.</span>
            <button className="btn-dark w-fit">Save Zones</button>
          </form>
        )}
        <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
          <form action={reloadMapAction}><button className="btn-ghost">Reload the Map</button></form>
          <form action={checkAddressAction} className="flex flex-1 flex-wrap items-end gap-2">
            <label className="block min-w-48 flex-1"><span className="label">Check an Address</span><input name="address" className="input" placeholder="12 Forest Road, Monroe, NY 10950" /></label>
            <button className="btn-ghost">Check</button>
          </form>
        </div>
        {settings.deliveryAreasLoadedAt && <p className="mt-2 text-xs text-muted">Map last loaded {new Date(settings.deliveryAreasLoadedAt).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}.</p>}
        <form action={saveZoneMapAction} className="mt-4 grid gap-3 rounded-xl border border-line p-4" id="zone-map" data-zone-map>
          <h3 className="font-bold">Map, Line and Counties</h3>
          <label className="block"><span className="label">Google Map Link</span><input name="mapUrl" defaultValue={String(settings.deliveryMapUrl ?? "")} placeholder="Empty = today's map" className="input" /><span className="text-xs text-muted">The Google My Maps map the zones come from (shared so anyone with the link can view). After a change, press Reload the Map.</span></label>
          <label className="block"><span className="label">On the Line Within (Meters)</span><input type="number" name="lineMeters" min={LINE_METERS.min} max={LINE_METERS.max} defaultValue={lineMetersOf(settings.zoneLineMeters)} className="input w-28" /><span className="text-xs text-muted">A house this close to a zone line counts as on the line and gets the lower price. Today: {LINE_METERS.default}.</span></label>
          <fieldset><legend className="label">Counties Outside Every Zone</legend>
            <div className="flex flex-wrap gap-3 text-sm">{NEARBY_COUNTIES.map((c) => <label key={c.geoid} className="flex items-center gap-1"><input type="checkbox" name="county" value={c.geoid} defaultChecked={counties.includes(c.geoid)} /> {c.name}</label>)}</div>
            <span className="text-xs text-muted">Outside every zone, we deliver only to houses in these counties. Today: Orange County, NY only.</span>
          </fieldset>
          <button className="btn-dark w-fit">Save Map, Line and Counties</button>
        </form>
        <div className="mt-3 text-sm" data-zone-history>
          <h3 className="font-bold">History</h3>
          {zoneHist.length ? (
            <>
              <ul className="mt-1 grid gap-1">{zoneHist.map((h) => <li key={h.id}>{new Date(h.publishedAt ?? h.createdAt).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}: {h.reason}</li>)}</ul>
              <form action={undoZoneAction} className="mt-2"><ConfirmSubmit message="Undo the last change to the zones, the map link, the line or the counties?" className="btn-ghost">Undo the Last Change</ConfirmSubmit></form>
            </>
          ) : (
            <p className="text-muted">No changes yet: every zone as on the map, as today.</p>
          )}
        </div>
      </section>
      <section className="card mb-6 p-5" id="streets" data-local-streets>
        <h2 className="mb-1 text-lg font-extrabold">Kiryas Joel Street List</h2>
        <p className="mb-3 text-sm text-muted">One street per line. When a caller or staff member types a street that is close to one of these, the order page suggests the right spelling. It does not change any price.</p>
        <form action={saveLocalStreetsAction} className="grid gap-2">
          <textarea aria-label="Local Streets, One a Line" name="streets" rows={8} defaultValue={String(settings.localStreets ?? "")} className="input font-mono text-sm" />
          <button className="btn-dark w-fit">Save Streets</button>
        </form>
      </section>
      <section className="card mb-6 p-5" id="fees">
        <h2 className="mb-1 text-lg font-extrabold">Town Lists</h2>
        <p className="mb-3 text-sm text-muted">Used before the map is loaded, and when no map service can place a house (see Address check below): then the price comes from the town the customer gave.</p>
        <DeliveryPricingForm initial={{ deliveryFeeKjCents: settings.deliveryFeeKjCents, deliveryFeeAreaCents: settings.deliveryFeeAreaCents, zoneKjPlaces: settings.zoneKjPlaces, zoneAreaPlaces: settings.zoneAreaPlaces }} />
      </section>
      {/* Address check with two backups (Abraham, Nov 27, 2026, 2:02 AM) */}
      <section className="card mb-6 p-5" id="address-check" data-address-check>
        <h2 className="mb-1 text-lg font-extrabold">Address Check (Two Free Backups)</h2>
        <p className="mb-3 text-sm text-muted">
          Every delivery address is placed on the map to find its zone. {process.env.GOOGLE_MAPS_API_KEY ? "Google Maps is tried first." : "Google Maps is not set up (no key), so backup 1 is tried first."} If a service fails, takes too long (about 4 to 5 seconds) or finds nothing, the next one is asked. Both backups are free and need no card. If all of them fail, the customer is not stopped: the price comes from the town they gave (the town lists below), the order is marked red &ldquo;Address not confirmed yet&rdquo;, and the address is checked again automatically. You get one text per order per problem (still not confirmed after the first hour, the address does not exist, or the house is in a different zone than the customer paid for). Nothing is charged, refunded or cancelled by itself.
        </p>
        <form action={saveAddressCheckAction} className="grid gap-3 sm:grid-cols-2">
          <div className="flex items-start gap-2 sm:col-span-2"><Segmented name="geoBackupCensusOn" defaultOn={settings.geoBackupCensusOn !== false} ariaLabel="Backup 1: US Census Bureau" /> <span><b>Backup 1: US Census Bureau.</b> The government&rsquo;s free address service. Gives the spot on the map and the county.</span></div>
          <div className="flex items-start gap-2 sm:col-span-2"><Segmented name="geoBackupOsmOn" defaultOn={settings.geoBackupOsmOn !== false} ariaLabel="Backup 2: OpenStreetMap" /> <span><b>Backup 2: OpenStreetMap.</b> Free world map. At most one lookup a second, so it is only asked when the others fail.</span></div>
          <label className="block"><span className="label">Re-Check Every (Minutes) at First</span><input name="addressRecheckEarlyMinutes" type="number" min={5} max={120} defaultValue={String(settings.addressRecheckEarlyMinutes)} className="input" /></label>
          <label className="block"><span className="label">For the First (Minutes)</span><input name="addressRecheckEarlyForMinutes" type="number" min={0} max={1440} defaultValue={String(settings.addressRecheckEarlyForMinutes)} className="input" /></label>
          <label className="block"><span className="label">Then Re-Check Every (Minutes)</span><input name="addressRecheckLaterMinutes" type="number" min={15} max={1440} defaultValue={String(settings.addressRecheckLaterMinutes)} className="input" /></label>
          <label className="block sm:col-span-2"><span className="label">Rest of Orange County, Town Names (One per Line)</span><textarea name="zoneCountyPlaces" rows={6} defaultValue={String(settings.zoneCountyPlaces ?? "")} className="input font-mono text-sm" /></label>
          <div className="sm:col-span-2"><button className="btn-dark w-fit">Save Address Check</button></div>
        </form>
      </section>
      {/* New plan WF-8-2 / WF-8-6: the vehicle list (the Owner's switch, Off = not shown) */}
      {settings.vehiclesOn === true && (await (async () => {
        const { listVehicles } = await import("@/lib/vehicles");
        const { addVehicleAction, updateVehicleAction } = await import("./vehicle-actions");
        const list = await listVehicles();
        return (
          <section className="card mb-6 p-5" id="vehicles" data-vehicles>
            <h2 className="mb-1 text-lg font-extrabold">Vehicles</h2>
            <p className="mb-3 text-sm text-muted">Staff choose a vehicle and a helper for each delivery and pickup on the order page. Items per day: how many items it carries in a day (empty = not checked); the order page warns when a vehicle has more that day. A vehicle turned off stays on old orders.</p>
            <ul className="mb-4 grid gap-2">
              {list.map((v) => (
                <li key={v.id}>
                  <form action={updateVehicleAction} className="flex flex-wrap items-end gap-2" data-vehicle={v.id}>
                    <input type="hidden" name="id" value={v.id} />
                    <label className="block"><span className="label">Name</span><input name="name" defaultValue={v.name} maxLength={40} className="input" required /></label>
                    <label className="block"><span className="label">Items per Day</span><input name="capacity" defaultValue={v.capacity ?? ""} inputMode="numeric" className="input w-28" /></label>
                    <div className="flex items-center gap-2 pb-2 text-sm"><Segmented name="active" defaultOn={v.active} ariaLabel={`${v.name} in use`} /> In Use</div>
                    <button className="btn-dark">Save</button>
                  </form>
                </li>
              ))}
              {!list.length && <li className="text-sm text-muted">No vehicles yet.</li>}
            </ul>
            <form action={addVehicleAction} className="flex flex-wrap items-end gap-2">
              <label className="block"><span className="label">New Vehicle</span><input name="name" maxLength={40} className="input" placeholder="For example Big Van" required /></label>
              <label className="block"><span className="label">Items per Day</span><input name="capacity" inputMode="numeric" className="input w-28" /></label>
              <button className="btn-dark">Add Vehicle</button>
            </form>
          </section>
        );
      })())}
      <section className="card mb-6 p-5" id="stock">
        <h2 className="mb-3 text-lg font-extrabold">Delivery Routes: Stock Address</h2>
        <StockAddressForm initial={settings.stockAddress} />
      </section>

      <section className="card mb-6 p-5" id="templates">
        <h2 className="mb-1 text-lg font-extrabold">Delivery Texts (Templates)</h2>
        <p className="mb-3 text-sm text-muted">Your approved wording. Drivers pick one of these; they can&rsquo;t type their own. Change the words on <a href="/admin/owner-settings/words?section=deliverytexts" className="font-semibold text-navy underline">Settings &gt; Wording, Delivery texts to customers</a>.</p>
        <ul className="grid gap-3">
          {Object.entries(DELIVERY_TEMPLATES).map(([k, t]) => (
            <li key={k} className="rounded-lg border border-line p-3">
              <div className="font-bold">{t.label}</div>
              <div className="text-sm text-muted">{word(`deliverytext.${k}`)}</div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
