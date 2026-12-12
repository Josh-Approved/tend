/**
 * One-field text spoke: a focused editor for a single prose field about a
 * person (how you met, notes). It saves as you type, so back keeps everything
 * too, but Done is there because a screen with a keyboard up needs a visible way
 * to say "finished" (Josh, 2026-12-12).
 *
 * Both fields wrap, since people write sentences in them. `oneParagraph` also
 * turns the keyboard's return key into Done, for a field that never needs a
 * line break; without it, return starts a new line as it should in notes.
 */

import React from 'react';
import { TextInput, ScrollView, StyleSheet } from 'react-native';
import { DrilldownSheet } from './DrilldownSheet';
import { HeaderDoneButton } from './ScreenHeader';
import {
  useTheme,
  fontFamily,
  space,
  target,
  type as ty,
  radius,
  boundedContent,
  type Colors,
} from '../theme';

type Props = {
  visible: boolean;
  title: string;
  value: string;
  placeholder: string;
  oneParagraph?: boolean;
  onClose: () => void;
  onChange: (value: string) => void;
};

export function PersonTextSheet({
  visible,
  title,
  value,
  placeholder,
  oneParagraph,
  onClose,
  onChange,
}: Props) {
  const { c } = useTheme();
  const s = makeStyles(c);
  return (
    <DrilldownSheet
      visible={visible}
      title={title}
      onClose={onClose}
      right={<HeaderDoneButton onPress={onClose} />}
    >
      <ScrollView
        contentContainerStyle={s.body}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
      >
        <TextInput
          style={[s.input, !oneParagraph && s.tall]}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={c.fgMuted}
          accessibilityLabel={title}
          autoFocus
          multiline
          textAlignVertical="top"
          submitBehavior={oneParagraph ? 'blurAndSubmit' : 'newline'}
          returnKeyType={oneParagraph ? 'done' : 'default'}
          onSubmitEditing={oneParagraph ? onClose : undefined}
        />
      </ScrollView>
    </DrilldownSheet>
  );
}

function makeStyles(c: Colors) {
  return StyleSheet.create({
    body: { ...boundedContent, paddingHorizontal: space.s6, paddingTop: space.s4 },
    input: {
      minHeight: target.min,
      paddingHorizontal: space.s4,
      paddingVertical: space.s3,
      borderRadius: radius.md,
      backgroundColor: c.bgSubtle,
      ...ty.base,
      fontFamily: fontFamily.sans,
      color: c.fg,
    },
    tall: { minHeight: 160 },
  });
}
