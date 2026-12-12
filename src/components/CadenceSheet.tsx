/**
 * Cadence spoke: how often to reach out. The common answers are one tap and
 * return at once. "Custom" opens the rest in place, the way a calendar's repeat
 * does: every N days / weeks / months / years, on chosen weekdays or a day of
 * the month, with the actual next date spelled out before anything is saved.
 */

import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet } from 'react-native';
import {
  CADENCE_PRESETS,
  CADENCE_UNITS,
  MAX_EVERY,
  UNIT_DAYS,
  cleanRule,
  dueAfter,
  toCadence,
  type CadenceRule,
  type CadenceUnit,
} from '../data/cadence';
import { startOfDay } from '../data/person';
import { atHour } from '../data/reminderPlan';
import { DrilldownSheet } from './DrilldownSheet';
import { HeaderDoneButton } from './ScreenHeader';
import { OptionChips } from './OptionChips';
import { Stepper } from './Stepper';
import { useNotifyHour } from './NotifyTimeSetting';
import { makeEditStyles } from './editSheetStyles';
import { t, formatDate } from '../i18n';
import { useTheme, fontFamily, space, target, type as ty, radius, type Colors } from '../theme';

export interface Cadence {
  days: number | null;
  rule?: CadenceRule;
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0]; // Monday first; 0 is Sunday
/** 7 January 2001 was a Sunday, so +d lands on weekday d. */
const weekdayName = (d: number, width: 'short' | 'long') =>
  formatDate(new Date(2001, 0, 7 + d, 12), { weekday: width });

/** "Every 3 weeks", "Every week · Sun, Wed", "Every 2 months · day 15". */
export function cadenceLabel({ days, rule }: Cadence): string {
  if (!rule) {
    const preset = CADENCE_PRESETS.find((p) => p.days === days);
    if (preset) return t(`cadence.${preset.key}`);
    return t('cadence.everyN.day', { count: days ?? 0 }); // an imported odd number
  }
  const base = rule.every === 1 ? t(`cadence.every1.${rule.unit}`) : t(`cadence.everyN.${rule.unit}`, { count: rule.every });
  if (rule.weekdays?.length) {
    const picked = WEEKDAYS.filter((d) => rule.weekdays!.includes(d));
    return `${base} · ${picked.map((d) => weekdayName(d, 'short')).join(', ')}`;
  }
  if (rule.monthDay != null) return `${base} · ${t('cadence.onDay', { day: rule.monthDay })}`;
  return base;
}

/** A starting point for "Custom" that matches what's already set. */
function draftFrom({ days, rule }: Cadence): CadenceRule {
  if (rule) return rule;
  const unit = [...CADENCE_UNITS].reverse().find((u) => days != null && days % UNIT_DAYS[u] === 0);
  return unit && days ? { every: Math.min(MAX_EVERY, days / UNIT_DAYS[unit]), unit } : { every: 3, unit: 'week' };
}

type Props = {
  visible: boolean;
  value: Cadence;
  /** When the clock started: last in touch, or when they were added. */
  since: number;
  onClose: () => void;
  onPick: (next: Cadence) => void;
};

