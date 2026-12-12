/**
 * Important-dates spoke: a first-class Birthday pinned at the top (at most one
 * per person), then any other dates (anniversaries, the day you met…) with an
 * add form. Every saved date is a row that opens its editor, and the timing that
 * applies to all of them is one tap away right here, not only in Settings.
 */

import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, Keyboard } from 'react-native';
import { Plus, Check, ChevronRight } from 'lucide-react-native';
import { nextOccurrence, daysUntil, isBirthday, isRealMonthDay, type ImportantDate } from '../data/person';
import { getBirthdayRemindersEnabled } from '../lib/reminderAdapter';
import { DrilldownSheet } from './DrilldownSheet';
import { DrilldownRow } from './DrilldownRow';
import { DateEditSheet, formatMonthDay, type DatePatch } from './DateEditSheet';
import { DateReminderPane, useDateReminderRule } from './DateReminderSetting';
import { dateReminderSummary } from './DateReminderFields';
import { makeEditStyles } from './editSheetStyles';
import { t } from '../i18n';
import { useTheme, space } from '../theme';

/** "in 9d" / "today" for a stored month/day. */
function relativeSuffix(d: ImportantDate, now: number): string {
  const du = daysUntil(nextOccurrence(d, now), now);
  return du === 0 ? t('person.dateToday') : t('person.inDays', { days: du });
}

type Props = {
  visible: boolean;
  birthday?: ImportantDate;
  otherDates: ImportantDate[];
  onClose: () => void;
  onSetBirthday: (month: number, day: number) => void;
  onAdd: (label: string, month: number, day: number) => void;
  onUpdate: (id: string, patch: DatePatch) => void;
  onRemove: (id: string) => void;
};

