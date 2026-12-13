/** Styles shared by the person editors (catch-up, date, like, custom reminder),
 *  so every "edit one thing" pane reads the same. */

import { StyleSheet } from 'react-native';
import { fontFamily, space, target, type as ty, hairline, radius, boundedContent, type Colors } from '../theme';

export function makeEditStyles(c: Colors) {
  return StyleSheet.create({
    pressed: { opacity: 0.6 },
    flex1: { flex: 1 },
    body: { ...boundedContent, paddingHorizontal: space.s6, paddingBottom: space.s9 },
    label: {
      ...ty.xs,
      fontFamily: fontFamily.sansSemibold,
      color: c.fgMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      paddingTop: space.s6,
      paddingBottom: space.s3,
    },
    hint: { ...ty.sm, fontFamily: fontFamily.sans, color: c.fgMuted, paddingBottom: space.s3 },
    hintBelow: { ...ty.sm, fontFamily: fontFamily.sans, color: c.fgMuted, paddingTop: space.s3 },
    input: {
      minHeight: target.min,
      paddingHorizontal: space.s4,
      paddingVertical: space.s3,
      borderRadius: radius.md,
      backgroundColor: c.bgSubtle,
      ...ty.base,
      lineHeight: undefined, // the font's own leading; a set one sinks the text
      fontFamily: fontFamily.sans,
      color: c.fg,
    },
    multiline: { minHeight: target.min * 2.4 },
    numInput: { width: 64, textAlign: 'center' },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.s2 },
    preview: { ...ty.base, fontFamily: fontFamily.sansSemibold, color: c.fg, paddingTop: space.s6 },
    // A saved entry: the whole row opens its editor.
    entryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s3,
      minHeight: target.min + 6,
      paddingVertical: space.s2,
      borderBottomWidth: hairline,
      borderBottomColor: c.hairline,
    },
    entryMain: { flex: 1, gap: 2 },
    entryText: { ...ty.base, fontFamily: fontFamily.sans, color: c.fg },
    entrySub: { ...ty.sm, fontFamily: fontFamily.sans, color: c.fgMuted },
    // Square ink button at the end of an add row.
    addBtn: {
      width: target.min,
      height: target.min,
      borderRadius: radius.md,
      backgroundColor: c.inkButton,
      alignItems: 'center',
      justifyContent: 'center',
    },
    disabled: { opacity: 0.4 },
  });
}
