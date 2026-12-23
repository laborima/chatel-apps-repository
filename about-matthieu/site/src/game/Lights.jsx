import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';

/**
 * Light of the rider and his gear: the sun where the sea shader draws it (sun: compass-frame vector x east, y north, z up),
 * a soft fill from the camera's side so that nothing turns black against the light, and a small sky for the reflections.
 */
const Lights = ({ state, sun = [0.35, 0.55, 0.62], sunColor = '#fff1dc', sunI = 2.3, fill = '#cfe6f5', fillI = 0.9, sky = '#bcd6ea', ground = '#1d5670', skyI = 0.75 }) => {
    const key = useRef(); const soft = useRef();
    useFrame(({ camera }) => {
        const h = state.current.heading, c = Math.cos(h), s = Math.sin(h);
        key.current?.position.set((sun[0] * c - sun[1] * s) * 20, sun[2] * 20, (-sun[0] * s - sun[1] * c) * 20);
        soft.current?.position.copy(camera.position).setY(camera.position.y + 3);
    });
    return (
        <>
            <hemisphereLight args={[sky, ground, skyI]} />
            <directionalLight ref={key} color={sunColor} intensity={sunI} />
            <directionalLight ref={soft} color={fill} intensity={fillI} />
            <Environment resolution={64} frames={1} environmentIntensity={skyI}>
                <Lightformer form="rect" intensity={1.1} color={sky} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[14, 14, 1]} />
                <Lightformer form="rect" intensity={0.8} color={sky} position={[0, 1.5, -7]} scale={[16, 4, 1]} />
                <Lightformer form="rect" intensity={0.8} color={sky} position={[0, 1.5, 7]} rotation-y={Math.PI} scale={[16, 4, 1]} />
                <Lightformer form="circle" intensity={2.6} color={sunColor} position={[4, 5, -4]} target={[0, 0, 0]} scale={1.4} />
                <Lightformer form="rect" intensity={0.5} color={ground} position={[0, -4, 0]} rotation-x={-Math.PI / 2} scale={[14, 14, 1]} />
            </Environment>
        </>
    );
};
export default Lights;
