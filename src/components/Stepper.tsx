/**
 * A value with a minus and a plus either side. Pass `onType` and the number in
 * the middle can be typed directly as well (canon § UX interaction baseline:
 * precise input gets a direct path); leave it out for values that aren't a plain
 * number, like a date or a time.
 */

import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet } from 'react-native';
import { Minus, Plus } from 'lucide-react-native';
import { t } from '../i18n';
import { useTheme, fontFamily, space, target, type as ty, radius, type Colors } from '../theme';

type Props = {
  /** What's shown between the buttons. */
  text: string;
  /** Names the value for screen readers and the typed field. */
  label: string;
  /** Leave one out at the end of its range and that button greys out, rather
   *  than sitting there doing nothing when tapped. */
  onLess?: () => void;
  onMore?: () => void;
  lessLabel?: string;
  moreLabel?: string;
  onType?: (n: number) => void;
};

export function Stepper({ text, label, onLess, onMore, lessLabel, moreLabel, onType }: Props) {
  const { c } = useTheme();
  const s = makeStyles(c);
  // What's being typed, so clearing the field to type a new number doesn't
  // snap back to the old one on every keystroke.
  const [typed, setTyped] = useState(text);
  useEffect(() => setTyped(text), [text]);

  const button = (name: string, onPress: (() => void) | undefined, icon: React.ReactNode) => (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ disabled: !onPress }}
      style={({ pressed }) => [s.btn, pressed && s.pressed, !onPress && s.disabled]}
    >
      {icon}
    </Pressable>
  );

  return (
    <View style={s.row}>
      {button(lessLabel ?? t('edit.less'), onLess, <Minus size={20} color={c.fg} strokeWidth={2} />)}
      {onType ? (
        <TextInput
          style={s.input}
          value={typed}
          onChangeText={(v) => {
            const digits = v.replace(/[^0-9]/g, '');
            setTyped(digits);
            if (digits) onType(parseInt(digits, 10));
          }}
          onBlur={() => setTyped(text)}
          keyboardType="number-pad"
          maxLength={2}
          selectTextOnFocus
          accessibilityLabel={label}
        />
      ) : (
        <Text style={s.text} accessibilityLabel={`${label}: ${text}`} accessibilityLiveRegion="polite">
          {text}
        </Text>
      )}
      {button(moreLabel ?? t('edit.more'), onMore, <Plus size={20} color={c.fg} strokeWidth={2} />)}
    </View>
  );
}

function makeStyles(c: Colors) {
  return StyleSheet.create({
    pressed: { opacity: 0.6 },
    disabled: { opacity: 0.4 },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.s4 },
    btn: {
      width: target.min,
      height: target.min,
      borderRadius: radius.md,
      backgroundColor: c.bgSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    text: {
      ...ty.md,
      fontFamily: fontFamily.sansSemibold,
      color: c.fg,
      minWidth: 140,
      textAlign: 'center',
    },
    input: {
      width: 72,
      minHeight: target.min,
      paddingHorizontal: space.s3,
      borderRadius: radius.md,
      backgroundColor: c.bgSubtle,
      textAlign: 'center',
      ...ty.md,
      lineHeight: undefined, // the font's own leading; a set one sinks the text
      fontFamily: fontFamily.sansSemibold,
      color: c.fg,
    },
  });
}