export function CadenceSheet({ visible, value, since, onClose, onPick }: Props) {
  const { c } = useTheme();
  const s = makeEditStyles(c);
  const local = makeStyles(c);
  const preset = value.rule ? undefined : CADENCE_PRESETS.find((p) => p.days === value.days);
  const [customOpen, setCustomOpen] = useState(false);
  const [notifyHour] = useNotifyHour();
  const [draft, setDraft] = useState<CadenceRule>(() => draftFrom(value));

  useEffect(() => {
    if (!visible) return;
    setCustomOpen(!preset);
    setDraft(draftFrom(value));
    // Seed once per opening; the draft is the user's from then on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const change = (patch: Partial<CadenceRule>) => setDraft((d) => ({ ...d, ...patch }));
  const setEvery = (n: number) => change({ every: Math.min(MAX_EVERY, Math.max(1, n)) });
  const setMonthDay = (n: number) => change({ monthDay: Math.min(31, Math.max(1, n)) });
  const toggleWeekday = (d: number) => {
    const now = draft.weekdays ?? [];
    change({ weekdays: now.includes(d) ? now.filter((x) => x !== d) : [...now, d] });
  };

  const rule = cleanRule(draft)!;
  const next = toCadence(rule);
  const nextDue = Math.max(startOfDay(dueAfter(since, next.days, next.rule)), startOfDay(Date.now()));

  const done = () => {
    onPick(next);
    onClose();
  };

  return (
    <DrilldownSheet
      visible={visible}
      title={t('person.cadenceLabel')}
      onClose={onClose}
      right={customOpen ? <HeaderDoneButton onPress={done} /> : undefined}
    >
      <ScrollView contentContainerStyle={[s.body, local.top]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <OptionChips
          options={[
            ...CADENCE_PRESETS.map((p) => ({ key: p.key, label: t(`cadence.${p.key}`) })),
            { key: 'custom', label: t('edit.custom') },
          ]}
          selectedKey={customOpen ? 'custom' : preset?.key ?? 'custom'}
          onPick={(key) => {
            if (key === 'custom') {
              setCustomOpen(true);
              return;
            }
            onPick({ days: CADENCE_PRESETS.find((p) => p.key === key)!.days });
            onClose();
          }}
        />

        {customOpen ? (
          <>
            <Text style={s.label} accessibilityRole="header">{t('cadence.every')}</Text>
            <Stepper
              label={t('cadence.every')}
              text={String(draft.every)}
              onLess={draft.every > 1 ? () => setEvery(draft.every - 1) : undefined}
              onMore={draft.every < MAX_EVERY ? () => setEvery(draft.every + 1) : undefined}
              onType={setEvery}
            />
            <View style={local.units}>
              <OptionChips
                options={CADENCE_UNITS.map((u) => ({ key: u, label: t(`cadence.unit.${u}`) }))}
                selectedKey={draft.unit}
                onPick={(u) => change({ unit: u as CadenceUnit })}
              />
            </View>

            {draft.unit === 'week' ? (
              <>
                <Text style={s.label} accessibilityRole="header">{t('cadence.on')}</Text>
                <Text style={s.hint}>{t('cadence.weekdaysHint')}</Text>
                <View style={local.weekdays}>
                  {WEEKDAYS.map((d) => {
                    const on = draft.weekdays?.includes(d) ?? false;
                    return (
                      <Pressable
                        key={d}
                        onPress={() => toggleWeekday(d)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        accessibilityLabel={weekdayName(d, 'short')}
                        accessibilityHint={weekdayName(d, 'long')}
                        style={({ pressed }) => [local.weekday, on && local.weekdayOn, pressed && s.pressed]}
                      >
                        <Text style={[local.weekdayText, on && local.weekdayTextOn]}>{weekdayName(d, 'short')}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : null}

            {draft.unit === 'month' ? (
              <>
                <Text style={s.label} accessibilityRole="header">{t('cadence.on')}</Text>
                <OptionChips
                  options={[
                    { key: 'any', label: t('cadence.anyDay') },
                    { key: 'set', label: t('cadence.setDay') },
                  ]}
                  selectedKey={draft.monthDay == null ? 'any' : 'set'}
                  onPick={(k) => change({ monthDay: k === 'any' ? undefined : draft.monthDay ?? new Date().getDate() })}
                />
                {draft.monthDay != null ? (
                  <View style={local.units}>
                    <Stepper
                      label={t('cadence.setDay')}
                      text={String(draft.monthDay)}
                      onLess={draft.monthDay > 1 ? () => setMonthDay(draft.monthDay! - 1) : undefined}
                      onMore={draft.monthDay < 31 ? () => setMonthDay(draft.monthDay! + 1) : undefined}
                      onType={setMonthDay}
                    />
                  </View>
                ) : null}
              </>
            ) : null}

            <Text style={s.preview}>{cadenceLabel(next)}</Text>
            <Text style={s.entrySub}>
              {t('cadence.next', {
                date: formatDate(atHour(nextDue, notifyHour), {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                }),
              })}
            </Text>
          </>
        ) : null}
      </ScrollView>
    </DrilldownSheet>
  );
}

function makeStyles(c: Colors) {
  return StyleSheet.create({
    top: { paddingTop: space.s5 },
    units: { paddingTop: space.s4 },
    weekdays: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s2 },
    weekday: {
      minWidth: target.min,
      minHeight: target.min,
      paddingHorizontal: space.s3,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill,
      backgroundColor: c.bgSubtle,
    },
    weekdayOn: { backgroundColor: c.inkButton },
    weekdayText: { ...ty.sm, fontFamily: fontFamily.sans, color: c.fg },
    weekdayTextOn: { color: c.inkButtonText, fontFamily: fontFamily.sansSemibold },
  });
}
