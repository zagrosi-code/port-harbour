import { useEffect, useRef } from "react";
import { audio } from "./audio";

/** Sounds that follow the clock and chance rather than the ports. */
export function useAmbientSound() {
  const lastBellHourRef = useRef<number>(-1);

  // Cathedral bell on the hour.
  useEffect(() => {
    const tick = () => {
      const d = new Date();
      const h = d.getHours();
      if (d.getMinutes() === 0 && lastBellHourRef.current !== h) {
        lastBellHourRef.current = h;
        const count = h === 0 ? 12 : h > 12 ? h - 12 : h;
        audio.playBellToll(count);
      }
    };
    const id = window.setInterval(tick, 5000);
    return () => window.clearInterval(id);
  }, []);

  // Crickets at night (intermittent) + occasional owl hoot.
  useEffect(() => {
    const cricket = () => {
      const h = new Date().getHours();
      if (h < 21 && h >= 6) return;
      if (Math.random() < 0.4) audio.playCricketChirp();
      if (Math.random() < 0.06) audio.playOwlHoot();
    };
    const id = window.setInterval(cricket, 2200);
    return () => window.clearInterval(id);
  }, []);

  // Occasional boat creak ambient
  useEffect(() => {
    const id = window.setInterval(() => {
      if (Math.random() < 0.25) audio.playBoatCreak();
    }, 5000);
    return () => window.clearInterval(id);
  }, []);

  // Random horn toot from a random boat every ~60s
  useEffect(() => {
    const id = window.setInterval(() => {
      if (Math.random() < 0.55) audio.playHorn(0.4 + Math.random() * 0.3);
    }, 55000 + Math.floor(Math.random() * 15000));
    return () => window.clearInterval(id);
  }, []);
}
