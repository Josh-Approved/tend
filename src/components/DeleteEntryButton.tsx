/** The delete at the bottom of every entry editor: a plain, readable button with
 *  a confirm, identical on both platforms. */

import React from 'react';
import { Alert, Pressable, StyleSheet, Text } from 'react-native';
import { t } from '../i18n';
import { useTheme, fontFamily, space, target, type as ty, hairline, radius } from '../theme';

export function DeleteEntryButton({ onDelete }: { onDelete: () => void }) {
  const { c } = useTheme();
  const confirm = () =>
    Alert.alert(t('edit.deleteTitle'), t('edit.deleteBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.delete'), style: 'destructive', onPress: onDelete },
    ]);
  return (
    <Pressable
      onPress={confirm}
      accessibilityRole="button"
      accessibilityLabel={t('common.delete')}
      style={({ pressed }) => [s.btn, { borderColor: c.hairlineStrong }, pressed && s.pressed]}
    >
      <Text style={[s.text, { color: c.danger }]}>{t('common.delete')}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  pressed: { opacity: 0.6 },
  btn: {
    marginTop: space.s8,
    minHeight: target.min,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: hairline,
  },
  text: { ...ty.base, fontFamily: fontFamily.sans },
});
