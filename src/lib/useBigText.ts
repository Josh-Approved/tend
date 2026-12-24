import { useWindowDimensions } from 'react-native';

/** Above the largest ordinary iPhone text size (1.35), below the first
 *  accessibility one (1.8). Android goes up to 2. */
const BIG_TEXT = 1.5;

/** True at the accessibility text sizes, where a tab's title and its buttons no
 *  longer fit side by side and a header that stays put would fill the screen. */
export function useBigText(): boolean {
  return useWindowDimensions().fontScale >= BIG_TEXT;
}
