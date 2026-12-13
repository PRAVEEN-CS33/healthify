import { requestWidgetUpdate } from 'react-native-android-widget';
import { readQuickLogData } from './quickLogData';
import { renderQuickLogWidget } from './QuickLogWidget';

let timer: ReturnType<typeof setTimeout> | null = null;

/** Redraw every Quick Log widget on the home screen with today's numbers (debounced). */
export const refreshQuickLogWidget = () => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    timer = null;
    try {
      const data = await readQuickLogData();
      await requestWidgetUpdate({ widgetName: 'QuickLog', renderWidget: info => renderQuickLogWidget(data, info.width) });
    } catch (e) {
      console.warn('[widget] update failed', e);
    }
  }, 300);
};
