/**
 * Likes / dislikes / gift ideas spoke: the list, and an add row with its kind
 * picker. Every saved item is a row that opens its editor (reword, refile,
 * delete). The kind chips are fine inline HERE: three options, one row, and
 * they're this sheet's single question.
 */

import React, { useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, Keyboard, StyleSheet } from 'react-native';
import { Plus, ChevronRight } from 'lucide-react-native';
import { type Preference, type PreferenceKind } from '../data/person';
import { DrilldownSheet } from './DrilldownSheet';
import { OptionChips } from './OptionChips';
import { PrefEditSheet, PREF_KINDS, prefKindLabel } from './PrefEditSheet';
import { makeEditStyles } from './editSheetStyles';
import { t } from '../i18n';
import { useTheme, fontFamily, space, type as ty } from '../theme';

type Props = {
  visible: boolean;
  preferences: Preference[];
  onClose: () => void;
  onAdd: (kind: PreferenceKind, text: string) => void;
  onUpdate: (id: string, patch: { kind: PreferenceKind; text: string }) => void;
  onRemove: (id: string) => void;
};

export function PrefsSheet({ visible, preferences, onClose, onAdd, onUpdate, onRemove }: Props) {
  const { c } = useTheme();
  const s = makeEditStyles(c);
  const [kind, setKind] = useState<PreferenceKind>('like');
  const [text, setText] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = preferences.find((p) => p.id === editingId) ?? null;

  const add = () => {
    if (!text.trim()) return;
    onAdd(kind, text);
    setText('');
    Keyboard.dismiss();
  };

  return (
    <>
      <DrilldownSheet visible={visible} title={t('person.prefsLabel')} onClose={onClose} covered={editing != null}>
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          {preferences.map((pref) => (
            <Pressable
              key={pref.id}
              onPress={() => setEditingId(pref.id)}
              accessibilityRole="button"
              accessibilityLabel={`${prefKindLabel(pref.kind)} ${pref.text}`}
              accessibilityHint={t('edit.rowHint')}
              style={({ pressed }) => [s.entryRow, pressed && s.pressed]}
            >
              <Text style={[local.tag, { color: c.appAccent }]}>{prefKindLabel(pref.kind)}</Text>
              <Text style={[s.entryText, s.flex1]}>{pref.text}</Text>
              <ChevronRight size={18} color={c.fgMuted} strokeWidth={1.5} />
            </Pressable>
          ))}

          <View style={local.kinds}>
            <OptionChips
              options={PREF_KINDS.map((k) => ({ key: k, label: prefKindLabel(k) }))}
              selectedKey={kind}
              onPick={(k) => setKind(k as PreferenceKind)}
            />
          </View>
          <View style={s.row}>
            <TextInput
              style={[s.input, s.flex1]}
              value={text}
              onChangeText={setText}
              onSubmitEditing={add}
              placeholder={t('person.prefPlaceholder')}
              placeholderTextColor={c.fgMuted}
              accessibilityLabel={t('person.prefPlaceholder')}
              returnKeyType="done"
            />
            <Pressable
              onPress={add}
              disabled={!text.trim()}
              accessibilityRole="button"
              accessibilityLabel={t('person.addPref')}
              style={({ pressed }) => [s.addBtn, pressed && s.pressed, !text.trim() && s.disabled]}
            >
              <Plus size={20} color={c.inkButtonText} strokeWidth={2} />
            </Pressable>
          </View>
        </ScrollView>
      </DrilldownSheet>

      <PrefEditSheet
        visible={visible && editing != null}
        entry={editing}
        onClose={() => setEditingId(null)}
        onSave={(patch) => editing && onUpdate(editing.id, patch)}
        onDelete={() => editing && onRemove(editing.id)}
      />
    </>
  );
}

const local = StyleSheet.create({
  tag: { ...ty.xs, fontFamily: fontFamily.sansSemibold, textTransform: 'uppercase', letterSpacing: 0.5 },
  kinds: { paddingTop: space.s6, paddingBottom: space.s3 },
});
