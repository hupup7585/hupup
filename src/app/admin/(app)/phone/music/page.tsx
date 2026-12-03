import { asc, isNull } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { allPlaces } from "@/lib/music";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import MusicUpload from "./MusicUpload";
import PayMusicWarning from "@/components/PayMusicWarning";
import { addPlaceAction, removePlaceAction, savePlaceListAction, savePlacesAction, saveStaffWaitAction, trashTrackAction, undoMusicAction } from "./actions";
import { placeTracks } from "@/lib/music";
import { BETWEEN_EVERY_MAX, BETWEEN_EVERY_MIN, PLACE_NAME_MAX, START_AFTER_MAX, STOP_AFTER_MAX, STOP_PLACES, VOLUME_MAX, VOLUME_MIN, parsePlaceRules, songVolume } from "@/lib/music-places";
import { trustedMsg } from "@/lib/url-message";
import Segmented from "@/components/Segmented";

export const metadata = { title: "Music · Hup Up Attractions", robots: { index: false } };

/** Music (Abraham, Nov 17, 2026): upload songs, and choose the songs for each place. Owner only. */
export default async function MusicPage({ searchParams }: { searchParams?: Promise<{ m?: string; ms?: string }> }) {
  await requireOwner("/admin/phone/music");
  const sp = (await searchParams) ?? {};
  const saved = trustedMsg(sp.m, sp.ms);
  const tracks = await db.select().from(schema.musicTracks).where(isNull(schema.musicTracks.trashedAt)).orderBy(asc(schema.musicTracks.createdAt));
  const s = (await getSettings()) as Record<string, unknown>;
  // New plan 9B item 16: every place, the built-in ones and the ones the Owner added
  const places = allPlaces(s);
  const chosen = (place: string) => places.find((p) => p.id === place)?.songs ?? [];
  const ringFirst = Number(s.timerStaffRingBeforeMusic ?? 0);
  const staffMode = !s.staffHoldMusicOn ? "ringing" : ringFirst > 0 ? "ring-then-music" : "music";
  const staffSongs = (await placeTracks("staff")).length > 0;
  const rules = parsePlaceRules(s.musicPlaceRules);
  const done = tracks.filter((t) => t.complete);
  const ordered = (place: string) => {
    const ids = chosen(place);
    return [...ids.map((id) => done.find((t) => String(t.id) === id)).filter((t): t is (typeof done)[number] => Boolean(t)), ...done.filter((t) => !ids.includes(String(t.id)))];
  };
  const mins = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  return (
    <div className="w-full">
      <h1 className="text-2xl font-black sm:text-3xl">Music</h1>
      <PayMusicWarning />
      {/* Rule R6 (Abraham, Dec 2, 2026): the last save on this page can be undone */}
      <form action={undoMusicAction} className="mt-2">
        <ConfirmSubmit message="Undo the last change on the Music page? The settings go back to what they were before it." className="btn-ghost px-3 py-1 text-sm" data-music-undo>Undo Last Change</ConfirmSubmit>
      </form>
      {saved && <p role="status" className="mt-2 rounded-lg bg-mint/15 p-2 text-sm font-semibold text-[#13895C]" data-music-msg>{saved}</p>}
      <p className="mb-5 mt-1 text-muted">
        Songs play like a radio: callers waiting at the same time hear the same music, and when nobody is waiting it pauses and the next caller picks it up from there.
      </p>
      <section className="card mb-5 p-5">
        <h2 className="text-xl font-black">Songs</h2>
        <p className="mb-3 mt-1 text-sm text-muted">MP3 or WAV. Each song is saved in phone quality (the phone line carries only phone-quality sound).</p>
        <MusicUpload />
        <ul className="mt-4 divide-y divide-line" data-music-list>
          {tracks.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="flex-1 font-bold">{t.name}</span>
              <span className="text-sm text-muted">{t.complete ? mins(t.durationSec) : "Not finished"}</span>
              {/* The whole song (Abraham, Nov 18, 2026), and Download of the original file the Owner uploaded */}
              {t.complete && <audio controls preload="none" src={`/api/admin/music/${t.id}`} className="h-8" data-music-play={t.id} />}
              {t.complete && (
                <a className="btn-ghost px-3 py-1 text-sm" href={`/api/admin/music/${t.id}?download=1`} download={t.originalName ?? `${t.name} (phone quality).wav`} data-music-download={t.id}>
                  Download
                </a>
              )}
              <form action={trashTrackAction}>
                <input type="hidden" name="id" value={t.id} />
                <ConfirmSubmit message={`Remove "${t.name}"? It stops playing everywhere.`} className="btn-ghost px-3 py-1 text-sm text-coral">Remove</ConfirmSubmit>
              </form>
            </li>
          ))}
          {!tracks.length && <li className="py-3 text-muted">No songs yet.</li>}
        </ul>
      </section>
      {/* New plan 9B item 16 (Abraham, Dec 2, 2026): the places: rename, turn on or off, add, remove (added ones only) */}
      <section className="card mb-5 p-5" id="music-places">
        <h2 className="text-xl font-black">Music Places</h2>
        <p className="mb-3 mt-1 text-sm text-muted">Where callers can hear music. A place turned off has no music (waiting for staff rings; the payment line is dialed without music). Built-in places are used by the phone, so they can be turned off but not removed. A place you add needs Claude to connect it to the phone before callers hear it.</p>
        <form action={savePlaceListAction} className="grid gap-2">
          {places.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-3" data-music-place={p.id}>
              <input name={`name-${p.id}`} defaultValue={p.name} maxLength={PLACE_NAME_MAX} className="input w-72 px-2 py-1" aria-label={`Name of ${p.name}`} />
              <Segmented name={`on-${p.id}`} value="1" defaultOn={p.on} ariaLabel={`${p.name} on or off`} />
              <span className={`text-sm font-semibold ${p.hooked ? "text-[#13895C]" : "text-coral"}`} data-music-place-status={p.hooked ? "connected" : "needs-claude"}>{p.hooked ? "Connected" : "Needs Claude to Connect"}</span>
            </div>
          ))}
          <button className="btn-dark w-fit">Save Places</button>
        </form>
        {places.some((p) => !p.builtIn) && (
          <ul className="mt-3 grid gap-1 text-sm">
            {places.filter((p) => !p.builtIn).map((p) => (
              <li key={p.id} className="flex items-center gap-2">
                <form action={removePlaceAction}>
                  <input type="hidden" name="id" value={p.id} />
                  <ConfirmSubmit message={`Remove the place "${p.name}"? Its song choices are removed with it.`} className="btn-ghost px-3 py-1 text-sm text-coral">Remove {p.name}</ConfirmSubmit>
                </form>
              </li>
            ))}
          </ul>
        )}
        <form action={addPlaceAction} className="mt-3 flex flex-wrap items-center gap-2">
          <input name="name" maxLength={PLACE_NAME_MAX} placeholder="New place name" className="input w-72 px-2 py-1" aria-label="New place name" required />
          <button className="btn-ghost px-3 py-1 text-sm">Add Place</button>
        </form>
      </section>
      {/* New plan 9B item 12 (Abraham, Dec 2, 2026): what callers hear while staff are rung */}
      <section className="card mb-5 p-5" id="staff-wait" data-staff-wait={staffMode}>
        <h2 className="text-xl font-black">While Callers Wait for Staff</h2>
        <p className="mb-3 mt-1 text-sm text-muted">What a caller hears while staff phones are rung (customer service, the operator and the other lines). With music, staff phones show the hotline number instead of the customer&apos;s number.</p>
        {staffMode !== "ringing" && !staffSongs && (
          <p role="alert" className="mb-3 rounded-lg bg-coral/10 p-2 text-sm font-semibold text-coral" data-staff-wait-no-song>
            No song is ticked for waiting for staff and &quot;2 Phone Holding Music&quot; is not uploaded, so callers hear ringing until a song is chosen below.
          </p>
        )}
        <form action={saveStaffWaitAction} className="grid gap-2">
          <label className="flex items-center gap-2"><input type="radio" name="mode" value="ringing" defaultChecked={staffMode === "ringing"} /> Ringing</label>
          <label className="flex items-center gap-2"><input type="radio" name="mode" value="music" defaultChecked={staffMode === "music"} /> Music</label>
          <label className="flex flex-wrap items-center gap-2">
            <input type="radio" name="mode" value="ring-then-music" defaultChecked={staffMode === "ring-then-music"} /> Ringing First, Then Music, After
            <input type="number" name="seconds" min={6} max={300} defaultValue={ringFirst || 30} className="input w-24" aria-label="Seconds of ringing" /> Seconds
          </label>
          <p className="text-sm text-muted">Default: ringing. Ringing first counts in 6-second ring cycles.</p>
          <button className="btn-dark w-fit">Save</button>
        </form>
      </section>
      <section className="card mb-5 p-5" id="places">
        <h2 className="text-xl font-black">Where Each Song Plays</h2>
        <p className="mb-3 mt-1 text-sm text-muted">Tick the songs for each place; they play in the order of the numbers (or shuffled). The percent is each song&apos;s volume at that place: 100 is as uploaded, from 10 to 200 (above 100 can sound distorted). No song ticked: no music there, except while callers wait for staff, where the song "2 Phone Holding Music" plays when it is uploaded.</p>
        <form action={savePlacesAction} className="grid gap-5 sm:grid-cols-2" data-music-places>
          {places.map(({ id: place, name, hooked, on }) => (
            <fieldset key={place}>
              <legend className="label">
                {name}
                {!on && <span className="ml-2 text-xs font-semibold text-muted">(Off)</span>}
                {!hooked && <span className="ml-2 text-xs font-semibold text-coral">(Needs Claude to Connect)</span>}
              </legend>
              {/* New plan 9B item 13 (Abraham, Dec 2, 2026): the order per place (chosen songs first, in their order), and shuffle */}
              {ordered(place).map((t, i) => (
                <div key={t.id} className="flex items-center gap-2 py-1">
                  <input type="number" name={`${place}-pos-${t.id}`} min={1} max={999} defaultValue={i + 1} className="input w-16 px-2 py-1" aria-label={`Order of ${t.name}`} data-music-pos={`${place}-${t.id}`} />
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name={place} value={t.id} defaultChecked={chosen(place).includes(String(t.id))} /> {t.name}
                  </label>
                  {/* New plan 9B item 14: this song's volume at this place, in percent (100 = as uploaded) */}
                  <input type="number" name={`${place}-vol-${t.id}`} min={VOLUME_MIN} max={VOLUME_MAX} defaultValue={songVolume(rules[place] ?? {}, t.id)} className="input ml-auto w-20 px-2 py-1" aria-label={`Volume of ${t.name} (percent)`} data-music-vol={`${place}-${t.id}`} />
                  <span className="text-sm text-muted">%</span>
                </div>
              ))}
              <label className="mt-2 flex items-center gap-2 text-sm">
                <input type="checkbox" name={`${place}-shuffle`} value="1" defaultChecked={Boolean(rules[place]?.shuffle)} data-music-shuffle={place} /> Shuffle (A Different Song Each Time One Ends)
              </label>
              {/* New plan 9B item 15 (Abraham, Dec 2, 2026): how the music plays at this place; every default is today's */}
              <div className="mt-3 grid gap-2 text-sm" data-music-play-rules={place}>
                <label className="grid gap-1">
                  <span className="font-semibold">How It Plays</span>
                  <select name={`${place}-style`} defaultValue={rules[place]?.style ?? "radio"} className="input">
                    <option value="radio">Like a radio: callers waiting together hear the same music (default)</option>
                    <option value="start">From the start: each caller starts at the start song</option>
                  </select>
                </label>
                <label className="grid gap-1">
                  <span className="font-semibold">Start Song</span>
                  <select name={`${place}-start`} defaultValue={String(rules[place]?.startSong ?? "")} className="input">
                    <option value="">The First Song in the Order (Default)</option>
                    {done.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </label>
                <label className="flex flex-wrap items-center gap-2">
                  Start the music after <input type="number" name={`${place}-after`} min={0} max={START_AFTER_MAX} defaultValue={rules[place]?.startAfter ?? 0} className="input w-20 px-2 py-1" /> seconds of quiet (0 = at once, the default)
                </label>
                {(STOP_PLACES as readonly string[]).includes(place) ? (
                  <>
                    <label className="flex flex-wrap items-center gap-2">
                      Stop after <input type="number" name={`${place}-stop`} min={0} max={STOP_AFTER_MAX} defaultValue={rules[place]?.stopAfter ?? 0} className="input w-20 px-2 py-1" /> minutes of music, then the line&apos;s voicemail (0 = no limit of its own, the default; the ringing rounds still end the wait)
                    </label>
                    <label className="flex flex-wrap items-center gap-2">
                      Line before the voicemail <input name={`${place}-stopline`} defaultValue={rules[place]?.stopLine ?? "none"} className="input w-56 px-2 py-1" aria-label="Recording slot played when the music stops" /> (A Recording Slot Name, or None)
                    </label>
                  </>
                ) : (
                  <p className="text-muted" data-music-stop-locked={place}>Stop after N minutes: fixed here. The payment line wait has its own limit, so a payment is always checked before the call moves on (Sola PhonePay page).</p>
                )}
                <label className="flex flex-wrap items-center gap-2">
                  Between songs, play <input name={`${place}-between`} defaultValue={rules[place]?.betweenLine ?? "none"} className="input w-56 px-2 py-1" aria-label="Recording slot played between songs" /> at most every <input type="number" name={`${place}-every`} min={BETWEEN_EVERY_MIN} max={BETWEEN_EVERY_MAX} defaultValue={rules[place]?.betweenEvery ?? 2} className="input w-20 px-2 py-1" /> Minutes (A Recording Slot Name, or None, the Default)
                </label>
              </div>
            </fieldset>
          ))}
          <button className="btn-dark w-fit sm:col-span-2">Save</button>
        </form>
      </section>
    </div>
  );
}
