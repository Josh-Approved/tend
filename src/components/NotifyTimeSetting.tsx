/**
 * App-wide notification-time setting: the one hour every reminder fires at
 * (per-person times would be flexibility nobody needs, and more knobs is not
 * more calm). Four common hours are one tap and return at once; any other hour
 * is on the stepper, which stays open while you dial it in.
 *
 * The row lives in the Settings scroll; the pane must be rendered by the SCREEN
 * at its root (design system § Hub-and-spoke drill-downs), so this module
 * exports the pieces — a state hook, the row value formatter, and the pane — and
 * SettingsScreen composes them. Picking an hour persists it and reschedules
 * everything immediately (never prompts).
 */

import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { atHour, DEFAULT_NOTIFY_HOUR } from '../data/reminderPlan';
import { getNotifyHour, setNotifyHour, NOTIFY_HOUR_PRESETS } from '../lib/reminderScheduler';
import { syncAppReminders } from '../lib/reminderAdapter';
import { usePeopleStore } from '../store/people';
import { DrilldownSheet } from './DrilldownSheet';
import { OptionChips } from './OptionChips';
import { Stepper } from './Stepper';
import { makeEditStyles } from './editSheetStyles';
import { t, formatDate } from '../i18n';
import { useTheme, space, boundedContent } from '../theme';

/** The hour rendered in the device's own clock convention (12h / 24h). */
export function hourText(hour: number): string {
  return formatDate(atHour(Date.now(), hour), { hour: 'numeric', minute: '2-digit' });
}

/** Current notify hour + a picker that persists and reschedules. Read again when
 *  `revision` changes (a restored backup can bring the setting with it). */
export function useNotifyHour(revision = 0): [number, (h: number) => void] {
  const [hour, setHour] = useState<number>(DEFAULT_NOTIFY_HOUR);

  useEffect(() => {
    getNotifyHour()
      .then(setHour)
      .catch(() => {});
  }, [revision]);

  const pick = (next: number) => {
    setHour(next);
    setNotifyHour(next)
      .then(() => syncAppReminders(usePeopleStore.getState().people))
      .catch(() => {});
  };

  return [hour, pick];
}

type PaneProps = {
  visible: boolean;
  hour: number;
  onClose: () => void;
  onPick: (hour: number) => void;
};

export function NotifyTimePane({ visible, hour, onClose, onPick }: PaneProps) {
  const { c } = useTheme();
  const es = makeEditStyles(c);
  return (
    <DrilldownSheet visible={visible} title={t('settings.notifyTime')} onClose={onClose}>
      <View style={s.body}>
        <OptionChips
          options={NOTIFY_HOUR_PRESETS.map((h) => ({ key: String(h), label: hourText(h) }))}
          selectedKey={String(hour)}
          onPick={(k) => {
            onPick(Number(k));
            onClose();
          }}
        />
        <Text style={es.label} accessibilityRole="header">{t('edit.custom')}</Text>
        <Stepper
          label={t('settings.notifyTime')}
          text={hourText(hour)}
          lessLabel={t('edit.hourEarlier')}
          moreLabel={t('edit.hourLater')}
          onLess={() => onPick((hour + 23) % 24)}
          onMore={() => onPick((hour + 1) % 24)}
        />
      </View>
    </DrilldownSheet>
  );
}

const s = StyleSheet.create({
  body: { ...boundedContent, paddingHorizontal: space.s6, paddingTop: space.s5 },
});
