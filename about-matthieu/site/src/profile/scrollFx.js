import { useEffect } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(ScrollTrigger, useGSAP);

/**
 * Motion of the profile page. One moment: the name surfaces while the rider comes in. Below it only the pictures move, and
 * they do so with the scroll (never hidden: the page reads the same if a trigger does not fire).
 * Nothing moves for visitors who ask for reduced motion.
 */
export function useScrollFx(scope, lang) {
    useGSAP(() => {
        const mm = gsap.matchMedia();
        mm.add('(prefers-reduced-motion: no-preference)', () => {
            const q = gsap.utils.selector(scope); const hero = q('.about-hero')[0];
            gsap.from(q('.hero-copy > *'), { y: 34, opacity: 0, filter: 'blur(6px)', duration: 1.1, ease: 'expo.out', stagger: 0.07, delay: 0.1, clearProps: 'all' });
            gsap.to(q('.hero-copy'), { yPercent: -14, ease: 'none', scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom top', scrub: true } });
            // the jump, the board under the sky: the wide picture opens as it arrives
            const wide = q('.gallery .wide')[0];
            if (wide) gsap.from(wide, { clipPath: 'inset(12% 10% 12% 10% round 10px)', ease: 'none', scrollTrigger: { trigger: wide, start: 'top 95%', end: 'top 45%', scrub: 0.4 } });
            // the game's sea slides behind its copy
            const sea = q('.ride-shot')[0];
            if (sea && window.matchMedia('(min-width: 861px)').matches) gsap.fromTo(sea, { scale: 1.1, yPercent: -4 }, { scale: 1.1, yPercent: 4, ease: 'none', scrollTrigger: { trigger: '.about .ride', start: 'top bottom', end: 'bottom top', scrub: true } });
        });
    }, { scope });

    // texts change length with the language: recompute the trigger positions
    useEffect(() => { const id = requestAnimationFrame(() => ScrollTrigger.refresh()); return () => cancelAnimationFrame(id); }, [lang]);
}
