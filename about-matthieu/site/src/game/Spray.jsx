import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const N = 900;
const vertex = /* glsl */`
    attribute vec4 aLook;            // size (m), opacity, rotation, softness (0 drop, 1 mist)
    uniform float uScale;
    varying vec4 vLook;
    void main() {
        vLook = aLook;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = min(aLook.x * uScale / max(0.1, -mv.z), 220.0);
        // mist fades before it fills the screen in front of the camera
        vLook.y *= smoothstep(0.6, 2.2, -mv.z);
        gl_Position = projectionMatrix * mv;
    }
`;
const fragment = /* glsl */`
    uniform sampler2D uPuff; uniform vec3 uColor;
    varying vec4 vLook;
    void main() {
        vec2 p = gl_PointCoord - 0.5; float c = cos(vLook.z), s = sin(vLook.z);
        float drop = smoothstep(0.5, 0.12, length(p));
        float puff = texture2D(uPuff, mat2(c, -s, s, c) * p * 0.86 + 0.5).r;
        float a = mix(drop, puff, vLook.w) * vLook.y;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
    }
`;
/** A ragged puff of spray: many small blobs, dense in the middle. */
const puffTexture = () => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 128, 128);
    x.globalCompositeOperation = 'lighter'; let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 150; i++) {
        const a = rnd() * Math.PI * 2, r = 46 * rnd() ** 0.8, px = 64 + Math.cos(a) * r, py = 64 + Math.sin(a) * r, s = (2 + rnd() * 11) * (1.15 - r / 60);
        const g = x.createRadialGradient(px, py, 0, px, py, s); g.addColorStop(0, `rgba(255,255,255,${0.10 + 0.32 * rnd()})`); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.fillRect(px - s, py - s, s * 2, s * 2);
    }
    return new THREE.CanvasTexture(c);
};

/**
 * Spray: a sheet of water off the leeward rail when planing (at the foil mast when flying), fine drops in a veil of mist,
 * more of it while carving, a burst on each landing and a big splash on a fall.
 * Scene frame: board at the origin, bow towards -Z, the water streams to +Z.
 */
const Spray = ({ state, color = '#ffffff', opacity = 1 }) => {
    const next = useRef(0); const lastMode = useRef('sail'); const owed = useRef(0);
    const p = useMemo(() => {
        const geo = new THREE.BufferGeometry(); const pos = new Float32Array(N * 3).fill(-999), look = new Float32Array(N * 4);
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('aLook', new THREE.BufferAttribute(look, 4));
        return { geo, pos, look, vel: new Float32Array(N * 3), life: new Float32Array(N), span: new Float32Array(N), size: new Float32Array(N), dense: new Float32Array(N) };
    }, []);
    const mat = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { uScale: { value: 800 }, uPuff: { value: puffTexture() }, uColor: { value: new THREE.Color(color) } },
        vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false,
    }), [color]);
    const emit = (x, y, z, vx, vy, vz, l, mist) => {
        const i = next.current; next.current = (i + 1) % N;
        p.pos.set([x, y, z], i * 3); p.vel.set([vx, vy, vz], i * 3); p.life[i] = p.span[i] = l;
        p.size[i] = mist ? 0.30 + Math.random() * 0.35 : 0.022 + Math.random() * Math.random() * 0.055; p.dense[i] = (mist ? 0.46 : 0.95) * opacity;
        p.look[i * 4 + 2] = Math.random() * 6.28; p.look[i * 4 + 3] = mist ? 1 : 0;
    };
    useFrame(({ size, viewport, camera }, delta) => {
        const s = state.current; const dt = Math.min(delta, 0.05); const R = Math.random;
        mat.uniforms.uScale.value = size.height * viewport.dpr * camera.projectionMatrix.elements[5] * 0.5;
        const lee = (s.man ? s.man.side : Math.sign(s.twa) || -1) > 0 ? -1 : 1;    // leeward side in the scene (+X on port tack)
        const water = s.z - 0.02, foil = (s.fh || 0) > 0.2;
        if (s.mode === 'sail' && s.speed > 3.2) {
            const carve = Math.min(1, Math.abs(s.turn || 0)), fast = Math.min(1, (s.speed - 3.2) / 8);
            owed.current += dt * (foil ? 130 : 340 + 300 * carve) * fast;
            for (; owed.current >= 1; owed.current -= 1) {
                const mist = R() < 0.30, u = R(), out = 0.5 + R() * 1.5 + 1.2 * carve;
                if (foil) emit((R() - 0.5) * 0.06, water + 0.03, 0.1 + R() * 0.2, (R() - 0.5) * 1.6, 0.5 + R() * 1.1, s.speed * (0.45 + R() * 0.3), 0.35 + R() * 0.4, mist);
                // the water leaves the rail between the mast foot and the back strap, thrown outwards and up, slower than the board
                else emit(lee * (0.33 - 0.10 * u * u), water + 0.02 + R() * 0.03, -0.10 + 1.15 * u, lee * out, (0.5 + R() * 1.5) * (0.7 + 0.6 * fast) + 0.7 * carve, s.speed * (0.32 + R() * 0.38), 0.35 + R() * 0.5, mist);
            }
        }
        if (lastMode.current === 'air' && s.mode !== 'air') {           // landing (or crash) splash
            const big = s.mode === 'crash';
            for (let k = 0; k < (big ? 380 : 190); k++) {
                const a = R() * Math.PI * 2, r = R() * (big ? 3.5 : 2.4), mist = R() < 0.35;
                emit(Math.cos(a) * 0.45, water + 0.05, Math.sin(a) * 1.0, Math.cos(a) * r, (mist ? 0.7 : 1.4) + R() * (big ? 4 : 2.6), Math.sin(a) * r + s.speed * 0.45, 0.6 + R() * 0.7, mist);
            }
        }
        lastMode.current = s.mode;
        for (let i = 0; i < N; i++) {
            const j = i * 3, l = i * 4;
            if (p.life[i] <= 0) { p.pos[j + 1] = -999; p.look[l + 1] = 0; continue; }
            const mist = p.look[l + 3] > 0.5, drag = mist ? 1.6 : 0.25;
            p.life[i] -= dt; p.vel[j + 1] -= (mist ? 4.2 : 9.81) * dt;
            p.vel[j] *= 1 - drag * dt; p.vel[j + 1] *= 1 - drag * dt; p.vel[j + 2] += (s.speed - p.vel[j + 2]) * drag * dt * 0.8;     // the air slows it down: it falls behind the board
            for (let a = 0; a < 3; a++) p.pos[j + a] += p.vel[j + a] * dt;
            if (p.pos[j + 1] < water - 0.25) p.life[i] = 0;
            const age = 1 - Math.max(0, p.life[i]) / p.span[i];
            p.look[l] = p.size[i] * (mist ? 0.55 + 1.7 * age : 1);
            p.look[l + 1] = p.dense[i] * (mist ? Math.min(1, age * 7) * (1 - age) ** 1.4 : Math.min(1, (1 - age) * 3));
        }
        p.geo.attributes.position.needsUpdate = true; p.geo.attributes.aLook.needsUpdate = true;
    });
    return <points geometry={p.geo} material={mat} frustumCulled={false} renderOrder={2} />;
};
export default Spray;
