# Relationships

A calm, private way to keep up with the people you care about. No paywall, no ads, no tracking, no accounts. (This repository is named "tend"; the app itself is called Relationships.)

## What it is

Add the people in your life and the Today tab shows only what needs you now: who you're overdue to reach out to, and any birthdays or important dates coming up. No streaks, no guilt trip, just who's due. Set a rhythm for anyone you want a nudge about: weekly, every five weeks, every Sunday, the 15th of the month, or none. A reminder arrives on your phone when it's time, and birthdays can remind you ahead of time and again on the day. It only asks for notification permission the first time you actually set a rhythm or save a date, never before.

Each person gets their own page: notes, how you met, important dates, what they like, and an optional personality read (Enneagram type or attachment style) with plain guidance on how to show up for them. Log your catch-ups as you have them: a call, a text, in person, or something else, with a note if you want one. Anything you save can be changed or deleted later.

Have the Conversation is a quiet space to prepare for a hard, honest talk before you have it: an apology, a hurt, something you've been holding back. Me is a short manual about yourself, in your own words (how you communicate, handle conflict, want support), that you can share with someone who loves you when you're ready.

Add people one at a time, or pick them from your contacts. Nothing is imported in bulk. You choose who. You can also export what you've written as a file. The file isn't encrypted.

## Who it's for

Anyone who wants to be a better friend, partner, or family member and could use a little structure for it: a nudge before you go quiet on someone, a place to remember what matters to them, and help finding the words when a conversation is overdue.

## How to get it

On the [App Store](https://apps.apple.com/us/app/id6785106429) and [Google Play](https://play.google.com/store/apps/details?id=com.joshapproved.tend). No paywall, no account, nothing to sign up for. One link picks the right store for your phone: [joshapproved.com/apps/relationships](https://joshapproved.com/apps/relationships).

Or run it locally, see below.

## Run it locally

```
git clone https://github.com/josh-approved/tend.git
cd tend
npm install
npm run ios        # or: npm run android, or: npx expo start
```

Requires Node and the Expo tooling (plus Xcode for the iOS simulator, or Android Studio for the Android emulator).

## Privacy

What you write is stored on your phone, and the app never sends it to us. It can also be in your phone's own backup and in files you export, which aren't encrypted. No accounts, no ads, and we don't track what you do.

One thing to know: **version 1.0.5 and earlier check for updates each time they start.** That goes to Expo, which makes the update tool, with a random ID for your copy of the app and, if the last start failed, part of the error message. Later versions don't contact Expo.

[PRIVACY.md](PRIVACY.md) has the rest, including the other companies involved.

## License

MIT, see [LICENSE](LICENSE).

## Feedback

Email [feedback@joshapproved.com](mailto:feedback@joshapproved.com).
