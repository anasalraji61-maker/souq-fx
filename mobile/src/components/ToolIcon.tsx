/**
 * أيقونات أدوات الرسم (خطّية 24×24) — بدل الرموز اليونيكودية (╱ ↗ ⫽ ━ ⊢ ┃ □ Φ ▤ T ↔ ⇡ ⇣ …)
 * التي يتغيّر شكلها بين خطوط النظام والمتصفحات وتختلف دلالتها. تُرسم بـ`react-native-svg`
 * الموجود أصلًا (لا مكتبة أيقونات جديدة)، وتُستخدم في رصيف الرسم الكامل، والشريط المدمج، وورقة «رسم».
 */
import React from 'react';
import Svg, { Circle, Line, Path, Polyline, Rect } from 'react-native-svg';
import type { DrawTool } from '../chart/types';

type Props = {
  name: DrawTool;
  size?: number;
  color?: string;
};

const SW = 1.7;

export function ToolIcon({ name, size = 18, color = '#9CA3AF' }: Props) {
  const p = {
    stroke: color,
    strokeWidth: SW,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none' as const,
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'none' ? (
        <>
          <Circle cx={12} cy={12} r={4} {...p} />
          <Line x1={12} y1={2.5} x2={12} y2={7} {...p} />
          <Line x1={12} y1={17} x2={12} y2={21.5} {...p} />
          <Line x1={2.5} y1={12} x2={7} y2={12} {...p} />
          <Line x1={17} y1={12} x2={21.5} y2={12} {...p} />
        </>
      ) : name === 'select' ? (
        <Path d="M6 3.5 L6 19 L10.2 15 L13.2 21 L16.2 19.6 L13.3 14 L19 14 Z" {...p} />
      ) : name === 'trend' ? (
        <>
          <Line x1={5} y1={18.5} x2={19} y2={5.5} {...p} />
          <Circle cx={5} cy={18.5} r={1.6} {...p} />
          <Circle cx={19} cy={5.5} r={1.6} {...p} />
        </>
      ) : name === 'ray' ? (
        <>
          <Line x1={5} y1={19} x2={17.5} y2={6.5} {...p} />
          <Polyline points="11.5,6.5 17.5,6.5 17.5,12.5" {...p} />
        </>
      ) : name === 'channel' ? (
        <>
          <Line x1={3.5} y1={16.5} x2={13} y2={7} {...p} />
          <Line x1={11} y1={20} x2={20.5} y2={10.5} {...p} />
        </>
      ) : name === 'hline' ? (
        <>
          <Line x1={3.5} y1={12} x2={20.5} y2={12} {...p} />
          <Circle cx={3.5} cy={12} r={1.5} {...p} />
          <Circle cx={20.5} cy={12} r={1.5} {...p} />
        </>
      ) : name === 'hray' ? (
        <>
          <Circle cx={4.5} cy={12} r={2.2} {...p} />
          <Line x1={7} y1={12} x2={20.5} y2={12} {...p} />
          <Polyline points="17,8.5 20.5,12 17,15.5" {...p} />
        </>
      ) : name === 'vline' ? (
        <>
          <Line x1={12} y1={3.5} x2={12} y2={20.5} {...p} />
          <Circle cx={12} cy={3.5} r={1.5} {...p} />
          <Circle cx={12} cy={20.5} r={1.5} {...p} />
        </>
      ) : name === 'rect' ? (
        <Rect x={4} y={6} width={16} height={12} rx={1.5} {...p} />
      ) : name === 'fib' ? (
        <>
          <Line x1={3.5} y1={6} x2={20.5} y2={6} {...p} />
          <Line x1={7} y1={10} x2={17} y2={10} {...p} />
          <Line x1={5} y1={14} x2={19} y2={14} {...p} />
          <Line x1={8} y1={18} x2={16} y2={18} {...p} />
        </>
      ) : name === 'zone' ? (
        <>
          <Rect x={4} y={6.5} width={16} height={11} rx={1.5} {...p} />
          <Line x1={8} y1={17} x2={11} y2={7} {...p} strokeWidth={1.3} />
          <Line x1={12} y1={17} x2={15} y2={7} {...p} strokeWidth={1.3} />
          <Line x1={16} y1={17} x2={19} y2={7} {...p} strokeWidth={1.3} />
        </>
      ) : name === 'note' ? (
        <>
          <Line x1={5.5} y1={6} x2={18.5} y2={6} {...p} />
          <Line x1={12} y1={6} x2={12} y2={19} {...p} />
          <Line x1={8.5} y1={19} x2={15.5} y2={19} {...p} />
        </>
      ) : name === 'measure' ? (
        <>
          <Line x1={4} y1={12} x2={20} y2={12} {...p} />
          <Polyline points="8,8 4,12 8,16" {...p} />
          <Polyline points="16,8 20,12 16,16" {...p} />
        </>
      ) : name === 'long' ? (
        <>
          <Line x1={12} y1={20} x2={12} y2={5} {...p} />
          <Polyline points="6.5,10.5 12,5 17.5,10.5" {...p} />
        </>
      ) : (
        <>
          <Line x1={12} y1={4} x2={12} y2={19} {...p} />
          <Polyline points="6.5,13.5 12,19 17.5,13.5" {...p} />
        </>
      )}
    </Svg>
  );
}
