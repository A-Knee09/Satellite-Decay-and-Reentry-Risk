import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiGet, formatDate, formatNumber, type DecayEvent, type Page, type SyncFeed } from "../api";

type HomeData = { satellites: Page<unknown>; decays: Page<DecayEvent>; sync: SyncFeed[] };
const blinkPoints = [[5,2,"*"],[13,7,"+"],[19,15,"."],[28,3,"+"],[36,12,"*"],[45,5,"."],[51,14,"+"],[8,12,"."],[39,4,"+"]] as const;

export default function Overview() {
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState(false);
  const [frame, setFrame] = useState(0);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError(false);
    try {
      const [satellites, decays, sync] = await Promise.all([
        apiGet<Page<unknown>>("/satellites?limit=1", signal),
        apiGet<Page<DecayEvent>>("/decays?limit=1", signal),
        apiGet<SyncFeed[]>("/sync-status", signal),
      ]);
      setData({ satellites, decays, sync });
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setError(true);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => setFrame((current) => (current + 1) % 48), 150);
    return () => window.clearInterval(timer);
  }, []);

  const lastSync = data?.sync.map((feed) => feed.last_success_at).filter((value): value is string => Boolean(value)).sort().at(-1);

  return <div className="field-guide">
    <section className="home-hero">
      <div className="hero-copy">
        <div className="hero-kicker"><span /> EARTH ORBIT / FIELD GUIDE</div>
        <h1 aria-label="Specula Orbis">SPECULA<br /><em>ORBIS</em></h1>
        <p>Specula Orbis is a guide to the satellites, rocket bodies, and debris tracked around Earth. Explore what is in the catalog, where objects orbit, and the reentries recorded over time.</p>
        <div className="hero-actions"><Link className="hero-button" to="/satellites">OPEN THE CATALOG <span>↗</span></Link><a className="hero-text-link" href="#orbit-basics">LEARN THE BASICS <span>↓</span></a></div>
        <div className="hero-tagline"><span>OBJECTS</span><i /><span>ORBITS</span><i /><span>REENTRY</span></div>
      </div>
      <AsciiOrbit frame={frame} />
      <div className="hero-foot"><span>EARTH ORBIT / 01</span><span>SPACE-TRACK CATALOG</span></div>
    </section>

    <section className="home-data-strip" aria-label="Current project database totals">
      <div className="data-strip-label"><span className="data-live-dot" /> IN OUR DATABASE</div>
      <div><strong>{data ? formatNumber(data.satellites.total) : "—"}</strong><span>Space-Track catalog objects</span></div>
      <div><strong>{data ? formatNumber(data.decays.total) : "—"}</strong><span>recorded decay events</span></div>
      <div className="data-sync">{lastSync ? "SYNCED " + formatDate(lastSync) : data ? "NO SYNC RECORDED" : error ? "API UNAVAILABLE" : "CONNECTING…"}</div>
      <button className="data-refresh" onClick={() => void load()} aria-label="Refresh database totals">↻</button>
    </section>

    <section className="home-data-note">
      <h2>WHERE THE DATA COMES FROM</h2>
      <p>Records are pulled from Space-Track’s SATCAT catalog and decay feed, then stored in this project’s database. The catalog includes object names, types, launch and decay dates, country codes, and available orbit details. During development, each feed can be synced manually, with a 24-hour minimum between successful syncs.</p>
      <p>These are catalog and reentry records, not a live sensor feed or a complete count of debris currently in orbit. Country codes describe catalog attribution and do not by themselves establish ownership or control.</p>
    </section>

    <section className="home-objects" id="orbit-basics">
      <div className="home-section-heading"><span>01 / OBJECTS IN ORBIT</span><h2>ONE SKY.<br /><em>MANY OBJECTS.</em></h2></div>
      <div className="object-definitions">
        <article><span className="definition-index">A</span><div><h3>PAYLOAD</h3><p>A spacecraft or instrument carrying out a mission: communication, navigation, observation, or research.</p></div></article>
        <article><span className="definition-index">B</span><div><h3>ROCKET BODY</h3><p>Launch hardware left in orbit after delivering a payload.</p></div></article>
        <article><span className="definition-index">C</span><div><h3>DEBRIS</h3><p>Non-functional human-made objects, including fragments and released material.</p></div></article>
      </div>
    </section>

    <section className="home-orbits">
      <div className="orbit-copy"><span>02 / ORBITAL NEIGHBORHOODS</span><h2>ALTITUDE<br /><em>CHANGES THE RULES.</em></h2><p>Orbit is the path an object follows around Earth. Lower orbits experience more atmospheric drag, which can gradually reduce altitude.</p><Link to="/analytics">EXPLORE DECAY TRENDS <span>→</span></Link></div>
      <div className="orbit-list">
        <div><span className="orbit-token leo">LEO</span><p><strong>LOW EARTH ORBIT</strong><small>&lt; 2,000 KM · drag matters most in lower LEO</small></p><span className="orbit-line leo-line" /></div>
        <div><span className="orbit-token meo">MEO</span><p><strong>MEDIUM EARTH ORBIT</strong><small>2,000–35,786 KM · navigation satellites</small></p><span className="orbit-line meo-line" /></div>
        <div><span className="orbit-token geo">GEO</span><p><strong>GEOSTATIONARY ORBIT</strong><small>~35,786 KM · a 24-hour equatorial orbit</small></p><span className="orbit-line geo-line" /></div>
        <p className="orbit-caveat">SIMPLIFIED ALTITUDE BANDS · ELLIPTICAL ORBITS CAN CROSS MORE THAN ONE.</p>
      </div>
    </section>

    <section className="home-decay-note"><span>03 / ORBITAL DECAY</span><p><strong>Decay is a gradual loss of orbital energy.</strong> Atmospheric drag lowers an object’s orbit until it reenters. A decay record marks an exit from orbit; it does not count everything still up there.</p><Link to="/decays">BROWSE REENTRY RECORDS <span>↗</span></Link></section>
    <div className="home-source-note">SOURCE DATA: SPACE-TRACK SATCAT + DECAY FEED <span>·</span> SYNCED TO PROJECT DATABASE</div>
  </div>;
}

