import React from 'react';
import { FlexWidget, ImageWidget, TextWidget, type HexColor } from 'react-native-android-widget';
import type { QuickLogData } from './quickLogData';

/** Deep link the mic opens; handled by app/quick-log.tsx. */
export const QUICK_LOG_URI = 'healthify://quick-log';

type Palette = { bg: HexColor; text: HexColor; sub: HexColor; track: HexColor; fill: HexColor; mic: HexColor };
const PALETTE: Record<'light' | 'dark', Palette> = {
  light: { bg: '#FFFFFF', text: '#1A1A1A', sub: '#6B7280', track: '#EDE4F5', fill: '#950EDB', mic: '#950EDB' },
  dark: { bg: '#212121', text: '#ECECEC', sub: '#B4B4B4', track: '#3A2F45', fill: '#B06BF0', mic: '#B06BF0' },
};

const fmt = (n: number) => n.toLocaleString('en-US');

/**
 * 4×1 home-screen widget: today's calories with a progress bar, and a mic that
 * opens the voice quick-log screen. Tapping the numbers opens the app.
 * Everything is plain boxes and text because Android widgets can't draw SVG.
 */
export const QuickLogWidget = ({ data, width, scheme }: { data: QuickLogData; width: number; scheme: 'light' | 'dark' }) => {
  const c = PALETTE[scheme];
  const MIC = 48;
  const PAD = 14;
  const GAP = 12;
  // Bar width in dp: widget width minus padding, the mic and the gap between them.
  const barW = Math.max(60, Math.round(width - PAD * 2 - MIC - GAP));
  const pct = data.goal > 0 ? Math.min(data.eaten / data.goal, 1) : 0;
  const fillW = Math.max(pct > 0 ? 6 : 0, Math.round(barW * pct));
  const left = Math.max(data.goal - data.eaten, 0);
  const over = data.eaten > data.goal;

  return (
    <FlexWidget
      style={{
        width: 'match_parent', height: 'match_parent', flexDirection: 'row', alignItems: 'center',
        backgroundColor: c.bg, borderRadius: 24, paddingHorizontal: PAD, paddingVertical: 10,
      }}
    >
      {/* Numbers + bar: tap to open the app */}
      <FlexWidget style={{ flex: 1, flexDirection: 'column', height: 'match_parent', justifyContent: 'center' }} clickAction="OPEN_APP" accessibilityLabel="Open Healthify">
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'flex-end', width: 'match_parent' }}>
          <TextWidget text={`${fmt(data.eaten)}`} style={{ fontSize: 20, fontWeight: '800', color: c.text }} />
          <TextWidget text={` / ${fmt(data.goal)} Cal`} style={{ fontSize: 12, fontWeight: '600', color: c.sub, marginBottom: 2 }} />
        </FlexWidget>
        <FlexWidget style={{ width: barW, height: 6, borderRadius: 3, backgroundColor: c.track, marginTop: 6, marginBottom: 4, flexDirection: 'row' }}>
          <FlexWidget style={{ width: fillW, height: 6, borderRadius: 3, backgroundColor: over ? '#E5484D' : c.fill }} />
        </FlexWidget>
        <TextWidget
          text={over ? `${fmt(data.eaten - data.goal)} Cal over` : `${fmt(left)} Cal left · tap mic to log`}
          style={{ fontSize: 11, color: c.sub }}
          truncate="END" maxLines={1}
        />
      </FlexWidget>

      {/* Mic: opens the quick-log screen straight away */}
      <FlexWidget
        style={{ width: MIC, height: MIC, borderRadius: MIC / 2, backgroundColor: c.mic, alignItems: 'center', justifyContent: 'center', marginLeft: GAP }}
        clickAction="OPEN_URI"
        clickActionData={{ uri: QUICK_LOG_URI }}
        accessibilityLabel="Log food by voice"
      >
        <ImageWidget image={require('../assets/images/widget-mic.png')} imageWidth={22} imageHeight={22} />
      </FlexWidget>
    </FlexWidget>
  );
};

export const renderQuickLogWidget = (data: QuickLogData, width: number) => ({
  light: <QuickLogWidget data={data} width={width} scheme="light" />,
  dark: <QuickLogWidget data={data} width={width} scheme="dark" />,
});
