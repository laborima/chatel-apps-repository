import { useEffect } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(ScrollTrigger, useGSAP);

/**
 * Scroll animations of the profile page (GSAP + ScrollTrigger).
 * Only containers are moved: buttons, photos and the game card keep their own CSS hover transforms.
 * Everything plays once; nothing moves for visitors who ask for reduced motion.
 */
export function useScrollFx(scope, lang) {
    useGSAP(() => {
        const mm = gsap.matchMedia();
        mm.add('(prefers-reduced-motion: no-preference)', () => {
            const q = gsap.utils.selector(scope);
            const ease = 'expo.out';
            const reveal = (targets, trigger, vars = {}, start = 'top 85%') => {
                const els = gsap.utils.toArray(targets);
                if (!els.length) return;
                gsap.from(els, { autoAlpha: 0, y: 40, duration: 0.9, ease, stagger: 0.08, ...vars,
                    scrollTrigger: { trigger: trigger || els[0], start, once: true } });
            };

            // hero: the copy comes in at load, then drifts up and fades as the sea fills the screen
            gsap.from(q('.hero-copy > *'), { autoAlpha: 0, y: 28, duration: 1, ease, stagger: 0.1, delay: 0.15 });
            gsap.from(q('.hero-copy .chip'), { autoAlpha: 0, scale: 0.85, duration: 0.6, ease: 'back.out(2)', stagger: 0.06, delay: 0.55 });
            gsap.to(q('.hero-copy'), { yPercent: -18, autoAlpha: 0.15, ease: 'none',
                scrollTrigger: { trigger: q('.about-hero')[0], start: 'top top', end: 'bottom top', scrub: true } });
            gsap.to(q('.hero-caption'), { autoAlpha: 0, ease: 'none',
                scrollTrigger: { trigger: q('.about-hero')[0], start: 'top top', end: '30% top', scrub: true } });

            // section titles
            q('.section-head').forEach((h) => {
                reveal(h.querySelector('h2'), h, { y: 24, filter: 'blur(8px)', duration: 1.2, clearProps: 'filter' });
                reveal(h.querySelector('.lead'), h, { y: 16, delay: 0.15 });
            });

            // on the water: the portrait unveils from the bottom, its photo glides inside, the gallery pops in
            const portrait = q('.portrait')[0];
            if (portrait) {
                gsap.from(portrait, { clipPath: 'inset(100% 0% 0% 0% round 22px)', duration: 1.3, ease: 'expo.out', clearProps: 'clipPath',
                    scrollTrigger: { trigger: portrait, start: 'top 85%', once: true } });
                gsap.fromTo(portrait.querySelector('img'), { scale: 1.18, yPercent: -6 }, { scale: 1.18, yPercent: 6, ease: 'none',
                    scrollTrigger: { trigger: portrait, start: 'top bottom', end: 'bottom top', scrub: true } });
            }
            reveal(q('.gallery .shot'), q('.gallery')[0], { y: 30, scale: 0.92, stagger: { each: 0.08, from: 'start' } });

            // projects: the picture slides in from its side, the text follows line by line
            q('.project').forEach((p) => {
                const flip = p.classList.contains('flip') && window.matchMedia('(min-width: 861px)').matches;
                gsap.from(p.querySelector('.project-img'), { autoAlpha: 0, x: flip ? 64 : -64, duration: 1.4, ease, clearProps: 'transform',
                    scrollTrigger: { trigger: p, start: 'top 80%', once: true } });
                reveal(p.querySelectorAll('.project-copy > *'), p, { y: 30, delay: 0.15 }, 'top 80%');
            });

            // the game: copy and ticks rise, the screenshot opens like a curtain
            reveal(q('.ride .ticks li'), q('.ride .ticks')[0], { x: -24, y: 0, stagger: 0.1 });
            reveal(q('.ride .cta'), q('.ride .cta')[0], { y: 20 });
            const media = q('.ride .media')[0];
            if (media) gsap.from(media, { clipPath: 'inset(0% 0% 0% 100% round 18px)', autoAlpha: 0, duration: 1.3, ease: 'expo.out', clearProps: 'clipPath',
                scrollTrigger: { trigger: media, start: 'top 80%', once: true } });

            reveal(q('.about-foot .wrap > *'), q('.about-foot')[0], { y: 16 }, 'top 95%');
        });
    }, { scope });

    // texts change length with the language: recompute the trigger positions
    useEffect(() => { const id = requestAnimationFrame(() => ScrollTrigger.refresh()); return () => cancelAnimationFrame(id); }, [lang]);
}
