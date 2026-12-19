import React, {useMemo} from 'react';
import {AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {geoMercator, geoPath, geoGraticule10} from 'd3-geo';
import {feature} from 'topojson-client';
import world from 'world-atlas/countries-50m.json';
import land from 'world-atlas/land-50m.json';
import {CAPS, Papel, SERIF} from './papel';

type Pt = [number, number];
type Rota = {nome: string; ano: string; origem: string; pontos: Pt[]; rotulo: 'esq' | 'dir'};
export type MapaProps = {segundos: number; rotas: Rota[]; destino: {nome: string; sub: string; ponto: Pt; area: Pt[]}; fantasma: string};

const COMUM: Pt[] = [[-6, 48.8], [-14, 42], [-24, 33], [-38, 25.5], [-52, 19.5], [-61.3, 16.1], [-70, 15.8], [-78, 16.4], [-84.6, 16.2]];
export const mapaPadrao: MapaProps = {
  segundos: 14,
  rotas: [
    {nome: 'Honduras Packet', ano: '1822', origem: 'Londres', rotulo: 'dir', pontos: [[0.2, 51.5], [1.6, 51.2], [-1.5, 50.2], ...COMUM]},
    {nome: 'Kennersley Castle', ano: '1823', origem: 'Edimburgo', rotulo: 'esq', pontos: [[-3.1, 56], [-1.2, 56], [1.2, 53.6], [2, 51.7], [-1.5, 50], ...COMUM]},
  ],
  destino: {nome: 'POYAIS', sub: 'o reino prometido', ponto: [-84.6, 15.9], area: [[-85, 15.95], [-84, 15.8], [-83.15, 15], [-84, 14.6], [-85.2, 14.9], [-85.4, 15.5]]},
  fantasma: 'Este país nunca existiu.',
};

// Catmull-Rom em lon/lat: rota suave a partir de poucos pontos.
const suave = (p: Pt[], n = 24): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push([0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t)) as Pt);
    }
  }
  out.push(p[p.length - 1]);
  return out;
};

const Navio: React.FC<{x: number; y: number; vira: boolean; bal: number; o: number}> = ({x, y, vira, bal, o}) => (
  <g transform={`translate(${x},${y - 16}) scale(${vira ? -1.7 : 1.7},1.7) rotate(${bal})`} opacity={o} fill="#3a1d0c" stroke="#f1dfb8" strokeWidth={0.8}>
    <path d="M-24 8 L24 8 L17 18 L-18 18 Z" />
    <path d="M-12 6 L-12 -18 M2 6 L2 -24 M14 6 L14 -14" stroke="#3a1d0c" strokeWidth={2} />
    <path d="M-20 4 Q-8 -6 -13 -17 L-4 -15 Q0 -4 -4 4 Z M-5 4 Q6 -8 1 -23 L11 -20 Q15 -6 10 4 Z M11 4 Q19 -4 15 -13 L22 -9 Q25 -2 21 4 Z" fill="#f4e6c6" stroke="#3a1d0c" />
  </g>
);

