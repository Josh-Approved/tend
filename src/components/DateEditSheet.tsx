/** Edit one saved date: its name, the day, its reminder, or delete it. A
 *  birthday keeps its name (it's a first-class field). Nothing changes until
 *  Done. */

import React, { useEffect, useState } from 'react';
import { Text, TextInput, ScrollView, View } from 'react-native';
import { isBirthday, isRealMonthDay, type ImportantDate } from '../data/person';
import type { DateReminderRule } from '../data/dateReminder';
import { DrilldownSheet } from './DrilldownSheet';
import { HeaderDoneButton } from './ScreenHeader';
import { OptionChips } from './OptionChips';
import { DateReminderFields, dateReminderSummary } from './DateReminderFields';
import { DeleteEntryButton } from './DeleteEntryButton';
import { makeEditStyles } from './editSheetStyles';
import { t, formatDate } from '../i18n';
import { useTheme, space } from '../theme';

export function formatMonthDay(month: number, day: number): string {
  // 2000 is a leap year, so Feb 29 reads as Feb 29.
  return formatDate(new Date(2000, month - 1, day), { month: 'short', day: 'numeric' });
}

export type DatePatch = Pick<ImportantDate, 'label' | 'month' | 'day' | 'reminder'>;
type Mode = 'same' | 'own' | 'off';

type Props = {
  visible: boolean;
  entry: ImportantDate | null;
  /** The app-wide timing, shown as what "same as the rest" means. */
  appRule: DateReminderRule;
  onClose: () => void;
  onSave: (patch: DatePatch) => void;
  onDelete: () => void;
};

export function DateEditSheet({ visible, entry, appRule, onClose, onSave, onDelete }: Props) {
  const { c } = useTheme();
  const s = makeEditStyles(c);
  const [label, setLabel] = useState('');
  const [month, setMonth] = useState('');
  const [day, setDay] = useState('');
  const [mode, setMode] = useState<Mode>('same');
  const [own, setOwn] = useState<DateReminderRule>(appRule);

  useEffect(() => {
    if (!visible || !entry) return;
    setLabel(entry.label);
    setMonth(String(entry.month));
    setDay(String(entry.day));
    setMode(entry.reminder == null ? 'same' : entry.reminder === 'off' ? 'off' : 'own');
    setOwn(entry.reminder && entry.reminder !== 'off' ? entry.reminder : appRule);
    // appRule only seeds a draft; a change to it mid-edit must not wipe one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, entry]);

  const birthday = entry != null && isBirthday(entry);
  const m = parseInt(month, 10);
  const d = parseInt(day, 10);
  const valid = isRealMonthDay(m, d) && (birthday || label.trim().length > 0);

  const save = () => {
    if (!valid || !entry) return;
    onSave({
      label: birthday ? entry.label : label,
      month: m,
      day: d,
      reminder: mode === 'same' ? undefined : mode === 'off' ? 'off' : own,
    });
    onClose();
  };

  return (
    <DrilldownSheet
      visible={visible}
      title={birthday ? t('person.birthdayLabel') : t('edit.dateTitle')}
      onClose={onClose}
      right={<HeaderDoneButton onPress={save} disabled={!valid} />}
    >
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {birthday ? null : (
          <>
            <Text style={s.label} accessibilityRole="header">{t('edit.name')}</Text>
            <TextInput
              style={s.input}
              value={label}
              onChangeText={setLabel}
              placeholder={t('person.dateLabelPlaceholder')}
              placeholderTextColor={c.fgMuted}
              accessibilityLabel={t('edit.name')}
              returnKeyType="done"
            />
          </>
        )}
        <Text style={s.label} accessibilityRole="header">{t('edit.when')}</Text>
        <View style={s.row}>
          <TextInput
            style={[s.input, s.numInput]}
            value={month}
            onChangeText={setMonth}
            placeholder={t('person.monthPlaceholder')}
            placeholderTextColor={c.fgMuted}
            accessibilityLabel={t('person.monthPlaceholder')}
            keyboardType="number-pad"
            maxLength={2}
            selectTextOnFocus
          />
          <TextInput
            style={[s.input, s.numInput]}
            value={day}
            onChangeText={setDay}
            placeholder={t('person.dayPlaceholder')}
            placeholderTextColor={c.fgMuted}
            accessibilityLabel={t('person.dayPlaceholder')}
            keyboardType="number-pad"
            maxLength={2}
            selectTextOnFocus
          />
          {/* Spelled out, so 8 / 9 can't be read the wrong way round. */}
          {isRealMonthDay(m, d) ? <Text style={[s.entrySub, { paddingLeft: space.s2 }]}>{formatMonthDay(m, d)}</Text> : null}
        </View>

        <Text style={s.label} accessibilityRole="header">{t('edit.reminder')}</Text>
        <OptionChips
          options={[
            { key: 'same', label: t('edit.reminderSame') },
            { key: 'own', label: t('edit.reminderOwn') },
            { key: 'off', label: t('edit.reminderOff') },
          ]}
          selectedKey={mode}
          onPick={(k) => setMode(k as Mode)}
        />
        {mode === 'same' ? <Text style={s.hintBelow}>{dateReminderSummary(appRule)}</Text> : null}
        {mode === 'own' ? <DateReminderFields value={own} onChange={setOwn} /> : null}

        <DeleteEntryButton
          onDelete={() => {
            onDelete();
            onClose();
          }}
        />
      </ScrollView>
    </DrilldownSheet>
  );
}