export function DatesSheet({
  visible,
  birthday,
  otherDates,
  onClose,
  onSetBirthday,
  onAdd,
  onUpdate,
  onRemove,
}: Props) {
  const { c } = useTheme();
  const s = makeEditStyles(c);
  const now = Date.now();

  const [bMonth, setBMonth] = useState('');
  const [bDay, setBDay] = useState('');
  const [label, setLabel] = useState('');
  const [month, setMonth] = useState('');
  const [day, setDay] = useState('');

  const [rule, setRule] = useDateReminderRule();
  const [timingOpen, setTimingOpen] = useState(false);
  const [birthdaysOn, setBirthdaysOn] = useState(true);
  useEffect(() => {
    if (visible) getBirthdayRemindersEnabled().then(setBirthdaysOn).catch(() => {});
  }, [visible]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = [birthday, ...otherDates].find((d) => d?.id === editingId) ?? null;

  const bValid = isRealMonthDay(Number(bMonth || NaN), Number(bDay || NaN));
  const addValid = isRealMonthDay(Number(month || NaN), Number(day || NaN));

  const saveBirthday = () => {
    if (!bValid) return;
    onSetBirthday(Number(bMonth), Number(bDay));
    setBMonth('');
    setBDay('');
    // The number pad has no return key, so saving is the only way to close it.
    Keyboard.dismiss();
  };

  const add = () => {
    if (!addValid) return;
    onAdd(label.trim() || t('person.datesLabel'), Number(month), Number(day));
    setLabel('');
    setMonth('');
    setDay('');
    Keyboard.dismiss();
  };

  /** What will actually happen for this date, never just the default. */
  const reminderText = (d: ImportantDate): string => {
    if (isBirthday(d) && !birthdaysOn) return t('person.birthdayRemindersOff');
    if (d.reminder === 'off') return t('cadence.none');
    return t('edit.reminderLine', { when: dateReminderSummary(d.reminder ?? rule) });
  };

  const dateRow = (d: ImportantDate) => {
    const title = `${isBirthday(d) ? '' : `${d.label} · `}${formatMonthDay(d.month, d.day)} · ${relativeSuffix(d, now)}`;
    return (
      <Pressable
        key={d.id}
        onPress={() => setEditingId(d.id)}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${reminderText(d)}`}
        accessibilityHint={t('edit.rowHint')}
        style={({ pressed }) => [s.entryRow, pressed && s.pressed]}
      >
        <View style={s.entryMain}>
          <Text style={s.entryText}>{title}</Text>
          <Text style={s.entrySub}>{reminderText(d)}</Text>
        </View>
        <ChevronRight size={18} color={c.fgMuted} strokeWidth={1.5} />
      </Pressable>
    );
  };

  const numField = (value: string, set: (v: string) => void, placeholder: string, name: string) => (
    <TextInput
      style={[s.input, s.numInput]}
      value={value}
      onChangeText={set}
      placeholder={placeholder}
      placeholderTextColor={c.fgMuted}
      accessibilityLabel={name}
      keyboardType="number-pad"
      maxLength={2}
    />
  );

  return (
    <>
      <DrilldownSheet
        visible={visible}
        title={t('person.datesLabel')}
        onClose={onClose}
        covered={editing != null || timingOpen}
      >
        <ScrollView
          contentContainerStyle={s.body}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
        >
          <Text style={s.label} accessibilityRole="header">{t('person.birthdayLabel')}</Text>
          {birthday ? (
            dateRow(birthday)
          ) : (
            <View style={s.row}>
              {numField(bMonth, setBMonth, t('person.monthPlaceholder'), `${t('person.birthdayLabel')} ${t('person.monthPlaceholder')}`)}
              {numField(bDay, setBDay, t('person.dayPlaceholder'), `${t('person.birthdayLabel')} ${t('person.dayPlaceholder')}`)}
              <Pressable
                onPress={saveBirthday}
                disabled={!bValid}
                accessibilityRole="button"
                accessibilityLabel={t('common.save')}
                style={({ pressed }) => [s.addBtn, pressed && s.pressed, !bValid && s.disabled]}
              >
                <Check size={20} color={c.inkButtonText} strokeWidth={2.5} />
              </Pressable>
            </View>
          )}

          <Text style={s.label} accessibilityRole="header">{t('person.otherDatesLabel')}</Text>
          {otherDates.map(dateRow)}
          <View style={[s.row, otherDates.length > 0 && { marginTop: space.s4 }]}>
            <TextInput
              style={[s.input, s.flex1]}
              value={label}
              onChangeText={setLabel}
              placeholder={t('person.dateLabelPlaceholder')}
              placeholderTextColor={c.fgMuted}
              accessibilityLabel={t('person.dateLabelPlaceholder')}
              returnKeyType="done"
            />
            {numField(month, setMonth, t('person.monthPlaceholder'), t('person.monthPlaceholder'))}
            {numField(day, setDay, t('person.dayPlaceholder'), t('person.dayPlaceholder'))}
            <Pressable
              onPress={add}
              disabled={!addValid}
              accessibilityRole="button"
              accessibilityLabel={t('person.addDate')}
              style={({ pressed }) => [s.addBtn, pressed && s.pressed, !addValid && s.disabled]}
            >
              <Plus size={20} color={c.inkButtonText} strokeWidth={2} />
            </Pressable>
          </View>

          <Text style={s.label} accessibilityRole="header">{t('settings.reminders')}</Text>
          <DrilldownRow
            label={t('person.allDatesTiming')}
            value={dateReminderSummary(rule)}
            onPress={() => setTimingOpen(true)}
          />
          <Text style={s.hintBelow}>{t('person.datesHint')}</Text>
        </ScrollView>
      </DrilldownSheet>

      <DateEditSheet
        visible={visible && editing != null}
        entry={editing}
        appRule={rule}
        onClose={() => setEditingId(null)}
        onSave={(patch) => editing && onUpdate(editing.id, patch)}
        onDelete={() => editing && onRemove(editing.id)}
      />
      <DateReminderPane
        visible={visible && timingOpen}
        rule={rule}
        onClose={() => setTimingOpen(false)}
        onChange={setRule}
      />
    </>
  );
}
