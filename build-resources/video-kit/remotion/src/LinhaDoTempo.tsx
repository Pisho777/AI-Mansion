import React from 'react';
import {AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {CAPS, Papel, SERIF} from './papel';

type Marco = {ano: string; titulo: string; texto: string; em: number};
export type LinhaProps = {segundos: number; numero: {valor: number; prefixo: string; legenda: string; antes: string; ate: number}; marcos: Marco[]};

// `em` e `ate` são segundos dentro do trecho, tirados do SRT da narração.
export const linhaPadrao: LinhaProps = {
  segundos: 28.2,
  numero: {valor: 50, prefixo: 'menos de ', antes: 'colonos partiram', legenda: 'colonos voltaram vivos para Londres', ate: 9.4},
  marcos: [
    {ano: '1823', titulo: 'A fraude desmorona', texto: 'Os sobreviventes voltam a Londres', em: 9.2},
    {ano: '1826', titulo: 'Julgado na França', texto: 'Absolvido', em: 10.9},
    {ano: '1838', titulo: 'Volta à Venezuela', texto: 'Recebido como herói', em: 15.4},
    {ano: '1845', titulo: 'Morre em Caracas', texto: 'Aos 58 anos, com honras militares', em: 19.1},
  ],
};

export const LinhaDoTempo: React.FC<LinhaProps> = ({numero, marcos, segundos}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const s = f / fps;
  const c = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
  const sai = interpolate(s, [numero.ate - 0.6, numero.ate], [1, 0], c);
  const conta = Math.round(interpolate(s, [1.4, 3.8], [270, numero.valor], {...c, easing: Easing.out(Easing.cubic)}));
  const X0 = 310, X1 = 1610, Y = 560;
  const x = (i: number) => X0 + ((X1 - X0) * i) / (marcos.length - 1);
  const ativo = marcos.reduce((a, m, i) => (s >= m.em ? i : a), -1);
  const alvoDe = ativo > 0 ? x(ativo - 1) : X0 - 120, alvo = ativo >= 0 ? x(ativo) : X0 - 120;
  const prog = ativo >= 0 ? interpolate(s, [marcos[ativo].em - 0.0, marcos[ativo].em + 0.9], [alvoDe, alvo], {...c, easing: Easing.inOut(Easing.cubic)}) : X0 - 120;
  return (
    <AbsoluteFill style={{background: 'linear-gradient(160deg,#241a12,#0f0b08)', transformOrigin: '50% 50%', color: '#eadcbc'}}>
      <AbsoluteFill style={{opacity: sai, alignItems: 'center', justifyContent: 'center', transform: `scale(${1 + s * 0.012})`}}>
        <div style={{display: 'flex', gap: 10, width: 1500, flexWrap: 'wrap', justifyContent: 'center', marginBottom: 46}}>
          {new Array(270).fill(0).map((_, i) => (
            <div key={i} style={{width: 15, height: 34, borderRadius: '8px 8px 3px 3px', background: i < conta ? '#d9a441' : '#4a3a2b', opacity: i < conta ? 1 : 0.55}} />
          ))}
        </div>
        <div style={{fontFamily: CAPS, fontWeight: 700, fontSize: 150, lineHeight: 1, color: '#e9b44c'}}>{conta <= numero.valor ? numero.prefixo : s < 1.4 ? 'cerca de ' : ''}{conta}</div>
        <div style={{fontFamily: SERIF, fontWeight: 500, fontSize: 58, marginTop: 14}}>{s < 1.4 ? numero.antes : numero.legenda}</div>
      </AbsoluteFill>
      <AbsoluteFill style={{opacity: 1 - sai, transform: `scale(${interpolate(s, [numero.ate, segundos], [1, 1.05], c)})`}}>
        <svg width={1920} height={1080} style={{position: 'absolute'}}>
          <line x1={X0 - 120} x2={X1 + 120} y1={Y} y2={Y} stroke="#5b4632" strokeWidth={4} />
          <line x1={X0 - 120} x2={prog} y1={Y} y2={Y} stroke="#e9b44c" strokeWidth={8} strokeLinecap="round" />
        </svg>
        {marcos.map((m, i) => {
          const p = spring({frame: f - (m.em + 0.7) * fps, fps, config: {damping: 16, stiffness: 110}});
          const foco = i === ativo ? 1 : 0.5;
          const cima = i % 2 === 0;
          return (
            <React.Fragment key={m.ano}>
              <div style={{position: 'absolute', left: x(i) - 17, top: Y - 17, width: 34, height: 34, borderRadius: 34, background: '#e9b44c', border: '6px solid #241a12', boxSizing: 'border-box', transform: `scale(${p * (i === ativo ? 1.5 : 1)})`}} />
              <div style={{position: 'absolute', left: x(i) - 230, width: 460, top: cima ? Y - 300 : Y + 50, height: 250, display: 'flex', flexDirection: 'column', justifyContent: cima ? 'flex-end' : 'flex-start', textAlign: 'center', opacity: p * (0.35 + 0.65 * foco), transform: `translateY(${(1 - p) * (cima ? 40 : -40)}px)`}}>
                <div style={{fontFamily: CAPS, fontWeight: 700, fontSize: 108, lineHeight: 1, color: '#e9b44c'}}>{m.ano}</div>
                <div style={{fontFamily: SERIF, fontWeight: 700, fontSize: 48, lineHeight: 1.1}}>{m.titulo}</div>
                <div style={{fontFamily: SERIF, fontWeight: 500, fontSize: 38, lineHeight: 1.15, opacity: 0.85}}>{m.texto}</div>
              </div>
            </React.Fragment>
          );
        })}
      </AbsoluteFill>
      <Papel escuro />
    </AbsoluteFill>
  );
};
