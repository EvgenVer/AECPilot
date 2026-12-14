/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/ar_update_channel.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
export const arUpdateChannel = {
  title: 'قناة التحديث',
  backendTitle: 'قناة تحديث الخلفية',
  description:
    'المستقر يثبّت الإصدارات المنشورة فقط. التجريبي يتبع البناءات الليلية التجريبية. «كل التزام» يتبع فرع main مع وصول التغييرات.',
  stable: 'الإصدارات المستقرة',
  main: 'كل التزام',
  stableConfirmTitle: 'التبديل إلى الإصدارات المستقرة؟',
  stableConfirmBody:
    'سينتقل Hermes إلى أحدث إصدار منشور، وقد يكون أقدم من الكود الذي تشغّله الآن. قد لا تُقرأ البيانات التي كتبها كود أحدث بشكل صحيح، لذا انسخها احتياطيًا أولًا.',
  stableConfirm: 'التبديل إلى المستقر',
  failed: 'تعذّر تغيير قناة التحديث',
  detailsLabel: 'القناة',
  branch: (b: string) => `الفرع: ${b}`,
  change: 'تغيير',
  latestRelease: (v: string) => `أنت على أحدث إصدار مستقر (${v}).`,
  rollbackTitle: (v: string) => `العودة إلى الإصدار ${v}`,
  rollbackBody: (v: string) => `هذا الإصدار أحدث من الإصدار ${v}. سيعيد التثبيت Hermes إلى ذلك الإصدار.`,
  heldBody: (v: string) =>
    `هذا الإصدار أحدث من الإصدار ${v}، وجلساتك تستخدم بالفعل بيئة البوابة الخاصة به التي لا يستطيع ${v} فتحها. سيبقى Hermes على هذا الإصدار حتى يصدر إصدار أحدث.`,
  rollbackAction: (v: string) => `العودة إلى ${v}`,
  allChanges: 'عرض كل التغييرات',
  packagedStableDescription:
    'تتبع هذه الحزمة الإصدارات المستقرة. ثبّت الإصدار التجريبي جنبًا إلى جنب لتجربة البناءات الليلية التجريبية دون استبدال هذا التطبيق.',
  packagedStoreDescription:
    'يدير Microsoft Store التحديثات لهذا الإصدار المستقر. الإصدار التجريبي تثبيت منفصل جنبًا إلى جنب لتجربة البناءات الليلية التجريبية.',
  packagedCanaryDescription:
    'تتبع هذه الحزمة البناءات الليلية للإصدار التجريبي. ثبّت الإصدار المستقر جنبًا إلى جنب إذا أردت الإصدارات المنشورة أيضًا.',
  packagedChannelDescription: (c: string) =>
    `أُعدّت هذه الحزمة لقناة ${c}. ثبّت الإصدار المستقر جنبًا إلى جنب إذا أردت الإصدارات المنشورة أيضًا.`,
  aboutCanary: 'حول الإصدار التجريبي',
  downloadCanary: 'تنزيل التجريبي',
  downloadStable: 'تنزيل المستقر'
}
