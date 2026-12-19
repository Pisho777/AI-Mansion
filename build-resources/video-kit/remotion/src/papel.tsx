import React from 'react';
import {AbsoluteFill} from 'remotion';
import {loadFont as serif} from '@remotion/google-fonts/CormorantGaramond';
import {loadFont as sc} from '@remotion/google-fonts/CormorantSC';
export const SERIF = serif('normal', {weights: ['500', '700'], subsets: ['latin']}).fontFamily;
export const CAPS = sc('normal', {weights: ['600', '700'], subsets: ['latin']}).fontFamily;

// Grão + vinheta por cima de tudo, para casar com as cenas de época.
export const Papel: React.FC<{escuro?: boolean}> = ({escuro}) => (
  <AbsoluteFill style={{pointerEvents: 'none'}}>
    <svg width="1920" height="1080" style={{position: 'absolute', mixBlendMode: escuro ? 'overlay' : 'multiply', opacity: escuro ? 0.25 : 0.5}}>
      <filter id="grao"><feTurbulence type="fractalNoise" baseFrequency="0.012 0.018" numOctaves="5" seed="7" /><feColorMatrix values="0 0 0 0 0.45  0 0 0 0 0.30  0 0 0 0 0.14  0 0 0 1.5 -0.45" /></filter>
      <rect width="1920" height="1080" filter="url(#grao)" />
    </svg>
    <AbsoluteFill style={{background: 'radial-gradient(ellipse at 50% 48%, rgba(0,0,0,0) 48%, rgba(28,14,4,0.72) 100%)'}} />
  </AbsoluteFill>
);
