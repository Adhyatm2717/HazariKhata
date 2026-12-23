import { useEffect, useState, type ReactNode } from 'react';
import openingMark from './assets/opening-mark.png';

export const CREATOR_CREDIT = 'Made by Adhyatm';

function LaunchMark() {
  return <svg className="launch-mark" viewBox="0 0 515 534" aria-hidden="true">
    <defs>
      <mask id="launch-tick-reveal" maskUnits="userSpaceOnUse" x="0" y="0" width="515" height="534">
        <rect width="515" height="534" fill="white" />
        <path d="M208 265 L239 232 L286 279 L405 158 L438 191 L287 343 Z" fill="black" />
        <path className="launch-tick-trace" d="M224 250 L286 311 L420 176" pathLength="1"
          fill="none" stroke="white" strokeWidth="70" strokeLinecap="round" strokeLinejoin="round" />
        <rect className="launch-mark-finish" width="515" height="534" fill="white" />
      </mask>
    </defs>
    <image href={openingMark} width="515" height="534" mask="url(#launch-tick-reveal)" />
  </svg>;
}

export function LaunchScreen({ children }: { children: ReactNode }) {
  const [show, setShow] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (!show) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const reduce = () => { if (motion.matches) setShow(false); };
    motion.addEventListener('change', reduce);
    const timer = window.setTimeout(() => setShow(false), 1300);
    return () => { window.clearTimeout(timer); motion.removeEventListener('change', reduce); };
  }, [show]);
  return <>
    <div inert={show}>{children}</div>
    {show && <button type="button" className="launch-screen" aria-label="Skip opening animation" onClick={() => setShow(false)}>
      <span className="launch-content">
        <LaunchMark />
        <span className="launch-name">HazriKhata</span>
        <span className="launch-credit">{CREATOR_CREDIT}</span>
      </span>
    </button>}
  </>;
}
