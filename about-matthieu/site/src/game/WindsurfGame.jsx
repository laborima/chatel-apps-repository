import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import * as THREE from 'three';
import Sea from './sea/Sea';
import Windsurfer, { MODEL_URL } from './Windsurfer';
import Course from './Course';
import Spray from './Spray';
import Lights from './Lights';
import { createAudio } from './audio';
import { MODES, COURSE, CHALLENGES, newSession, updateSession, loadSave, storeSave, toward, fmtTime } from './session';
import { createDemo } from './demo';
import Sharks from './Sharks';
import { createSharks, updateSharks } from './sharks';
import { MainMenu, EndScreen } from './Menus';
import { createTaps } from './taps';
import { tr, useLang, getLang } from '../i18n';
export const num = (n) => n.toLocaleString(getLang() === 'en' ? 'en-GB' : 'fr-FR');

export const MODEL_URLS = { windsurf: MODEL_URL, wing: `${import.meta.env.BASE_URL}models/wingfoil.glb` };
import { initialState, step, KNOT, SEA_STATES, MANOEUVRES, TAPS, CRAFTS, canDo, craftOf, seaParams, TRICKS } from './physics';

const deg = (r) => Math.round(((r * 180 / Math.PI) % 360 + 360) % 360);
const FREESTYLE = [['heli', 'Hélitack', 'H'], ['airjibe', 'Air jibe', 'J'], ['vulcan', 'Vulcan', 'U'], ['spock', 'Spock', 'K'], ['flaka', 'Flaka', 'L']];
const release = (input, k) => { input.current[k] = false; };
const EDGE = ['start', 'jump', 'tack', 'jibe', 'duck', 'carve', ...FREESTYLE.map((f) => f[0])];   // one-shot inputs, cleared after each step
// buttons that also count while held: the jump button pumps in rhythm, the jibe button holds a table-top in the air
const HOLDS = { jump: 'jumpHeld', jibe: 'jibeHeld' };
const TAPPED = ['tack', 'jibe', 'carve'];      // counted by taps.js on the water (1, 2 or 3 taps)

