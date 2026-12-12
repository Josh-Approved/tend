/**
 * Edit one logged catch-up: how it happened, when, and the note, or delete it.
 * A log is one tap, so it has to be just as easy to fix. Nothing changes until
 * Done; going back leaves the entry as it was.
 */

import React, { useEffect, useState } from 'react';
import { Text, TextInput, ScrollView, View } from 'react-native';
import { DAY_MS, INTERACTION_KINDS, startOfDay, type Interaction, type InteractionKind } from '../data/person';
import { DrilldownSheet } from './DrilldownSheet';
import { HeaderDoneButton } from './ScreenHeader';
import { OptionChips } from './OptionChips';
import { Stepper } from './Stepper';
import { DeleteEntryButton } from './DeleteEntryButton';
import { makeEditStyles } from './editSheetStyles';
import { t, formatDate } from '../i18n';
import { useTheme, space } from '../theme';

const KIND_KEY: Record<InteractionKind, string> = {
  call: 'person.logKindCall',
  text: 'person.logKindText',
  inPerson: 'person.logKindInPerson',
  other: 'person.logKindOther',
};
export const kindLabel = (k: InteractionKind): string => t(KIND_KEY[k]);

/** Quick answers to "when was it?", in days ago. The stepper covers the rest. */
const QUICK_DAYS = [0, 1, 7, 14, 30] as const;

/** Noon `n` calendar days before today. */
function daysAgo(n: number): number {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12).getTime();
}

type Props = {
  visible: boolean;
  entry: Interaction | null;
  onClose: () => void;
  onSave: (patch: { kind: InteractionKind; at: number; note: string }) => void;
  onDelete: () => void;
};

export function InteractionSheet({ visible, entry, onClose, onSave, onDelete }: Props) {
  const { c } = useTheme();
  const s = makeEditStyles(c);
  const [kind, setKind] = useState<InteractionKind>('call');
  const [at, setAt] = useState(Date.now());
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!visible || !entry) return;
    setKind(entry.kind);
    setAt(entry.at);
    setNote(entry.note ?? '');
  }, [visible, entry]);

  const ago = Math.round((startOfDay(Date.now()) - startOfDay(at)) / DAY_MS);
  // Back on the original day, keep the original time of day.
  const setAgo = (n: number) => {
    const next = daysAgo(Math.max(0, n));
    setAt(entry && startOfDay(entry.at) === startOfDay(next) ? entry.at : Math.min(next, Date.now()));
  };

  return (
    <DrilldownSheet
      visible={visible}
      title={t('edit.catchUpTitle')}
      onClose={onClose}
      right={
        <HeaderDoneButton
          onPress={() => {
            onSave({ kind, at, note });
            onClose();
          }}
        />
      }
    >
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <Text style={s.label} accessibilityRole="header">{t('edit.how')}</Text>
        <OptionChips
          options={INTERACTION_KINDS.map((k) => ({ key: k, label: kindLabel(k) }))}
          selectedKey={kind}
          onPick={(k) => setKind(k as InteractionKind)}
        />

        <Text style={s.label} accessibilityRole="header">{t('edit.note')}</Text>
        <TextInput
          style={[s.input, s.multiline]}
          value={note}
          onChangeText={setNote}
          placeholder={t('person.logNotePlaceholder')}
          placeholderTextColor={c.fgMuted}
          accessibilityLabel={t('edit.note')}
          multiline
          textAlignVertical="top"
        />

        <Text style={s.label} accessibilityRole="header">{t('edit.when')}</Text>
        <OptionChips
          options={QUICK_DAYS.map((n) => ({ key: String(n), label: t(`edit.ago${n}`) }))}
          selectedKey={String(ago)}
          onPick={(n) => setAgo(Number(n))}
        />
        <View style={{ alignItems: 'center', paddingTop: space.s5 }}>
          <Stepper
            label={t('edit.when')}
            text={formatDate(at, { year: 'numeric', month: 'short', day: 'numeric' })}
            lessLabel={t('edit.dayEarlier')}
            moreLabel={t('edit.dayLater')}
            onLess={() => setAgo(ago + 1)}
            onMore={ago > 0 ? () => setAgo(ago - 1) : undefined}
          />
        </View>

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
