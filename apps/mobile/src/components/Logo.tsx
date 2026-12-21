import Svg, { Circle, G, Path } from 'react-native-svg';
import { isDark } from '../theme';

/**
 * The ElderCare mark: a caregiver beside a senior who uses a walker, in thick rounded outlines.
 * Drawn for this app, so it carries no licence.
 */
export function Logo({ size = 44 }: { size?: number }) {
  return (
    <Svg width={size} height={(size * 64) / 74} viewBox="0 0 74 64" accessibilityLabel="ElderCare">
      <G fill="none" stroke={isDark() ? '#7dd3fc' : '#0a5fa0'} strokeWidth={3.8} strokeLinecap="round" strokeLinejoin="round">
        <Circle cx="17" cy="10" r="5.5" />
        <Path d="M8 58V33c0-5.5 4-9 9-9s9 3.5 9 9v25" />
        <Path d="M17 47v11" />
        <Path d="M26 32l12 2.5" />
        <Circle cx="45" cy="23" r="4.5" />
        <Path d="M37 58V43c0-4.5 3.5-7.5 8-7.5s8 3 8 7.5v15" />
        <Path d="M45 49v9" />
        <Path d="M51 44l8-2" />
      </G>
      <G fill="none" stroke="#f5a45a" strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M57 42h12" />
        <Path d="M59 42v16" />
        <Path d="M68 42v16" />
      </G>
    </Svg>
  );
}