export const MapaRota: React.FC<MapaProps> = ({rotas, destino, fantasma, segundos}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = f / fps / segundos; // 0..1
  const paises = useMemo(() => feature(world as any, (world as any).objects.countries) as any, []);
  const terra = useMemo(() => feature(land as any, (land as any).objects.land) as any, []);
  const caminhos = useMemo(() => rotas.map((r) => suave(r.pontos)), [rotas]);

  const e = (a: number, b: number, x: number, y: number, ease = Easing.inOut(Easing.cubic)) =>
    interpolate(t, [a, b], [x, y], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease});
  // Câmera: Ilhas Britânicas -> Atlântico -> costa de Honduras
  const zoom = t < 0.5 ? Math.exp(e(0.12, 0.42, Math.log(2900), Math.log(1000))) : Math.exp(e(0.52, 0.8, Math.log(1000), Math.log(5200)));
  const cx = e(0.12, 0.42, -4, -42) + e(0.5, 0.76, 0, -42.1);
  const cy = e(0.12, 0.42, 53, 34) + e(0.5, 0.76, 0, -18.4);
  const proj = geoMercator().center([cx, cy]).scale(zoom * (1 + 0.03 * t)).translate([960, 540]).clipExtent([[-50, -50], [1970, 1130]]);
  const path = geoPath(proj);
  const ponto = (p: Pt) => proj(p) as Pt;
  const linha = (pts: Pt[]) => path({type: 'LineString', coordinates: pts} as any) ?? '';

  const fim = e(0.76, 0.84, 0, 1, Easing.out(Easing.cubic));
  const some = e(0.9, 0.97, 0, 1);
  const d = ponto(destino.ponto);
  const area = destino.area.map(ponto);
  const centro: Pt = [area.reduce((s, p) => s + p[0], 0) / area.length, area.reduce((s, p) => s + p[1], 0) / area.length];

  return (
    <AbsoluteFill style={{background: '#c9b183'}}>
      <svg width={1920} height={1080}>
        <path d={path(geoGraticule10()) ?? ''} fill="none" stroke="#7d5c33" strokeOpacity={0.28} strokeWidth={1} />
        {[18, 11, 5].map((w, i) => <path key={w} d={path(terra) ?? ''} fill="none" stroke="#5f4a2c" strokeOpacity={0.1 + i * 0.07} strokeWidth={w} strokeLinejoin="round" />)}
        <path d={path(terra) ?? ''} fill="#ecd9ac" stroke="#4a2d14" strokeWidth={2.2} strokeLinejoin="round" />
        <path d={path(paises) ?? ''} fill="none" stroke="#8a6a40" strokeOpacity={0.35} strokeWidth={1} strokeDasharray="5 5" />
        <path d={`M${area.map((p) => p.join(',')).join('L')}Z`} fill="#a3271c" fillOpacity={0.3 * fim * (1 - some)} stroke="#a3271c" strokeWidth={4} strokeDasharray="14 9" strokeLinejoin="round" opacity={fim * (1 - some * 0.75)} />
        {caminhos.map((c, i) => {
          const p = e(0.1 + i * 0.05, 0.74 + i * 0.03, 0, 1, Easing.inOut(Easing.quad));
          const n = Math.max(2, Math.round(p * (c.length - 1)) + 1);
          const ult = p * (c.length - 1), k = Math.min(c.length - 2, Math.floor(ult)), r = ult - k;
          const pos: Pt = [c[k][0] + (c[k + 1][0] - c[k][0]) * r, c[k][1] + (c[k + 1][1] - c[k][1]) * r];
          const s = ponto(pos), ini = ponto(c[0]);
          const rot = rotas[i];
          const oRot = e(0.01 + i * 0.04, 0.06 + i * 0.04, 0, 1) * (1 - e(0.3, 0.38, 0, 1));
          const lado = rot.rotulo === 'dir' ? 1 : -1;
          return (
            <g key={rot.nome}>
              <path d={linha([...c.slice(0, n - 1), pos])} fill="none" stroke="#a3271c" strokeWidth={5} strokeDasharray="3 13" strokeLinecap="round" opacity={p > 0 ? 1 : 0} />
              <g opacity={oRot}>
                <circle cx={ini[0]} cy={ini[1]} r={9} fill="#a3271c" stroke="#f4e6c6" strokeWidth={3} />
                <text x={ini[0] + lado * 34} y={ini[1] - 6} textAnchor={lado > 0 ? 'start' : 'end'} fontFamily={CAPS} fontWeight={700} fontSize={54} fill="#321a09" stroke="#ecd9ac" strokeWidth={8} paintOrder="stroke">{rot.origem}</text>
                <text x={ini[0] + lado * 34} y={ini[1] + 36} textAnchor={lado > 0 ? 'start' : 'end'} fontFamily={SERIF} fontWeight={500} fontStyle="italic" fontSize={36} fill="#7c1d13" stroke="#ecd9ac" strokeWidth={7} paintOrder="stroke">{`${rot.nome}, ${rot.ano}`}</text>
              </g>
              {p > 0 && <Navio x={s[0]} y={s[1] + (i ? 14 : -10)} vira={false} bal={3 * Math.sin(f / 11 + i * 2)} o={1 - some * 0.5} />}
            </g>
          );
        })}
        <g opacity={fim} transform={`translate(${centro[0]},${centro[1]}) scale(${0.85 + 0.15 * fim})`}>
          <text textAnchor="middle" y={10} fontFamily={CAPS} fontWeight={700} fontSize={104} letterSpacing={14} fill="#7c1d13" stroke="#ecd9ac" strokeWidth={12} paintOrder="stroke" opacity={1 - some * 0.7}>{destino.nome}</text>
          <text textAnchor="middle" y={66} fontFamily={SERIF} fontWeight={500} fontStyle="italic" fontSize={44} fill="#321a09" stroke="#ecd9ac" strokeWidth={8} paintOrder="stroke" opacity={1 - some}>{destino.sub}</text>
          <path d="M-290 -22 L290 -22" stroke="#1d0d04" strokeWidth={9} strokeLinecap="round" strokeDasharray={580} strokeDashoffset={580 * (1 - some)} />
          <text textAnchor="middle" y={84} fontFamily={SERIF} fontWeight={700} fontSize={58} fill="#1d0d04" stroke="#ecd9ac" strokeWidth={10} paintOrder="stroke" opacity={some}>{fantasma}</text>
        </g>
        <circle cx={d[0]} cy={d[1]} r={10 + 26 * ((f % 40) / 40)} fill="none" stroke="#a3271c" strokeWidth={4} opacity={fim * (1 - (f % 40) / 40) * (1 - some)} />
      </svg>
      <Papel />
    </AbsoluteFill>
  );
};