function AsciiOrbit({ frame }: { frame: number }) {
  return <figure className="ascii-panel">
    <figcaption><span>OBJECTS IN ORBIT</span><span>LIVE FRAME {String(frame).padStart(2, "0")}</span></figcaption>
    <pre className="ascii-art" role="img" aria-label="Animated ASCII Earth at the center of orbital paths with blue and red satellites">{renderAsciiFrame(frame)}</pre>
    <div className="ascii-readout"><span>ORBITAL TRACKS</span><span>ILLUSTRATIVE VIEW</span></div>
  </figure>;
}

type ArtCell = { char: string; tone: string };

function renderAsciiFrame(frame: number) {
  const width = 57;
  const height = 19;
  const cx = 28;
  const cy = 9;
  const grid: ArtCell[][] = Array.from({ length: height }, () => Array.from({ length: width }, () => ({ char: " ", tone: "" })));
  const put = (x: number, y: number, char: string, tone = "orbit") => {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px >= 0 && px < width && py >= 0 && py < height) grid[py][px] = { char, tone };
  };

  // Two orbital paths with moving satellite markers and sparse blinking signals.
  for (let step = 0; step < 360; step++) {
    const angle = step * Math.PI / 180;
    if (step % 7 === 0) put(cx + 25 * Math.cos(angle), cy + 7 * Math.sin(angle), "·", "orbit");
    if (step % 9 === 0) put(cx + 18 * Math.cos(angle + 0.15), cy + 5 * Math.sin(angle + 0.15), "·", "orbit-faint");
  }

  blinkPoints.forEach(([x, y, glyph], index) => {
    const bright = (frame + index * 5) % 10 < 5;
    put(x, y, bright ? glyph : "·", index % 2 === 0 ? "blink-blue" : "blink-red");
  });

  // Rotate longitude across a shaded ASCII globe, keeping its silhouette round.
  const spin = Math.floor((frame / 48) * 19);
  const ellipse = (x: number, y: number, centerX: number, centerY: number, radiusX: number, radiusY: number) =>
    ((x - centerX) / radiusX) ** 2 + ((y - centerY) / radiusY) ** 2 <= 1;
  for (let y = -5; y <= 5; y++) {
    for (let x = -9; x <= 9; x++) {
      const surface = (x * x) / 81 + (y * y) / 25;
      if (surface > 1) continue;
      const longitude = ((x - spin + 19) % 19 + 19) % 19 - 9;
      const northAmerica = ellipse(longitude, y, -5, -2, 2.4, 1.5);
      const centralAmerica = ellipse(longitude, y, -3.2, 0, 1.1, 1.2);
      const southAmerica = ellipse(longitude, y, -2.4, 2.4, 1.35, 2.1);
      const europeAsia = ellipse(longitude, y, 2.2, -1.7, 4.1, 1.55);
      const africa = ellipse(longitude, y, 1.1, 1.25, 1.65, 2.15);
      const india = ellipse(longitude, y, 5.2, .45, 1.15, 1.05);
      const australia = ellipse(longitude, y, 5.4, 3.2, 1.45, .9);
      const land = northAmerica || centralAmerica || southAmerica || europeAsia || africa || india || australia;
      const rim = surface > .78;
      const meridian = Math.abs(longitude) % 5 === 0;
      const char = rim ? "." : land ? (Math.abs(x + y) % 2 ? "#" : "▓") : meridian ? ":" : (Math.abs(x + y) % 3 ? "~" : "·");
      const tone = rim ? "earth-limb" : land ? (x > 3 ? "earth-night-land" : "earth-land") : (x > 3 ? "earth-night" : "earth-water");
      put(cx + x, cy + y, char, tone);
    }
  }

  const outerAngle = (frame / 48) * Math.PI * 2;
  const innerAngle = -(frame / 48) * Math.PI * 2 + Math.PI / 2.5;
  const thirdAngle = (frame / 48) * Math.PI * 2 + Math.PI;
  put(cx + 25 * Math.cos(outerAngle), cy + 7 * Math.sin(outerAngle), "◆", "satellite-blue");
  put(cx + 18 * Math.cos(innerAngle), cy + 5 * Math.sin(innerAngle), "●", "satellite-red");
  put(cx + 25 * Math.cos(thirdAngle), cy + 7 * Math.sin(thirdAngle), "▲", "satellite-blue");

  return grid.map((row, y) => <span className="ascii-row" key={y}>{row.map((cell, x) => <span className={`ascii-cell ${cell.tone}`} key={x}>{cell.char}</span>)}</span>);
}
