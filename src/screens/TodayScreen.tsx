/**
 * Today — the default tab and triage surface. Shows ONLY what needs you now:
 * people who are overdue or due soon (with one-tap reach-out) and dates coming up
 * in the next two weeks. Stays short no matter how many people you track; when
 * there's nothing, it says so plainly.
 */

import React, { useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GestureDetector } from 'react-native-gesture-handler';
import { Settings as SettingsIcon, Check } from 'lucide-react-native';
import type { TabScreenProps } from '../../App';
import { usePeopleStore } from '../store/people';
import { actionablePeople, dueStatus, upcomingDates, type Person } from '../data/person';
import { FundingFooter } from '../components/FundingFooter';
import { usePullRevealFooter } from '../components/usePullRevealFooter';
import TipJarSheet from '../components/TipJarSheet';
import { TIP_PRODUCT_IDS } from '../constants/tipProducts';
import { TIP_JAR_ENABLED } from '../lib/links';
import { t } from '../i18n';
import { useBigText } from '../lib/useBigText';
import {
  useTheme,
  fontFamily,
  space,
  target,
  type as ty,
  hairline,
  radius,
  boundedContent,
  type Colors,
} from '../theme';

function reachSubline(person: Person, now: number): string {
  const s = dueStatus(person, now);
  if (s.state === 'overdue') {
    const over = -(s.daysUntilDue ?? 0);
    return over <= 0 ? t('home.dueToday') : t('home.overdueBy', { days: over });
  }
  return t('home.dueInDays', { days: s.daysUntilDue ?? 0 });
}

export default function TodayScreen({ navigation }: TabScreenProps<'Today'>) {
  const { c } = useTheme();
  const s = makeStyles(c);
  const bigText = useBigText();
  const people = usePeopleStore((st) => st.people);
  const logContact = usePeopleStore((st) => st.logContact);
  const onReachedOut = (personId: string) => {
    logContact(personId);
  };
  const now = Date.now();
  const actionable = actionablePeople(people, now);
  const upcoming = upcomingDates(people, now, 14);
  const nothing = actionable.length === 0 && upcoming.length === 0;
  const [tipVisible, setTipVisible] = useState(false);
  const onSupport = TIP_JAR_ENABLED ? () => setTipVisible(true) : undefined;
  const {
    pullToReveal,
    reveal,
    gesture,
    onScrollJS,
    onScrollViewLayout,
    onContentSizeChange,
  } = usePullRevealFooter();

  const header = (
    <View style={[s.header, bigText && s.headerBig, bigText && !nothing && s.headerInList]}>
      <Text style={[s.title, bigText && s.titleBig]} accessibilityRole="header">{t('today.title')}</Text>
      <Pressable
        onPress={() => navigation.navigate('Settings')}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={t('settings.title')}
        style={({ pressed }) => [s.iconBtn, pressed && s.pressed]}
      >
        <SettingsIcon size={22} color={c.fg} strokeWidth={1.5} />
      </Pressable>
    </View>
  );

  const empty = (
    <View style={[s.empty, bigText && s.emptyBig]}>
      <Text style={s.emptyTitle}>{t('today.caughtUp')}</Text>
      <Text style={s.emptySub}>{t('today.caughtUpSub')}</Text>
    </View>
  );

  return (
    <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
      {!bigText && header}

      {nothing ? (
        // At the largest sizes the empty state can be taller than the screen,
        // so it scrolls, header included.
        bigText ? (
          <ScrollView testID="today-list" style={s.scroll} contentContainerStyle={{ flexGrow: 1 }}>
            {header}
            {empty}
            <FundingFooter onSupport={onSupport} />
          </ScrollView>
        ) : (
          <>
            {empty}
            <FundingFooter onSupport={onSupport} />
          </>
        )
      ) : (
        <GestureDetector gesture={gesture}>
        <ScrollView
          testID="today-list"
          style={s.scroll}
          contentContainerStyle={s.content}
          onScroll={pullToReveal ? onScrollJS : undefined}
          scrollEventThrottle={16}
          alwaysBounceVertical={pullToReveal}
          overScrollMode={pullToReveal ? 'never' : 'auto'}
          onLayout={onScrollViewLayout}
          onContentSizeChange={onContentSizeChange}
        >
          {bigText ? header : null}
          {actionable.length > 0 && (
            <>
              <Text style={s.sectionLabel} accessibilityRole="header">{t('today.reachOut')}</Text>
              {actionable.map((person) => {
                const displayName = person.name.trim() || t('person.newPerson');
                return (
                  <View key={person.id} style={s.row}>
                    <Pressable
                      style={({ pressed }) => [s.rowMain, pressed && s.pressed]}
                      onPress={() => navigation.navigate('PersonDetail', { personId: person.id })}
                      accessibilityRole="button"
                      accessibilityLabel={displayName}
                    >
                      <Text style={s.rowTitle}>{displayName}</Text>
                      <Text style={s.rowSub}>{reachSubline(person, now)}</Text>
                    </Pressable>
                    {/* A labeled pill, not a bare check — the one-tap action
                        says what it does. Accent-outlined, ≥44pt tall. */}
                    <Pressable
                      onPress={() => onReachedOut(person.id)}
                      hitSlop={8}
                      accessibilityRole="button"
                      // The accessible name has to BE the visible name: Voice Control
                      // matches what a person can read on the button. "Mark reached out
                      // to {name}" buried the visible word mid-phrase in English and
                      // last in German and Japanese, so the pill was unspeakable. The
                      // person's name lives in the hint, which Voice Control ignores and
                      // VoiceOver still reads.
                      accessibilityLabel={t('today.reachedOut')}
                      accessibilityHint={t('home.markReachedHint', { name: displayName })}
                      style={({ pressed }) => [s.reachBtn, pressed && s.pressed]}
                    >
                      <Check size={16} color={c.accent} strokeWidth={2} />
                      <Text style={s.reachBtnText}>{t('today.reachedOut')}</Text>
                    </Pressable>
                  </View>
                );
              })}
            </>
          )}

          {upcoming.length > 0 && (
            <>
              <Text style={s.sectionLabel} accessibilityRole="header">{t('home.comingUp')}</Text>
              {upcoming.map((u) => {
                const name = u.person.name.trim() || t('person.newPerson');
                return (
                  <Pressable
                    key={`${u.person.id}-${u.date.id}`}
                    onPress={() => navigation.navigate('PersonDetail', { personId: u.person.id })}
                    accessibilityRole="button"
                    style={({ pressed }) => [s.comingRow, pressed && s.pressed]}
                  >
                    <Text style={s.comingText}>
                      {u.days === 0
                        ? t('home.comingUpToday', { name, label: u.date.label })
                        : t('home.comingUpDays', { name, label: u.date.label, days: u.days })}
                    </Text>
                  </Pressable>
                );
              })}
            </>
          )}
          <View style={s.footerHolder}>
            <FundingFooter reveal={reveal} pullToReveal={pullToReveal} onSupport={onSupport} />
          </View>
        </ScrollView>
        </GestureDetector>
      )}
      {tipVisible && (
        <TipJarSheet visible onDismiss={() => setTipVisible(false)} productIds={TIP_PRODUCT_IDS} />
      )}
    </SafeAreaView>
  );
}

