/**
 * App root for Relationships. The shell (<AppShell/>) owns the chrome — gesture root, safe
 * area, error boundary, themed NavigationContainer, status bar, cold-start splash.
 *
 * Navigation: a bottom-tab navigator (Today | People) for the day-to-day surfaces,
 * inside a root stack that also holds the full-screen PersonDetail, Settings, and
 * Acknowledgements (so they cover the tab bar). Settings is reached via the gear,
 * not a tab — tabs are for surfaces you touch daily.
 */

import React, { useEffect } from 'react';
import * as SplashScreen from 'expo-splash-screen';
import { Sun, Users, MessageCircleHeart, CircleUser } from 'lucide-react-native';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { createBottomTabNavigator, type BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps, NavigatorScreenParams } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppFonts, useTheme, fontFamily } from './src/theme';
import { AppShell } from './src/shell/AppShell';
import { tabBarSidePadding } from './src/navigation/tabBarSidePadding';
import { usePeopleStore } from './src/store/people';
import { useConversationsStore } from './src/store/conversations';
import { useMeStore } from './src/store/me';
import TodayScreen from './src/screens/TodayScreen';
import PeopleScreen from './src/screens/PeopleScreen';
import PersonDetailScreen from './src/screens/PersonDetailScreen';
import HTCScreen from './src/screens/HTCScreen';
import ConversationDetailScreen from './src/screens/ConversationDetailScreen';
import MeScreen from './src/screens/MeScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import Credits from './src/components/Credits';
import { IOS_APP_STORE_ID, ANDROID_PACKAGE } from './src/lib/links';
import { LAUNCHED_AT } from './src/constants/launch';
import { t } from './src/i18n';
import { QA_MODE } from './src/qa/qaMode';

// Hold the native launch screen until the JS splash takes over (no icon blink).
// Must run at module scope, before first paint. Skipped under QA_MODE so the
// capture harness sees deterministic frames.
if (!QA_MODE) {
  SplashScreen.preventAutoHideAsync().catch(() => {});
}

export type TabParamList = {
  Today: undefined;
  People: undefined;
  HTC: undefined;
  Me: undefined;
};

export type RootStackParamList = {
  Tabs: NavigatorScreenParams<TabParamList> | undefined;
  PersonDetail: { personId?: string };
  ConversationDetail: { conversationId: string };
  Settings: undefined;
  Acknowledgements: undefined;
};

/** Screen props for a tab screen that can also reach the root stack. */
export type TabScreenProps<T extends keyof TabParamList> = CompositeScreenProps<
  BottomTabScreenProps<TabParamList, T>,
  NativeStackScreenProps<RootStackParamList>
>;

const Tab = createBottomTabNavigator<TabParamList>();
const RootStack = createNativeStackNavigator<RootStackParamList>();

// Store identity for the canonical review prompt. The shell owns the trigger
// (session count, 3/15/30 schedule, cap of 3, the modal itself) — this object is
// the app's entire contribution. Module scope on purpose: the shell's effect
// keys off the prop, so an inline literal would be a new object every render.
const REVIEW = {
  appName: 'Relationships',
  iosAppStoreId: IOS_APP_STORE_ID,
  androidPackageName: ANDROID_PACKAGE,
};

function Tabs() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.appAccent,
        tabBarInactiveTintColor: c.fgMuted,
        tabBarStyle: { backgroundColor: c.bg, borderTopColor: c.hairline, ...tabBarSidePadding(insets) },
        tabBarLabelStyle: { fontFamily: fontFamily.sans, fontSize: 12 },
      }}
    >
      <Tab.Screen
        name="Today"
        component={TodayScreen}
        options={{
          tabBarLabel: t('nav.today'),
          tabBarIcon: ({ color, size }) => <Sun color={color} size={size} strokeWidth={1.75} />,
        }}
      />
      <Tab.Screen
        name="People"
        component={PeopleScreen}
        options={{
          tabBarLabel: t('nav.people'),
          tabBarIcon: ({ color, size }) => <Users color={color} size={size} strokeWidth={1.75} />,
        }}
      />
      <Tab.Screen
        name="HTC"
        component={HTCScreen}
        options={{
          tabBarLabel: t('nav.htc'),
          tabBarIcon: ({ color, size }) => <MessageCircleHeart color={color} size={size} strokeWidth={1.75} />,
        }}
      />
      <Tab.Screen
        name="Me"
        component={MeScreen}
        options={{
          tabBarLabel: t('nav.me'),
          tabBarIcon: ({ color, size }) => <CircleUser color={color} size={size} strokeWidth={1.75} />,
        }}
      />
    </Tab.Navigator>
  );
}

export default function App() {
  const [fontsLoaded] = useAppFonts();
  const peopleHydrated = usePeopleStore((s) => s.hydrated);
  const hydratePeople = usePeopleStore((s) => s.hydrate);
  const conversationsHydrated = useConversationsStore((s) => s.hydrated);
  const hydrateConversations = useConversationsStore((s) => s.hydrate);
  const meHydrated = useMeStore((s) => s.hydrated);
  const hydrateMe = useMeStore((s) => s.hydrate);

  useEffect(() => {
    // Sequential: people seed first so QA-mode conversations can link to them.
    (async () => {
      await hydratePeople();
      await hydrateConversations();
      await hydrateMe();
    })();
  }, [hydratePeople, hydrateConversations, hydrateMe]);

  const ready = fontsLoaded && peopleHydrated && conversationsHydrated && meHydrated;

  return (
    <AppShell ready={ready} review={REVIEW} launchedAt={LAUNCHED_AT}>
      <RootStack.Navigator screenOptions={{ headerShown: false, animation: QA_MODE ? 'none' : undefined }}>
        <RootStack.Screen name="Tabs" component={Tabs} />
        <RootStack.Screen name="PersonDetail" component={PersonDetailScreen} />
        <RootStack.Screen name="ConversationDetail" component={ConversationDetailScreen} />
        <RootStack.Screen name="Settings" component={SettingsScreen} />
        <RootStack.Screen name="Acknowledgements">
          {(props) => <Credits onBack={() => props.navigation.goBack()} />}
        </RootStack.Screen>
      </RootStack.Navigator>
    </AppShell>
  );
}