// PlayStation (or any "standard" mapping) controller: button index -> input
const PAD_BUTTONS = { 0: 'jump', 1: 'jibe', 2: 'tack', 3: 'carve', 4: 'oneFoot', 5: 'oneHand', 9: 'start', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
const PAD_HELD = ['up', 'down', 'left', 'right', 'oneFoot', 'oneHand', 'jumpHeld', 'jibeHeld'];
/** Reads the first connected gamepad: held keys, edges for the one-shot actions (through press), rumble on landings and falls. */
const usePad = () => {
    const prev = useRef({}); const held = useRef({}); const seen = useRef(0);
    const poll = (input, s, press) => {
        const gp = [...(navigator.getGamepads?.() || [])].find((g) => g && g.connected);
        if (!gp) { held.current = {}; return null; }
        const now = performance.now(); const h = {};
        Object.entries(PAD_BUTTONS).forEach(([i, k]) => {
            const down = !!gp.buttons[i]?.pressed;
            if (PAD_HELD.includes(k)) h[k] = down;
            else if (down && !prev.current[i]) press(k);                          // edge: one press = one action (or one tap)
            if (HOLDS[k]) h[HOLDS[k]] = down;
            prev.current[i] = down;
        });
        const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
        h.left = h.left || ax < -0.35; h.right = h.right || ax > 0.35;
        h.up = h.up || ay < -0.55; h.down = h.down || ay > 0.55;
        held.current = h;
        // rumble: light on a landed trick, strong on a fall
        if (s.events.length && s.events[s.events.length - 1].id !== seen.current) {
            const e = s.events[s.events.length - 1]; seen.current = e.id;
            gp.vibrationActuator?.playEffect?.('dual-rumble', { duration: e.bad ? 380 : 120, strongMagnitude: e.bad ? 1 : 0.35, weakMagnitude: e.bad ? 0.8 : 0.5 }).catch?.(() => {});
        }
        return h;
    };
    return poll;
};

/** Simulation tick + chase camera on the windward side (it swings across on a tack), following jumps.
 *  view: ref { yaw, pitch, dist } set by the fingers / mouse (orbit around the rider, zoom). */
const Rig = ({ state, input, view, onTick, game }) => {
    const { camera } = useThree(); const pad = usePad(); const lastMode = useRef('sail'); const heard = useRef(new Set());
    const side = useRef(-1); const look = useRef(new THREE.Vector3()); const acc = useRef(0); const target = useRef(new THREE.Vector3());
    useFrame((_, delta) => {
        // real time down to 10 fps: the physics runs in steps of at most 1/30 s (one-shot inputs go with the first step)
        const dt = Math.min(delta, 0.1); const s = state.current;
        const g = game.current; const playing = g.phase === 'play';
        const now = performance.now(), p = pad(input, s, g.press) || {};
        g.taps.tick(input.current, now);
        const inp = { ...input.current }; PAD_HELD.forEach((k) => { inp[k] = inp[k] || !!p[k]; });
        if (input.current.start) g.onStartKey();
        // in the menu and on the result screen the board just sails on (no input)
        const demo = playing && g.demo;
        for (let left = dt, first = true; left > 1e-6; first = false) {
            const h = Math.min(left, 1 / 30); left -= h;
            const once = first ? inp : Object.fromEntries(Object.entries(inp).filter(([k]) => !EDGE.includes(k)));
            step(s, demo ? g.demo.next(s, h) : playing ? once : {}, h);
        }
        if (demo && !view.current.active) view.current.yaw += (0.45 * Math.sin(s.time * 0.12) - view.current.yaw) * Math.min(1, dt * 0.5);
        EDGE.forEach((k) => { input.current[k] = false; });
        // sound: wind and water every frame, effects on take-off, landing, fall, tricks, marks, challenges
        g.audio.update(s);
        if (s.mode !== lastMode.current) g.audio.sfx(s.mode === 'air' ? 'jump' : s.mode === 'crash' ? 'crash' : 'land');
        lastMode.current = s.mode;
        if (playing) {
            const sess = g.session;
            if (g.sharksActive) updateSharks(g.sharks, s, dt);
            updateSession(sess, s, g.demo ? g.demoSave : g.save, dt, g.craft);
            if (g.demo?.done) { g.demo.doneT = (g.demo.doneT ?? 0) + dt; if (g.demo.doneT > 3) g.onDemoEnd(); }
            for (const p of sess.popups) {
                if (heard.current.has(p.id)) continue;
                heard.current.add(p.id);
                g.audio.sfx(p.challenge ? 'challenge' : p.mark ? 'mark' : p.bad ? null : p.mult >= 2 ? 'combo' : 'trick');
            }
            if (heard.current.size > 200) heard.current = new Set(sess.popups.map((p) => p.id));
            if (sess.over) g.onEnd();
        }
        const sd = s.man ? s.man.side : (s.twa ?? -1) > 0 ? 1 : -1;
        side.current += (sd - side.current) * Math.min(1, dt * 1.2);
        const back = 7.5 + s.speed * 0.25;
        look.current.set(0, 1.3 + s.z * 0.8, -0.8);
        // chase position, then orbit it around the look point by the user's yaw / pitch / zoom
        const ox = 4.5 * side.current, oy = 1.3 + s.speed * 0.05 - s.z * 0.1, oz = back + 0.8;
        const r = Math.hypot(ox, oy, oz) * view.current.dist;
        const az = Math.atan2(ox, oz) + view.current.yaw;
        const el = Math.min(1.45, Math.max(0.02, Math.asin(oy / Math.hypot(ox, oy, oz)) + view.current.pitch));
        target.current.set(look.current.x + r * Math.cos(el) * Math.sin(az), look.current.y + r * Math.sin(el), look.current.z + r * Math.cos(el) * Math.cos(az));
        // never inside a wave: stay above the crests, whatever the orbit
        const w = seaParams(s); target.current.y = Math.max(target.current.y, w.swellAmp + w.amp * 0.5 + 1.0);
        camera.position.lerp(target.current, Math.min(1, dt * (view.current.active ? 12 : 2)));
        camera.lookAt(look.current);
        if (TEST && window.__cam) { const c = window.__cam; camera.position.set(...c.pos); camera.lookAt(...c.look); if (camera.fov !== c.fov) { camera.fov = c.fov; camera.updateProjectionMatrix(); } }   // headless close-ups
        acc.current += dt;
        if (acc.current > 0.1) {
            acc.current = 0; const sess = game.current.session;
            const dm = game.current.demo;
            onTick({
                s: { ...s, events: [...s.events] }, tap: g.taps.status(), sess: sess ? { ...sess, popups: [...sess.popups], splits: [...sess.splits] } : null,
                demo: dm ? { i: Math.min(dm.i, dm.steps.length - 1), n: dm.steps.length, step: dm.current(), done: dm.done } : null,
            });
        }
    });
    return null;
};

// ?test: the frame loop stops and window.__ride drives the game frame by frame at an exact 60 fps (headless checks)
const TEST = typeof location !== 'undefined' && new URLSearchParams(location.search).has('test');
const TestHook = ({ state, input, game }) => {
    const { advance, scene } = useThree(); const t = useRef(0);
    useEffect(() => {
        window.__ride = {
            frames: (n = 1) => { for (let i = 0; i < n; i++) { t.current += 1 / 60; advance(t.current); } },
            state: () => state.current, input: () => input.current, game: () => game.current, scene: () => scene,
        };
        return () => { delete window.__ride; };
    }, [advance, scene, state, input, game]);
    return null;
};

const Settings = ({ wind, sea, craft, onChange, onCraft, ready }) => (
    <details className="settings">
        <summary>{tr('Mer et vent', 'Sea and wind')}</summary>
        <div className="seas" role="radiogroup" aria-label="Sport">
            {Object.entries(CRAFTS).map(([k, v]) => (
                <button key={k} role="radio" aria-checked={craft === k} className={craft === k ? 'on' : ''} disabled={!ready[k]} onClick={() => onCraft(k)}>
                    {v.label}{ready[k] ? '' : ' (chargement…)'}
                </button>
            ))}
        </div>
        <label htmlFor="wind">{tr('Vent : ', 'Wind: ')}<b>{wind} {tr('nœuds', 'knots')}</b></label>
        <input id="wind" type="range" min="8" max="35" step="1" value={wind} onChange={(e) => onChange({ wind: Number(e.target.value), sea })} />
        <div className="seas" role="radiogroup" aria-label="État de la mer">
            {Object.entries(SEA_STATES).map(([k, v]) => (
                <button key={k} role="radio" aria-checked={sea === k} className={sea === k ? 'on' : ''} onClick={() => onChange({ wind, sea: k })}>{v.label}</button>
            ))}
        </div>
    </details>
);

// Names of the figures, and what each button does in the air
const NAMES = TRICKS;
const BTN = { get jump() { return tr('Saut', 'Jump'); }, get tack() { return tr('Virer', 'Tack'); }, get jibe() { return tr('Empanner', 'Jibe'); }, carve: '360' };
const KEY = { jump: 'Espace', tack: 'V', jibe: 'E', carve: 'C' };
const AIR_BTN = { jump: 'Forward', tack: 'Back', jibe: 'Table', get carve() { return tr('Lâcher', 'Let go'); } };
const PUMP = () => tr('Pomper', 'Pump');
const AIR = () => [['jump', 'Forward loop', tr('chaque tape = un tour de plus', 'each tap = one more turn')],
    ['tack', 'Back loop', tr('avec Empanner tenu : push loop', 'holding Jibe: push loop')],
    ['jibe', 'Table-top', tr('garder appuyé', 'hold it')], ['carve', tr('Lâcher', 'Let go'), tr('1 tape : un pied · 2 tapes : pied + main', '1 tap: a foot · 2 taps: foot and hand')]];
const Keys = ({ k }) => k.map((x, i) => <React.Fragment key={x}>{i ? ' ' : ''}<kbd>{x}</kbd></React.Fragment>);
const times = (n) => (n > 1 ? ` ×${n}` : '');

/** Legend of every figure and the buttons that make it. */
const Legend = ({ s }) => (
    <details className="legend">
        <summary>{tr('Figures', 'Moves')}</summary>
        <h4>{tr('Sur l\'eau', 'On the water')}</h4>
        <ul>
            <li><Keys k={[BTN.jump]} /> {tr('sans planer : pomper (tape en rythme ou garde appuyé)', 'below planing: pump (tap in rhythm or hold)')}{craftOf(s).pumpToFly ? tr(' — 3 coups pour décoller', ' — 3 strokes to take off') : ''}</li>
            <li><Keys k={[BTN.jump]} /> {tr('au planing : saut', 'planing: jump')} · <Keys k={[`${BTN.jump} ×2`]} /> forward loop</li>
            {Object.entries(TAPS).flatMap(([b, kinds]) => kinds.map((kind, i) => (canDo(s, kind) ? (
                <li key={kind}><Keys k={[`${BTN[b]}${times(i + 1)}`]} /> {NAMES[kind]}{MANOEUVRES[kind]?.planing ? <i> · {tr('au planing', 'planing')}</i> : null}</li>) : null)))}
        </ul>
        <h4>{tr('En l\'air (les boutons changent de nom)', 'In the air (the buttons change names)')}</h4>
        <ul>{AIR().map(([b, t, d]) => <li key={b}><Keys k={[BTN[b]]} /> {t} <i>· {d}</i></li>)}</ul>
        <p>{tr('Clavier', 'Keyboard')} : {Object.entries(KEY).map(([b, k]) => `${k} = ${BTN[b]}`).join(' · ')} · {tr('← → diriger (en l\'air : table-top) · ↑ ↓ tenus en l\'air : loops à la chaîne · F / G lâcher pied / main.', '← → steer (in the air: table-top) · ↑ ↓ held in the air: loops in a row · F / G let go a foot / a hand.')}</p>
        <p>{tr('Manette PlayStation', 'PlayStation controller')} : ✕ {BTN.jump}, □ {BTN.tack}, ○ {BTN.jibe}, △ {BTN.carve} {tr('(mêmes tapes multiples), stick gauche pour diriger, L1 pied, R1 main.', '(same multiple taps), left stick to steer, L1 foot, R1 hand.')}</p>
    </details>
);

/** What to do now: pumping, a ramp, a shark, the figure being counted. */
const hintFor = (s, tap) => {
    if (tap) return [[`${BTN[tap.k]}${times(tap.n)}`, `${NAMES[tap.kind]}${TAPS[tap.k].length > tap.n && canDo(s, TAPS[tap.k][tap.n]) ? ` · ${tr('encore une tape', 'one more tap')} : ${NAMES[TAPS[tap.k][tap.n]]}` : ''}`]];
    if (s.mode === 'sail' && s.sharkAhead != null) return [['!', tr(`Requin de Tintin droit devant, ${Math.round(s.sharkAhead)} m : évite-le ou saute par-dessus`, `Tintin shark dead ahead, ${Math.round(s.sharkAhead)} m: dodge it or jump over it`)]];
    if (s.mode !== 'sail' || s.man) return null;
    if (!s.planing) return [[PUMP(), craftOf(s).pumpToFly ? tr('pompe pour décoller : tape en rythme ou garde appuyé', 'pump to take off: tap in rhythm or hold') : tr('pompe pour partir au planing', 'pump to get planing')]];
    if (s.ramp) return [[BTN.jump, tr('décoller haut sur la vague !', 'take off high on the wave!')]];
    // the first minute: one tip at a time, so the multi-tap figures are found without opening the legend
    if (s.time < 45) {
        const tips = TIPS().filter((t) => !t.k || canDo(s, t.k));
        const t = tips[Math.floor(s.time / 6) % tips.length]; return [[t.b, t.t]];
    }
    return null;
};
const TIPS = () => [
    { b: '⟲ ⟳', t: tr('diriger · au vent arrière ou bout au vent, ça empanne ou ça vire tout seul', 'steer · dead downwind or head to wind, it jibes or tacks by itself') },
    { b: `${BTN.jump} ×2`, t: tr('forward loop (chaque tape en l\'air ajoute un tour)', 'forward loop (each tap in the air adds a turn)') },
    { b: `${BTN.tack} ×2`, t: TRICKS.heli, k: 'heli' },
    { b: `${BTN.jibe} ×2`, t: `${TRICKS.duck} · ×3 : ${TRICKS.airjibe}`, k: 'duck' },
    { b: '360 ×2', t: `${TRICKS.vulcan} · ×3 : ${TRICKS.spock}`, k: 'vulcan' },
    { b: AIR_BTN.carve, t: tr('en l\'air : un pied, ×2 pied + main', 'in the air: a foot, ×2 foot and hand') },
];

/** Top-centre bar: clock, score and combo (freestyle), clock and next mark (slalom). */
const SessionBar = ({ s, sess }) => {
    if (!sess || sess.mode === 'ride') return null;
    if (sess.mode === 'freestyle') {
        const comboLeft = Math.max(0, 1 - (s.time - sess.lastTrick) / 4.5);
        return (
            <div className="sbar" aria-live="off">
                <span className={`clock ${sess.left < 10 ? 'hurry' : ''}`}>{Math.ceil(sess.left)}<small>s</small></span>
                <span className="sscore">{num(sess.score)}<small> pts</small></span>
                {sess.combo > 1 && comboLeft > 0 ? <span className="combo">Combo ×{sess.mult}<i style={{ width: `${comboLeft * 100}%` }} /></span> : null}
            </div>
        );
    }
    const m = COURSE[Math.min(sess.mark, COURSE.length - 1)]; const tw = toward(s, m);
    const rel = (tw.bearing - s.heading) * 180 / Math.PI;
    const label = m.kind === 'start' ? tr('Départ', 'Start') : m.kind === 'finish' ? tr('Arrivée', 'Finish') : `${tr('Bouée', 'Mark')} ${sess.mark} / ${COURSE.length - 2}`;
    return (
        <div className="sbar" aria-live="off">
            <span className="clock">{sess.started ? fmtTime(sess.time) : '0:00.0'}</span>
            <span className="next">
                <svg viewBox="-12 -12 24 24" width="30" height="30" aria-hidden="true"><path d="M0 -10 L7 6 L0 2 L-7 6 Z" transform={`rotate(${rel})`} /></svg>
                {label} · {Math.round(tw.dist)} m
            </span>
        </div>
    );
};

/** Demo: which figure, how to do it, and a way out. */
const DemoBanner = ({ demo, onStop }) => (
    <div className="demo-banner" role="status">
        <span className="demo-tag">{tr('Démo', 'Demo')} · {demo.done ? tr('terminée', 'done') : `${demo.i + 1} / ${demo.n}`}</span>
        {demo.done ? <b>{tr('Tout y est passé !', 'That\'s all of them!')}</b> : <><b>{tr(...demo.step.name)}</b><span className="demo-keys">{tr(...demo.step.keys)}</span></>}
        <button className="hud-btn" onClick={onStop}>{tr('Arrêter', 'Stop')}</button>
    </div>
);

/** Phone-sized screens (portrait or landscape): a compact HUD. */
const COMPACT = '(max-width: 700px), (max-height: 500px)';
const useCompact = () => {
    const mq = () => typeof window !== 'undefined' && !!window.matchMedia?.(COMPACT).matches;
    const [c, setC] = useState(mq);
    useEffect(() => {
        const m = window.matchMedia?.(COMPACT); if (!m) return undefined;
        const on = () => setC(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on);
    }, []);
    return c;
};

const WindDial = ({ s, size }) => (
    <svg viewBox="-30 -30 60 60" width={size} height={size} aria-hidden="true">
        <circle r="27" className="wind-ring" />
        <g transform={`rotate(${(s.twd - s.heading) * 180 / Math.PI})`}><path d="M0 -24 L6 -10 L0 -14 L-6 -10 Z" className="wind-arrow" /><line x1="0" y1="-14" x2="0" y2="10" className="wind-shaft" /></g>
        <rect x="-3" y="-12" width="6" height="24" rx="3" className="wind-board" />
    </svg>
);

const Hud = ({ s, sess, demo, onStopDemo, onExit, onReset, onMenu, input, press, tap, wind, sea, craft, ready, onSettings, onCraft, compact }) => {
    const knots = (s.speed / KNOT).toFixed(1);
    const up = (k) => { if (EDGE.includes(k)) { if (HOLDS[k]) release(input, HOLDS[k]); } else release(input, k); };
    const hold = (k) => ({
        onPointerDown: (e) => { e.preventDefault(); if (EDGE.includes(k)) press(k); else input.current[k] = true; if (HOLDS[k]) input.current[HOLDS[k]] = true; },
        onPointerUp: () => up(k),
        onPointerLeave: () => up(k),
        onPointerCancel: () => up(k),
    });
    // the four action buttons: what they do now (on the water, pumping, in the air), and their multi-tap figures
    const air = s.mode === 'air';
    const label = (b) => (air ? AIR_BTN[b] : b === 'jump' && !s.planing ? PUMP() : BTN[b]);
    const sub = (b) => {
        if (air) return b === 'carve' ? (s.oneHand ? tr('pied + main', 'foot + hand') : s.oneFoot ? tr('un pied', 'a foot') : '') : '';
        if (b === 'jump') return s.planing ? '×2 forward' : craftOf(s).pumpToFly ? tr('en rythme', 'in rhythm') : '';
        return (TAPS[b] || []).slice(1).map((kind, i) => (canDo(s, kind) ? `×${i + 2} ${NAMES[kind]}` : null)).filter(Boolean).join(' · ');
    };
    const recent = sess ? sess.popups : s.events.filter((e) => s.time - e.t < 3);
    const status = s.mode === 'air' ? tr('En l\'air', 'Airborne') : s.mode === 'crash' ? 'Water-start…' : s.man ? MANOEUVRES[s.man.kind].label : s.planing ? (s.craft === 'wing' ? tr('En vol', 'Flying') : 'Planing') : tr('Archimède', 'Displacement');
    const KN = tr('nœuds', 'knots');
    return (
        <div className={`hud ${compact ? 'compact' : ''}`}>
            {compact ? (
                <div className="hud-top">
                    <div className="hud-left">
                        {onExit ? <button className="hud-btn icon" onClick={onExit} aria-label={tr('Retour à la fiche', 'Back to the page')}>←</button> : null}
                        <button className="hud-btn icon" onClick={onMenu} aria-label="Menu">☰</button>
                    </div>
                    <div className="hud-stats">
                        <div className="stat big"><span className="v">{knots}</span><span className="u">{KN}</span></div>
                        {s.mode === 'air' ? <div className="stat"><span className="v">{(Math.abs(s.airPitch) / (2 * Math.PI)).toFixed(1)}</span><span className="u">{tr('tours', 'turns')}</span></div>
                            : sess?.mode !== 'freestyle' ? <div className="stat score"><span className="v">{s.score}</span><span className="u">points</span></div> : null}
                    </div>
                    <div className="hud-right">
                        <div className="wind" title={tr('Direction du vent par rapport à la planche', 'Wind direction relative to the board')}>
                            <WindDial s={s} size={40} />
                            <span className={`badge ${s.planing || s.mode === 'air' ? 'on' : ''}`}>{status}</span>
                        </div>
                        <Legend s={s} />
                    </div>
                </div>
            ) : (
            <div className="hud-top">
                <div className="hud-left">
                    {onExit ? <button className="hud-btn" onClick={onExit} aria-label={tr('Retour à la fiche', 'Back to the page')}>← {tr('Retour', 'Back')}</button> : null}
                    <button className="hud-btn ghosty" onClick={onMenu}>Menu</button>
                    <button className="hud-btn ghosty" onClick={onReset}>{tr('Recommencer', 'Restart')}</button>
                </div>
                <div className="hud-stats">
                    <div className="stat big"><span className="v">{knots}</span><span className="u">{KN}</span></div>
                    <div className="stat"><span className="v">{deg(s.heading)}°</span><span className="u">{tr('cap', 'heading')}</span></div>
                    <div className="stat"><span className="v">{Math.abs(Math.round((s.twa ?? 0) * 180 / Math.PI))}°</span><span className="u">{tr('angle au vent', 'wind angle')}</span></div>
                    <div className="stat"><span className="v">{(s.tws / KNOT).toFixed(0)}</span><span className="u">{tr('vent', 'wind')}</span></div>
                    <div className="stat"><span className="v">{(s.topSpeed / KNOT).toFixed(1)}</span><span className="u">{tr('vitesse max', 'top speed')}</span></div>
                    {s.mode === 'air' ? <div className="stat"><span className="v">{(Math.abs(s.airPitch) / (2 * Math.PI)).toFixed(1)}</span><span className="u">{tr('tours', 'turns')}</span></div> : null}
                    <div className="stat score"><span className="v">{s.score}</span><span className="u">points</span></div>
                </div>
                <div className="hud-right">
                    <div className="wind" title={tr('Direction du vent par rapport à la planche', 'Wind direction relative to the board')}>
                        <WindDial s={s} size={60} />
                        <span className={`badge ${s.planing || s.mode === 'air' ? 'on' : ''}`}>{status}</span>
                        {s.ramp && s.mode === 'sail' && !s.man ? <span className="badge ramp">{tr('Rampe !', 'Ramp!')}</span> : null}
                    </div>
                    <Settings wind={wind} sea={sea} craft={craft} ready={ready} onChange={onSettings} onCraft={onCraft} />
                    <Legend s={s} />
                </div>
            </div>
            )}
            {demo ? <DemoBanner demo={demo} onStop={onStopDemo} /> : <SessionBar s={s} sess={sess} />}
            <div className="tricks" aria-live="polite">
                {recent.map((e) => (
                    <div key={e.id} className={`trick ${e.bad ? 'bad' : ''} ${e.challenge ? 'challenge' : ''} ${e.mark ? 'mark' : ''}`}>
                        {e.text}{e.pts ? <b> +{num(e.pts)}</b> : null}{e.mult > 1 ? <em> ×{e.mult}</em> : null}
                    </div>
                ))}
            </div>
            <div className="hud-bottom">
                {!air && s.mode === 'sail' && !s.planing && craftOf(s).pumpToFly ? <div className="pump-gauge" aria-label="Pumping"><i style={{ width: `${Math.min(100, (s.pumpLift || 0) * 100)}%` }} /></div> : null}
                {(() => { const h = hintFor(s, tap); return h ? <div className={`hint ${h[0][0] === '!' ? 'warn' : ''}`} aria-live="polite">{h.map(([k, t]) => <span key={k}><kbd>{k}</kbd> {t}</span>)}</div> : null; })()}
                {compact && s.ramp && s.mode === 'sail' && !s.man ? <span className="badge ramp">{tr('Rampe !', 'Ramp!')}</span> : null}
                {compact ? null : <p className="help">{tr(<><b>1 doigt</b> tourner la vue · <b>2 doigts</b> zoomer · ⟲ ⟳ diriger · tape 1, 2 ou 3 fois un bouton · <b>Figures</b> en haut à droite</>,
                    <><b>1 finger</b> turns the view · <b>2 fingers</b> zoom · ⟲ ⟳ steer · tap a button 1, 2 or 3 times · <b>Moves</b> top right</>)}</p>}
                <div className="controls">
                    <div className="stick" role="group" aria-label={tr('Diriger', 'Steer')}>
                        <button className="pad" {...hold('left')} aria-label={tr('Gauche', 'Left')}>⟲</button>
                        <button className="pad" {...hold('right')} aria-label={tr('Droite', 'Right')}>⟳</button>
                    </div>
                    <div className={`actions ${air ? 'in-air' : ''}`} role="group" aria-label="Actions">
                        {['jump', 'tack', 'jibe', 'carve'].map((b) => (
                            <button key={b} className={`hud-btn act ${b === 'jump' ? 'jump' : ''} ${tap?.k === b ? 'counting' : ''} ${air && b === 'carve' && (s.oneFoot || s.oneHand) ? 'on' : ''}`} {...hold(b)}>
                                <span className="act-name">{tap?.k === b ? `${NAMES[tap.kind]}` : label(b)}</span>
                                {sub(b) ? <small className="act-sub">{sub(b)}</small> : null}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
};

/** Fingers / mouse on the 3D view: one pointer drags the orbit, two pinch the zoom, wheel zooms, double tap resets. */
const useCamGestures = (view) => {
    const ptrs = useRef(new Map()); const pinch = useRef(0); const lastTap = useRef(0);
    const onUi = (e) => e.target.closest?.('button, details, a, input, .hud-stats, .wind');
    const clampDist = (d) => Math.min(3.5, Math.max(0.3, d));
    const dist2 = () => { const [a, b] = [...ptrs.current.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    return {
        onPointerDown: (e) => {
            if (onUi(e)) return;
            ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); view.current.active = true;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            if (ptrs.current.size === 2) pinch.current = dist2();
            const now = performance.now();
            if (ptrs.current.size === 1 && now - lastTap.current < 300) Object.assign(view.current, { yaw: 0, pitch: 0, dist: 1 });
            lastTap.current = now;
        },
        onPointerMove: (e) => {
            const p = ptrs.current.get(e.pointerId); if (!p) return;
            const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
            if (ptrs.current.size === 1) {
                view.current.yaw -= dx * 0.008;
                view.current.pitch = Math.min(1.3, Math.max(-0.5, view.current.pitch + dy * 0.006));
            } else if (ptrs.current.size === 2) {
                const d = dist2(); if (pinch.current > 0) view.current.dist = clampDist(view.current.dist * pinch.current / d); pinch.current = d;
            }
        },
        onPointerUp: (e) => { ptrs.current.delete(e.pointerId); pinch.current = ptrs.current.size === 2 ? dist2() : 0; view.current.active = ptrs.current.size > 0; },
        onPointerCancel: (e) => { ptrs.current.delete(e.pointerId); view.current.active = ptrs.current.size > 0; },
        onWheel: (e) => { if (!onUi(e)) view.current.dist = clampDist(view.current.dist * Math.exp(e.deltaY * 0.001)); },
    };
};

const KEYS = { ArrowLeft: 'left', KeyA: 'left', KeyQ: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', KeyZ: 'up',
               ArrowDown: 'down', KeyS: 'down', Space: 'jump', KeyV: 'tack', KeyE: 'jibe', KeyX: 'duck', KeyC: 'carve', KeyF: 'oneFoot', KeyG: 'oneHand',
               KeyH: 'heli', KeyJ: 'airjibe', KeyU: 'vulcan', KeyK: 'spock', KeyL: 'flaka' };

/** modelUrls: { windsurf, wing } (the artifact passes blob URLs); modelUrl: the windsurf one alone (older callers). */
const WindsurfGame = ({ onExit, modelUrl, modelUrls }) => {
    const urls = { ...MODEL_URLS, ...(modelUrl ? { windsurf: modelUrl } : {}), ...(modelUrls || {}) };
    const [wind, setWind] = useState(18); const [sea, setSea] = useState('clapot'); const [craft, setCraft] = useState('windsurf');
    const [phase, setPhase] = useState('menu'); const [mode, setMode] = useState('freestyle'); const [muted, setMuted] = useState(false);
    const state = useRef(initialState({ windKn: 18, sea: 'clapot' })); const input = useRef({});
    const [snap, setSnap] = useState({ s: state.current, sess: null });
    const view = useRef({ yaw: 0, pitch: 0, dist: 1, active: false });
    const gestures = useCamGestures(view); const compact = useCompact(); useLang();
    // everything the frame loop needs, without re-rendering the canvas
    const game = useRef(null);
    if (!game.current) game.current = { phase: 'menu', session: null, save: loadSave(), audio: createAudio(), craft: 'windsurf', sharksOn: true, sharksActive: false, sharks: null, taps: createTaps() };
    const g = game.current;
    /** One press of an action (key, touch button or pad): taps on Virer / Empanner / 360 are counted, the rest goes through. */
    g.press = (k) => {
        if (TAPPED.includes(k)) g.taps.press(k, state.current, input.current, performance.now());
        else input.current[k] = true;
    };

    const start = (m = mode, c = craft) => {
        g.audio.start(); g.demo = null;
        g.sharks = createSharks(); g.sharksActive = g.sharksOn && (m === 'freestyle' || m === 'ride');
        state.current = initialState({ windKn: wind, sea, craft: c });
        g.session = newSession(m); g.craft = c; g.phase = 'play'; setPhase('play');
        input.current = {}; g.taps.reset(); view.current.yaw = 0; view.current.pitch = 0;
    };
    const toMenu = () => { g.phase = 'menu'; g.session = null; g.demo = null; g.sharksActive = false; setPhase('menu'); };
    const [sharksOn, setSharksOn] = useState(true);
    const onSharks = () => { g.sharksOn = !g.sharksOn; setSharksOn(g.sharksOn); };
    const startDemo = () => {
        g.audio.start();
        state.current = initialState({ windKn: 22, sea: 'vagues', craft });     // waves for the ramps
        g.session = newSession('ride'); g.craft = craft; g.demo = createDemo(state.current);
        g.demoSave = { done: Object.fromEntries(CHALLENGES.map((c) => [c.id, 1])), best: {} };   // the demo earns nothing
        g.phase = 'play'; setPhase('play'); input.current = {};
    };
    g.onDemoEnd = () => toMenu();
    g.onEnd = () => {
        if (g.phase !== 'play') return;
        g.phase = 'end'; storeSave(g.save); g.audio.sfx('end'); setPhase('end');
        setSnap({ s: { ...state.current }, sess: { ...g.session } });
    };
    g.onStartKey = () => { if (g.phase === 'play') toMenu(); else start(); };
    const onCraft = (c) => { setCraft(c); g.craft = c; state.current = initialState({ windKn: wind, sea, craft: c }); if (g.phase === 'play') g.session = newSession(mode); };
    const onSettings = ({ wind: w, sea: se }) => {
        setWind(w); setSea(se); state.current.baseTws = w * KNOT; state.current.sea = se;
    };
    const onMute = () => { const m = !muted; setMuted(m); g.audio.setMuted(m); };
    useEffect(() => {
        const down = (e) => {
            if (g.phase !== 'play') {
                if (e.code === 'Enter' && !e.target.closest?.('button, input, summary')) { e.preventDefault(); start(); }
                else if (e.code === 'Escape' && g.phase === 'end') toMenu();
                else if (e.code === 'Escape' && onExit) onExit();
                return;
            }
            const k = KEYS[e.code]; if (!k) { if (e.code === 'Escape') toMenu(); return; }
            e.preventDefault();
            if (e.repeat && EDGE.includes(k)) return;
            if (EDGE.includes(k)) g.press(k); else input.current[k] = true;
            if (HOLDS[k]) input.current[HOLDS[k]] = true;
        };
        const up = (e) => {
            const k = KEYS[e.code]; if (!k) return;
            if (HOLDS[k]) release(input, HOLDS[k]);
            if (!EDGE.includes(k)) release(input, k);
        };
        window.addEventListener('keydown', down); window.addEventListener('keyup', up);
        return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
    });
    // the sound stops with the game, and pauses while the tab is hidden
    useEffect(() => {
        const vis = () => (document.hidden ? g.audio.pause() : g.audio.resume());
        document.addEventListener('visibilitychange', vis);
        return () => { document.removeEventListener('visibilitychange', vis); g.audio.stop(); };
    }, [g]);
    // resolution follows the frame rate: big dense tablet screens drop to fewer pixels instead of stuttering
    const maxDpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 1.5);
    const [dpr, setDpr] = useState(maxDpr);
    const ready = { windsurf: !!urls.windsurf, wing: !!urls.wing };
    return (
        <div className={`game phase-${phase}`} {...gestures}>
            <Canvas frameloop={TEST ? 'never' : 'always'} camera={{ position: [-4.5, 2.6, 7.5], fov: 45, near: 0.1, far: 6000 }} dpr={dpr} gl={{ antialias: dpr < 1.3, powerPreference: 'high-performance' }}>
                <PerformanceMonitor flipflops={4} onDecline={() => setDpr((d) => Math.max(0.6, +(d - 0.2).toFixed(2)))}
                                    onIncline={() => setDpr((d) => Math.min(maxDpr, +(d + 0.2).toFixed(2)))} onFallback={() => setDpr(0.75)} />
                <Lights state={state} />
                <Suspense fallback={null}>
                    <Sea state={state} y={0} hull={false} />
                    <Windsurfer key={craft} state={state} url={urls[craft]} />
                </Suspense>
                <Course state={state} session={{ get current() { return g.session; } }} />
                <Spray state={state} />
                <Sharks state={state} pack={{ get current() { return g.sharks; } }} enabled={{ get current() { return g.phase === 'play' && g.sharksActive; } }} />
                <Rig state={state} input={input} view={view} onTick={setSnap} game={game} />
                {TEST ? <TestHook state={state} input={input} game={game} /> : null}
            </Canvas>
            {phase === 'play' ? (
                <Hud compact={compact} s={snap.s} sess={snap.sess} demo={snap.demo} onStopDemo={toMenu} input={input} press={g.press} tap={snap.tap} onExit={onExit} wind={wind} sea={sea} onSettings={onSettings}
                     craft={craft} ready={ready} onCraft={onCraft} onMenu={toMenu} onReset={() => start()} />
            ) : null}
            {phase === 'menu' ? (
                <MainMenu mode={mode} setMode={setMode} craft={craft} onCraft={onCraft} ready={ready} wind={wind} sea={sea} onSettings={onSettings}
                          save={g.save} sharksOn={sharksOn} onSharks={onSharks} onStart={() => start()} onDemo={startDemo} onExit={onExit} muted={muted} onMute={onMute} />
            ) : null}
            {phase === 'end' && snap.sess ? (
                <EndScreen sess={snap.sess} craft={craft} save={g.save} onAgain={() => start()} onMenu={toMenu} />
            ) : null}
        </div>
    );
};
export default WindsurfGame;
