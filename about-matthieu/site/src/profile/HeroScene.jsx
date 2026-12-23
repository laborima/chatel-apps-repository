import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import Sea, { EVENING } from '../game/sea/Sea';
import Windsurfer from '../game/Windsurfer';
import Spray from '../game/Spray';
import Lights from '../game/Lights';
import { initialState, step } from '../game/physics';

const UP = new THREE.Vector3(0, 1, 0);

/** Sails on by itself: a planing beam reach on the swell, seen from windward so that he is never behind his sail. */
const Drift = ({ state, still }) => {
    const { camera } = useThree(); const look = useRef(new THREE.Vector3()); const right = useRef(new THREE.Vector3()); const t = useRef(0);
    useFrame((st, delta) => {
        const dt = Math.min(delta, 0.05); const s = state.current;
        if (!still || t.current < 3) step(s, {}, dt);
        t.current += dt;
        const { width, height } = st.size, aspect = width / Math.max(1, height), wide = aspect > 1.05;
        // a slow swing between his bow and his beam
        const a = -1.92 + (still ? 0 : 0.34 * Math.sin(t.current * 0.09));
        // the whole rig (4.6 m) stays in frame: distance from the tighter side of the picture
        const half = Math.tan((camera.fov * Math.PI) / 360);
        // portrait: the rig fills the gap between the navigation bar and the copy, whatever the language or the phone
        const copy = st.gl.domElement.closest('.about-hero')?.querySelector('.hero-copy');
        const top = 84 / height, bottom = Math.max(top + 0.18, ((copy?.offsetTop ?? height * 0.42) - 14) / height), RIG = width > 600 ? 5.9 : 5.1;
        const view = wide ? 0 : Math.max(RIG / (bottom - top), 4.6 / aspect);   // metres over the height of the picture
        const r = wide ? Math.max(5.9 / (2 * half * (height < 520 ? 0.7 : 0.86)), 5.6 / (half * aspect)) : view / (2 * half);
        camera.position.set(Math.sin(a) * r, 1.5 + r * 0.045 + s.z * 0.5, Math.cos(a) * r);
        right.current.set(0, 0, 0).sub(camera.position).setY(0).normalize().cross(UP).normalize();
        // wide: rider in the right-hand third, the copy on the left
        look.current.set(0, wide ? 2.5 : (bottom - 0.5) * view - 0.25, 0).addScaledVector(right.current, wide ? -r * half * aspect * 0.44 : 0.15);
        look.current.y += s.z * 0.5;
        camera.lookAt(look.current);
        if (location.search.includes('test')) window.__hero = { camera: st.camera, scene: st.scene, size: st.size };   // headless framing checks
    });
    return null;
};

const HeroScene = () => {
    const state = useRef(initialState({ windKn: 19, sea: 'houle' }));
    const box = useRef(); const [visible, setVisible] = useState(true);
    const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    useEffect(() => {
        // stop rendering when the hero is scrolled away (battery, other tabs)
        const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.02 });
        if (box.current) io.observe(box.current);
        return () => io.disconnect();
    }, []);
    return (
        <div ref={box} className="hero-canvas" aria-hidden="true">
            <Canvas frameloop={visible ? 'always' : 'never'} camera={{ position: [-8, 2, -3], fov: 34, near: 0.1, far: 6000 }}
                    dpr={[1, 1.6]} gl={{ antialias: true, powerPreference: 'high-performance' }}>
                <Lights state={state} sun={EVENING.sun} sunColor="#ffc08a" sunI={2.6} fill="#a9cbe0" fillI={0.75} sky="#7ea6bf" ground="#123a4c" skyI={0.7} />
                <Sea state={state} y={0} palette={EVENING} hull={false} />
                <Suspense fallback={null}><Windsurfer state={state} /></Suspense>
                <Spray state={state} color="#fff0e2" opacity={0.9} />
                <Drift state={state} still={still} />
            </Canvas>
        </div>
    );
};
export default HeroScene;
