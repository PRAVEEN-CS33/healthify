import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { readQuickLogData } from './quickLogData';
import { renderQuickLogWidget } from './QuickLogWidget';

/**
 * Runs in the background whenever Android asks for the widget (added, resized,
 * periodic update). Reads today's numbers from storage and draws the widget.
 */
export async function widgetTaskHandler({ widgetInfo, widgetAction, renderWidget }: WidgetTaskHandlerProps) {
  if (widgetAction === 'WIDGET_DELETED') return;
  if (widgetInfo.widgetName !== 'QuickLog') return;
  const data = await readQuickLogData();
  renderWidget(renderQuickLogWidget(data, widgetInfo.width));
}
