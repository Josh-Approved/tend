/**
 * The two questions behind a date reminder: when is the first one, and does it
 * come again before the day? Home Upkeep's first-then-again timing, for dates.
 * Used for the app-wide default (Settings and the dates list) and for a single
 * date with its own timing, so both read identically.
 */

import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { REMINDER_LEAD_PRESETS } from '../data/reminderPlan';
import {
  MAX_LEAD_DAYS,
  cleanDateReminder,
  repeatPresetsFor,
  type DateReminderRule,
} from '../data/dateReminder';
import { OptionChips } from './OptionChips';
import { Stepper } from './Stepper';
import { makeEditStyles } from './editSheetStyles';
import { t } from '../i18n';
import { useTheme, space } from '../theme';

const isPreset = (lead: number) => (REMINDER_LEAD_PRESETS as readonly number[]).includes(lead);

function leadLabel(lead: number): string {
  return isPreset(lead) ? t(`dateTiming.lead${lead}`) : t('dateTiming.leadDays', { days: lead });
}
const repeatLabel = (r: number | null): string =>
  r == null ? t('dateTiming.repeatNever') : t(`dateTiming.repeat${r}`);

/** One-line receipt: "1 week early · Again on the day". */
export function dateReminderSummary(rule: DateReminderRule): string {
  return rule.repeatDays == null
    ? leadLabel(rule.leadDays)
    : t(`dateTiming.summary${rule.repeatDays}`, { lead: leadLabel(rule.leadDays) });
}

type Props = { value: DateReminderRule; onChange: (next: DateReminderRule) => void };

export function DateReminderFields({ value, onChange }: Props) {
  const { c } = useTheme();
  const s = makeEditStyles(c);
  const [customOpen, setCustomOpen] = useState(false);
  const custom = customOpen || !isPreset(value.leadDays);

  // Clamped through the same cleaner storage uses, so shortening the lead can't
  // leave behind a repeat that no longer fits inside it.
  const change = (patch: Partial<DateReminderRule>) => {
    const next = cleanDateReminder({ ...value, ...patch });
    if (next) onChange(next);
  };
  const setLead = (days: number) => change({ leadDays: Math.min(MAX_LEAD_DAYS, Math.max(1, days)) });

  return (
    <View>
      <Text style={s.label} accessibilityRole="header">{t('dateTiming.first')}</Text>
      <OptionChips
        options={[
          ...REMINDER_LEAD_PRESETS.map((d) => ({ key: String(d), label: leadLabel(d) })),
          { key: 'custom', label: t('edit.custom') },
        ]}
        selectedKey={custom ? 'custom' : String(value.leadDays)}
        onPick={(k) => {
          setCustomOpen(k === 'custom');
          if (k !== 'custom') change({ leadDays: Number(k) });
          else if (value.leadDays === 0) setLead(5);
        }}
      />
      {custom ? (
        <View style={[s.row, { paddingTop: space.s4, flexWrap: 'wrap' }]}>
          <Stepper
            label={t('dateTiming.daysEarly')}
            text={String(value.leadDays)}
            onLess={value.leadDays > 1 ? () => setLead(value.leadDays - 1) : undefined}
            onMore={value.leadDays < MAX_LEAD_DAYS ? () => setLead(value.leadDays + 1) : undefined}
            onType={setLead}
          />
          <Text style={s.entryText}>{t('dateTiming.daysEarly')}</Text>
        </View>
      ) : null}

      {value.leadDays > 0 ? (
        <>
          <Text style={s.label} accessibilityRole="header">{t('dateTiming.again')}</Text>
          <Text style={s.hint}>{t('dateTiming.againHint')}</Text>
          <OptionChips
            options={repeatPresetsFor(value.leadDays).map((r) => ({
              key: r == null ? 'never' : String(r),
              label: repeatLabel(r),
            }))}
            selectedKey={value.repeatDays == null ? 'never' : String(value.repeatDays)}
            onPick={(k) => change({ repeatDays: k === 'never' ? null : Number(k) })}
          />
        </>
      ) : null}
    </View>
  );
}
