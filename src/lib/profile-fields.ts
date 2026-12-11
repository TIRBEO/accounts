/**
 * Profile answers the signup wizard collects — spelled exactly the way the
 * settings app spells them.
 *
 * `apps/myprofile` owns the settings screens, and this list is mirrored by hand
 * and kept BYTE-IDENTICAL to `GENDERS` in
 * `apps/myprofile/app/settings/edit-profile/page.tsx`. The value stored is the
 * label itself, so a signup answer matches what the settings picker compares
 * against instead of showing up as an unselected `male`.
 *
 * Work details are not collected at signup; they live only in the settings
 * app's "Personal details → Work" sheet.
 */

export const GENDERS = ['Female', 'Male', 'Non-binary', 'Prefer not to say'];
