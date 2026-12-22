/**
 * Icon set generated from Lucide (https://lucide.dev) icon data — ISC License,
 * Copyright (c) Lucide Contributors / Cole Bemis (Feather, MIT). Inlined because importing
 * lucide-react hangs the Vite 8 / rolldown bundler in this setup.
 * Extra icons for the Baselines page (same generator, Lucide ISC data).
 */
import { createElement, type SVGProps } from 'react';

type Node = [string, Record<string, string>][];
export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'ref'> {
  size?: number | string;
  strokeWidth?: number | string;
  color?: string;
}
export type Icon = (p: IconProps) => ReturnType<typeof createElement>;

function icon(node: Node): Icon {
  return function LucideIcon({ size = 24, strokeWidth = 2, color = 'currentColor', ...rest }: IconProps) {
    return createElement(
      'svg',
      {
        xmlns: 'http://www.w3.org/2000/svg', width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: color,
        strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': rest['aria-label'] ? undefined : true, ...rest,
      },
      node.map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs })),
    );
  };
}

export const ArrowLeftRight = icon([["path",{"d":"M8 3 4 7l4 4"}],["path",{"d":"M4 7h16"}],["path",{"d":"m16 21 4-4-4-4"}],["path",{"d":"M20 17H4"}]]);
