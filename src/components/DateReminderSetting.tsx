/**
 * The app-wide timing for birthday and important-date reminders. One setting
 * with two doors: the Settings screen, and the dates list itself, so nobody is
 * told about a setting and then sent off to find it. Changes apply at once and
 * reschedule everything (never prompts).
 */

import React, { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { DEFAULT_DATE_REMINDER, type DateReminderRule } from '../data/dateReminder';
import { getDateReminderRule, setDateReminderRule, syncAppReminders } from '../lib/reminderAdapter';
import { usePeopleStore } from '../store/people';
import { DrilldownSheet } from './DrilldownSheet';
import { DateReminderFields } from './DateReminderFields';
import { makeEditStyles } from './editSheetStyles';
import { t } from '../i18n';
import { useTheme, space } from '../theme';

/** The stored rule + a setter that persists and reschedules. */
export function useDateReminderRule(revision = 0): [DateReminderRule, (next: DateReminderRule) => void] {
  const [rule, setRule] = useState<DateReminderRule>(DEFAULT_DATE_REMINDER);
  useEffect(() => {
    let alive = true;
    getDateReminderRule()
      .then((r) => {
        if (alive) setRule(r);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [revision]);
  const change = (next: DateReminderRule) => {
    setRule(next);
    setDateReminderRule(next)
      .then(() => syncAppReminders(usePeopleStore.getState().people))
      .catch(() => {});
  };
  return [rule, change];
}

type Props = {
  visible: boolean;
  rule: DateReminderRule;
  onClose: () => void;
  onChange: (next: DateReminderRule) => void;
};

export function DateReminderPane({ visible, rule, onClose, onChange }: Props) {
  const { c } = useTheme();
  const s = makeEditStyles(c);
  return (
    <DrilldownSheet visible={visible} title={t('settings.dateReminders')} onClose={onClose}>
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <DateReminderFields value={rule} onChange={onChange} />
        <Text style={[s.hintBelow, { paddingTop: space.s6 }]}>{t('dateTiming.perDateHint')}</Text>
      </ScrollView>
    </DrilldownSheet>
  );
}
