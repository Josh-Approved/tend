/** Edit one like, dislike or gift idea: reword it, refile it, or delete it.
 *  Opens over the list it belongs to; nothing changes until Done. */

import React, { useEffect, useState } from 'react';
import { Text, TextInput, ScrollView } from 'react-native';
import type { Preference, PreferenceKind } from '../data/person';
import { DrilldownSheet } from './DrilldownSheet';
import { HeaderDoneButton } from './ScreenHeader';
import { OptionChips } from './OptionChips';
import { DeleteEntryButton } from './DeleteEntryButton';
import { makeEditStyles } from './editSheetStyles';
import { t } from '../i18n';
import { useTheme } from '../theme';

export const PREF_KINDS: PreferenceKind[] = ['like', 'dislike', 'gift'];
export const prefKindLabel = (k: PreferenceKind): string => t(`person.${k}`);

type Props = {
  visible: boolean;
  entry: Preference | null;
  onClose: () => void;
  onSave: (patch: { kind: PreferenceKind; text: string }) => void;
  onDelete: () => void;
};

export function PrefEditSheet({ visible, entry, onClose, onSave, onDelete }: Props) {
  const { c } = useTheme();
  const s = makeEditStyles(c);
  const [kind, setKind] = useState<PreferenceKind>('like');
  const [text, setText] = useState('');

  useEffect(() => {
    if (!visible || !entry) return;
    setKind(entry.kind);
    setText(entry.text);
  }, [visible, entry]);

  const save = () => {
    if (!text.trim()) return;
    onSave({ kind, text });
    onClose();
  };

  return (
    <DrilldownSheet
      visible={visible}
      title={t('edit.prefTitle')}
      onClose={onClose}
      right={<HeaderDoneButton onPress={save} disabled={!text.trim()} />}
    >
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <Text style={s.label} accessibilityRole="header">{t('edit.kind')}</Text>
        <OptionChips
          options={PREF_KINDS.map((k) => ({ key: k, label: prefKindLabel(k) }))}
          selectedKey={kind}
          onPick={(k) => setKind(k as PreferenceKind)}
        />
        <Text style={s.label} accessibilityRole="header">{t('edit.note')}</Text>
        <TextInput
          style={s.input}
          value={text}
          onChangeText={setText}
          onSubmitEditing={save}
          placeholder={t('person.prefPlaceholder')}
          placeholderTextColor={c.fgMuted}
          accessibilityLabel={t('edit.note')}
          multiline
          textAlignVertical="top"
          submitBehavior="blurAndSubmit"
          returnKeyType="done"
        />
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