function makeStyles(c: Colors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.bg },
    pressed: { opacity: 0.6 },
    header: {
      ...boundedContent,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: space.s5,
      paddingVertical: space.s4,
    },
    title: { ...ty.md, fontFamily: fontFamily.sansSemibold, color: c.fg },
    iconBtn: { width: target.min, height: target.min, alignItems: 'center', justifyContent: 'center' },
    headerBig: { flexWrap: 'wrap' },
    // A list with rows in it already pads its sides.
    headerInList: { paddingHorizontal: 0 },
    titleBig: { width: '100%' },
    // Inside a scroll view it has to take its own height, not share what's left.
    emptyBig: { flex: 0, flexGrow: 1, paddingVertical: space.s5 },
    scroll: { flex: 1 },
    // flexGrow lets short content fill the screen so the footer rests at the
    // BOTTOM of the scroll; over-pull past it reveals the wordmark.
    content: { ...boundedContent, flexGrow: 1, paddingHorizontal: space.s5, paddingBottom: space.s5 },
    footerHolder: { marginTop: 'auto' },
    sectionLabel: {
      ...ty.xs,
      fontFamily: fontFamily.sansSemibold,
      color: c.fgMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      paddingTop: space.s6,
      paddingBottom: space.s3,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s3,
      minHeight: target.min + 14,
      borderBottomWidth: hairline,
      borderBottomColor: c.hairline,
    },
    rowMain: { flex: 1, paddingVertical: space.s3, gap: 2 },
    rowTitle: { ...ty.base, fontFamily: fontFamily.sans, color: c.fg },
    rowSub: { ...ty.sm, fontFamily: fontFamily.sansSemibold, color: c.appAccent },
    reachBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: space.s2,
      minHeight: target.min,
      paddingHorizontal: space.s4,
      borderRadius: radius.pill,
      borderWidth: 1.5,
      borderColor: c.accent,
    },
    reachBtnText: { ...ty.sm, fontFamily: fontFamily.sansSemibold, color: c.fg },
    comingRow: { paddingVertical: space.s2 },
    comingText: { ...ty.sm, fontFamily: fontFamily.sans, color: c.appAccent },
    empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.s7, gap: space.s2 },
    emptyTitle: { ...ty.md, fontFamily: fontFamily.sansSemibold, color: c.fg, textAlign: 'center' },
    emptySub: { ...ty.sm, fontFamily: fontFamily.sans, color: c.fgMuted, textAlign: 'center' },
  });
}
