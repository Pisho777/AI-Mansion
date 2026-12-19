import React from 'react';
import {Composition} from 'remotion';
import {MapaRota, mapaPadrao} from './MapaRota';
import {LinhaDoTempo, linhaPadrao} from './LinhaDoTempo';

// A duração vem da narração: a equipe passa `segundos` em --props.
const meta = ({props}: {props: {segundos: number}}) => ({durationInFrames: Math.round(props.segundos * 30)});

export const Root: React.FC = () => (
  <>
    <Composition id="MapaRota" component={MapaRota as any} width={1920} height={1080} fps={30} durationInFrames={360} defaultProps={mapaPadrao as any} calculateMetadata={meta as any} />
    <Composition id="LinhaDoTempo" component={LinhaDoTempo as any} width={1920} height={1080} fps={30} durationInFrames={360} defaultProps={linhaPadrao as any} calculateMetadata={meta as any} />
  </>
);
