import { tabBarSidePadding } from '../tabBarSidePadding';

describe('tabBarSidePadding', () => {
  it('pads only the right side on the Duo outer display', () => {
    expect(tabBarSidePadding({ left: 0, right: 84 })).toEqual({ paddingLeft: 0, paddingRight: 84 });
  });

  it('adds nothing when both insets are 0', () => {
    expect(tabBarSidePadding({ left: 0, right: 0 })).toEqual({ paddingLeft: 0, paddingRight: 0 });
  });

  it('matches the library when the insets are symmetric', () => {
    expect(tabBarSidePadding({ left: 47, right: 47 })).toEqual({ paddingLeft: 47, paddingRight: 47 });
  });
});
