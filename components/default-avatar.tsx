import { themedColors } from '@/constants/theme';
import { useTheme } from '@/context/ThemeContext';
import React from 'react';
import Svg, { Circle, ClipPath, Defs, Path } from 'react-native-svg';

const COLORS = themedColors();

/**
 * Default profile picture: a soft disc with a head-and-shoulders silhouette,
 * clipped to the circle. Used wherever a photo would go when none is set.
 */
export default function DefaultAvatar({ size = 40, tint }: { size?: number; tint?: string }) {
  useTheme();
  const bg = COLORS.surface3;
  const fg = tint ?? COLORS.subtext;
  const r = size / 2;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <ClipPath id="dav-clip"><Circle cx="50" cy="50" r="50" /></ClipPath>
      </Defs>
      <Circle cx="50" cy="50" r={50} fill={bg} />
      {/* head */}
      <Circle cx="50" cy="38" r="18" fill={fg} opacity={0.9} clipPath="url(#dav-clip)" />
      {/* shoulders */}
      <Path d="M14 102 C14 76 30 64 50 64 C70 64 86 76 86 102 Z" fill={fg} opacity={0.9} clipPath="url(#dav-clip)" />
      {/* hairline ring so it reads as an avatar on any surface */}
      <Circle cx="50" cy="50" r={49} fill="none" stroke={COLORS.border} strokeWidth={100 / r * 0.5} />
    </Svg>
  );
}
