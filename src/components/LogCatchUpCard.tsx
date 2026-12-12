/**
 * Log a catch-up, and the ones already logged. The one thing you DO on a
 * person's page, so it sits in its own card apart from what you know about them.
 * Each logged catch-up is a row that opens its editor; older ones are a tap away,
 * so none of them is ever stuck.
 */

import React, { useState } from 'react';
import { View, Text, Pressable, TextInput, Keyboard } from 'react-native';
import { Check, ChevronRight } from 'lucide-react-native';
import { usePeopleStore } from '../store/people';
import {
  daysSinceContact,
  sortedInteractions,
  INTERACTION_KINDS,
  type InteractionKind,
  type Person,
} from '../data/person';
import { kindLabel } from './InteractionSheet';
import { t, formatDate } from '../i18n';
import { useTheme } from '../theme';
import { makeStyles } from '../screens/personDetailStyles';

/** How many catch-ups show before "Show all". */
const HISTORY_PREVIEW = 6;

/** "Dec 12", with the year only when it isn't this one. */
function historyDate(at: number): string {
  const sameYear = new Date(at).getFullYear() === new Date().getFullYear();
  return formatDate(at, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: '2-digit' }) });
}

type Props = {
  person: Person;
  /** Open the editor for one logged catch-up. */
  onEdit: (interactionId: string) => void;
};

export function LogCatchUpCard({ person, onEdit }: Props) {
  const { c } = useTheme();
  const s = makeStyles(c);
  const logContact = usePeopleStore((st) => st.logContact);
  const [logKind, setLogKind] = useState<InteractionKind>('call');
  const [logNote, setLogNote] = useState('');
  const [showAll, setShowAll] = useState(false);

  const since = daysSinceContact(person, Date.now());
  const statusText =
    person.lastContactedAt == null
      ? t('person.lastReachedNever')
      : since === 0
        ? t('person.lastReachedToday')
        : t('person.lastReachedDays', { days: since });

  const allHistory = sortedInteractions(person);
  const history = showAll ? allHistory : allHistory.slice(0, HISTORY_PREVIEW);

  const onLog = () => {
    logContact(person.id, logKind, logNote);
    setLogNote('');
    // Logging is the end of the thought: give the screen back.
    Keyboard.dismiss();
  };

  return (
    <View style={s.actionCard}>
      <View style={s.chips}>
        {INTERACTION_KINDS.map((k) => {
          const selected = logKind === k;
          return (
            <Pressable
              key={k}
              onPress={() => setLogKind(k)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={kindLabel(k)}
              style={({ pressed }) => [s.chip, selected && s.chipOn, pressed && s.pressed]}
            >
              <Text style={[s.chipText, selected && s.chipTextOn]}>{kindLabel(k)}</Text>
            </Pressable>
          );
        })}
      </View>
      <TextInput
        style={[s.input, s.logNote]}
        value={logNote}
        onChangeText={setLogNote}
        placeholder={t('person.logNotePlaceholder')}
        placeholderTextColor={c.fgMuted}
        accessibilityLabel={t('person.logNotePlaceholder')}
        multiline
        textAlignVertical="top"
      />
      <Pressable
        onPress={onLog}
        accessibilityRole="button"
        accessibilityLabel={t('person.reachedOut')}
        style={({ pressed }) => [s.primaryBtn, pressed && s.pressed]}
      >
        <Check size={18} color={c.inkButtonText} strokeWidth={2.5} />
        <Text style={s.primaryBtnText}>{t('person.reachedOut')}</Text>
      </Pressable>
      <Text style={s.status}>{statusText}</Text>

      {/* Recent catch-ups — history of the action, kept with it */}
      {history.length > 0 && (
        <>
          <Text style={s.historyLabel}>{t('person.historyLabel')}</Text>
          {history.map((i) => {
            const what = `${kindLabel(i.kind)}${i.note ? ` · ${i.note}` : ''}`;
            return (
              <Pressable
                key={i.id}
                onPress={() => onEdit(i.id)}
                accessibilityRole="button"
                accessibilityLabel={`${historyDate(i.at)} ${what}`}
                accessibilityHint={t('edit.rowHint')}
                style={({ pressed }) => [s.historyRow, pressed && s.pressed]}
              >
                <Text style={s.historyDate}>{historyDate(i.at)}</Text>
                <Text style={s.historyText}>{what}</Text>
                <ChevronRight size={16} color={c.fgMuted} strokeWidth={1.5} />
              </Pressable>
            );
          })}
          {!showAll && allHistory.length > HISTORY_PREVIEW ? (
            <Pressable
              onPress={() => setShowAll(true)}
              accessibilityRole="button"
              accessibilityLabel={t('person.historyAll', { count: allHistory.length })}
              style={({ pressed }) => [s.historyMore, pressed && s.pressed]}
            >
              <Text style={s.historyMoreText}>{t('person.historyAll', { count: allHistory.length })}</Text>
            </Pressable>
          ) : null}
        </>
      )}
    </View>
  );
}
